import { describe, it, expect, afterEach, vi } from 'vitest';
import { processTelegramUpdate } from '../src/features/telegram-bridge';
import { baleCalls, createTestEnv, installFetchMock } from './helpers';

afterEach(() => {
  vi.unstubAllGlobals();
});

function telegramMessageUpdate(message: Record<string, any>) {
  return { update_id: 1, message: { message_id: 10, chat: { id: 5 }, ...message } };
}

describe('telegram bridge', () => {
  it('links a Telegram account through /start <code>', async () => {
    const { env, userPlans } = createTestEnv();
    const calls = installFetchMock();
    userPlans.store.set('link_code:tg_abc', '123');
    await processTelegramUpdate(env, telegramMessageUpdate({ text: '/start tg_abc' }));

    expect(userPlans.store.get('tg_to_bale:5')).toBe('123');
    expect(userPlans.store.has('link_code:tg_abc')).toBe(false);
    const tgCall = calls.find((c) => c.url.includes('api.telegram.org') && c.url.endsWith('/sendMessage'))!;
    expect(tgCall.body).toEqual({
      chat_id: 5,
      text: '✅ Your Telegram account has been linked to Bale! You can now forward messages.',
      parse_mode: 'Markdown',
    });
  });

  it('warns unlinked users', async () => {
    const { env } = createTestEnv();
    const calls = installFetchMock();
    await processTelegramUpdate(env, telegramMessageUpdate({ text: 'hello' }));
    const tgCall = calls.find((c) => c.url.includes('api.telegram.org'))!;
    expect(tgCall.body.text).toBe(
      '⚠️ You are not linked to Bale yet. Get a link code from the Bale bot using /link and then send it here as: /start <code>'
    );
  });

  it('forwards linked text to Bale with telegram markdown escaping', async () => {
    const { env, userPlans } = createTestEnv();
    const calls = installFetchMock();
    userPlans.store.set('tg_to_bale:5', '123');
    await processTelegramUpdate(
      env,
      telegramMessageUpdate({ text: 'hello *world* #1!', from: { first_name: 'Bob' } })
    );
    const bale = baleCalls(calls);
    expect(bale[0].body).toEqual({
      chat_id: '123',
      text: '📩 *Bob* (from Telegram):\nhello \\*world\\* \\#1\\!',
      parse_mode: 'Markdown',
    });
  });

  it('sends small files directly to Bale', async () => {
    const { env, userPlans } = createTestEnv();
    const calls = installFetchMock((url) => {
      if (url.includes('api.telegram.org') && url.includes('/getFile')) {
        return new Response(JSON.stringify({ ok: true, result: { file_path: 'documents/file.pdf' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('api.telegram.org/file/')) {
        return new Response(new Uint8Array([1, 2, 3]), { status: 200 });
      }
      return undefined;
    });
    userPlans.store.set('tg_to_bale:5', '123');
    await processTelegramUpdate(
      env,
      telegramMessageUpdate({
        document: { file_id: 'f1', file_name: 'file.pdf', file_size: 3 },
      })
    );
    const baleSend = baleCalls(calls).find((c) => c.url.includes('/sendDocument'))!;
    expect(baleSend.url).toBe('https://tapi.bale.ai/botbale-token/sendDocument');
    const tgMsg = calls.find((c) => c.url.includes('api.telegram.org') && c.url.endsWith('/sendMessage') && c.body?.text === '✅ Forwarded to Bale.');
    expect(tgMsg).toBeDefined();
  });
});
