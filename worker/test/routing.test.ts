import { describe, it, expect, afterEach, vi } from 'vitest';
import { processUpdate } from '../src/bot/router';
import {
  baleCalls,
  baleMethod,
  createTestEnv,
  dispatchCalls,
  installFetchMock,
  lastDispatch,
  messageUpdate,
} from './helpers';

afterEach(() => {
  vi.unstubAllGlobals();
});

function jsonResponse(data: any): Response {
  return new Response(JSON.stringify(data), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('message commands', () => {
  it('/start sends the welcome text and premium button', async () => {
    const calls = installFetchMock();
    const { env } = createTestEnv();
    await processUpdate(env, messageUpdate('/start'));

    const bale = baleCalls(calls);
    expect(bale).toHaveLength(1);
    expect(baleMethod(bale[0])).toBe('sendMessage');
    expect(bale[0].body.parse_mode).toBe('Markdown');
    expect(bale[0].body.text).toContain('🎬 *Welcome to your Search & Media Bot*');
    expect(bale[0].body.text).toContain('• 📸 *Telegram Bridge* – `/link telegram`');
    expect(bale[0].body.text).toContain('• 💎 *Premium* – Priority queue. Use /buy to upgrade.');
    expect(bale[0].body.reply_markup).toEqual({
      inline_keyboard: [[{ text: '🔍 Check Premium Status', callback_data: 'check_premium' }]],
    });
  });

  it('/start advertises free premium when bypass is enabled', async () => {
    const calls = installFetchMock();
    const { env } = createTestEnv({ BYPASS_PAYMENT: 'true' });
    await processUpdate(env, messageUpdate('/start'));
    expect(baleCalls(calls)[0].body.text).toContain(
      '• 💎 *Premium* – Priority queue. Free right now – use /buy to activate instantly.'
    );
  });

  it('/link telegram stores a 5-minute code', async () => {
    const calls = installFetchMock();
    const { env, userPlans } = createTestEnv();
    await processUpdate(env, messageUpdate('/link telegram'));

    const put = userPlans.puts.find((p) => p.key.startsWith('link_code:'));
    expect(put).toBeDefined();
    expect(put!.key).toMatch(/^link_code:tg_[a-z0-9]{8}$/);
    expect(put!.value).toBe('123');
    expect(put!.options).toEqual({ expirationTtl: 300 });
    const code = put!.key.slice('link_code:'.length);
    expect(baleCalls(calls)[0].body.text).toContain(`*Your Telegram link code:* \`${code}\``);
  });

  it('/link rejects unsupported platforms', async () => {
    const calls = installFetchMock();
    const { env, userPlans } = createTestEnv();
    await processUpdate(env, messageUpdate('/link discord'));
    expect(userPlans.puts).toHaveLength(0);
    expect(baleCalls(calls)[0].body.text).toBe(
      '❌ Currently only `telegram` linking is supported. Use `/link telegram`.'
    );
  });

  it('/search uses the web search fallback chain', async () => {
    const calls = installFetchMock();
    const { env } = createTestEnv();
    await processUpdate(env, messageUpdate('/search hello world'));
    const bale = baleCalls(calls);
    expect(baleMethod(bale[0])).toBe('sendMessage');
    expect(bale[0].body.text).toBe(
      '⚠️ No web results found. The search engines might be temporarily blocking our requests.'
    );
    expect(bale[0].body.disable_web_page_preview).toBe(true);
  });

  it('/ig queues an instagram download without a premium check', async () => {
    const calls = installFetchMock();
    const { env, userPlans } = createTestEnv();
    await processUpdate(env, messageUpdate('/ig https://instagram.com/reel/ABC'));
    expect(baleCalls(calls)[0].body).toEqual({ chat_id: 123, text: '⏳ Download queued.' });
    expect(userPlans.store.get('dl_queue:123')).toBe('true');
    expect(lastDispatch(calls)).toEqual({
      workflow: 'bot.yml',
      body: {
        ref: 'main',
        inputs: { action: 'instagram', chat_id: '123', video_url: 'https://instagram.com/reel/ABC', delivery: 'bale' },
      },
    });
  });

  it('/music dispatches music_search without marking a queue', async () => {
    const calls = installFetchMock();
    const { env, userPlans } = createTestEnv();
    await processUpdate(env, messageUpdate('/music faded'));
    expect(baleCalls(calls)[0].body.text).toBe('🔎 Searching music: `faded`…');
    expect(userPlans.store.has('dl_queue:123')).toBe(false);
    expect(lastDispatch(calls).body.inputs).toEqual({ action: 'music_search', chat_id: '123', query: 'faded' });
  });

  it('/batchmusic rejects more than 10 songs', async () => {
    const calls = installFetchMock();
    const { env, userPlans } = createTestEnv();
    const lines = Array.from({ length: 11 }, (_, i) => `song ${i}`).join('\n');
    await processUpdate(env, messageUpdate(`/batchmusic ${lines}`));
    expect(baleCalls(calls)[0].body.text).toBe('⚠️ Maximum 10 songs at a time to keep download fast.');
    expect(userPlans.store.has('dl_queue:123')).toBe(false);
    expect(dispatchCalls(calls)).toHaveLength(0);
  });

  it('/batchmusic queues the joined song list', async () => {
    const calls = installFetchMock();
    const { env, userPlans } = createTestEnv();
    await processUpdate(env, messageUpdate('/batchmusic First Song\nSecond Song'));
    expect(baleCalls(calls)[0].body.text).toBe('📦 Queued 2 song(s) for download…');
    expect(userPlans.store.get('dl_queue:123')).toBe('true');
    expect(lastDispatch(calls).body.inputs).toEqual({
      action: 'batch_music',
      chat_id: '123',
      query: 'First Song\nSecond Song',
      delivery: 'bale',
    });
  });

  it('/ysearch latest stores the query and date filter', async () => {
    const calls = installFetchMock();
    const { env, botState } = createTestEnv();
    await processUpdate(env, messageUpdate('/ysearch latest cats'));
    expect(baleCalls(calls)[0].body.text).toBe('⚠️ No more video results found.');
    expect(botState.store.get('yt_query:123')).toBe('cats');
    expect(botState.store.get('yt_filter:123')).toBe('date');
    expect(botState.puts.find((p) => p.key === 'yt_query:123')!.options).toEqual({ expirationTtl: 300 });
  });

  it('/ysearch_latest selects the date filter too', async () => {
    installFetchMock();
    const { env, botState } = createTestEnv();
    await processUpdate(env, messageUpdate('/ysearch_latest dogs'));
    expect(botState.store.get('yt_query:123')).toBe('dogs');
    expect(botState.store.get('yt_filter:123')).toBe('date');
  });

  it('/paper sends the empty-results message when arXiv has no entries', async () => {
    const calls = installFetchMock();
    const { env } = createTestEnv();
    await processUpdate(env, messageUpdate('/paper quantum'));
    const body = baleCalls(calls)[0].body;
    expect(body.text).toBe('No scholarly articles found. Try a broader query.');
    expect(body.reply_markup).toBeUndefined();
  });

  it('/weather reports when the city cannot be found', async () => {
    const calls = installFetchMock();
    const { env } = createTestEnv();
    await processUpdate(env, messageUpdate('/weather Nowhereville'));
    expect(baleCalls(calls)[0].body.text).toBe('❌ Could not fetch weather.');
  });

  it('/gh search builds an empty search message', async () => {
    const calls = installFetchMock();
    const { env } = createTestEnv();
    await processUpdate(env, messageUpdate('/gh search react'));
    const body = baleCalls(calls)[0].body;
    expect(body.text).toBe('No repositories found.');
    expect(body.reply_markup).toEqual({ inline_keyboard: [] });
  });

  it('/gh repo renders repository details', async () => {
    const calls = installFetchMock((url) => {
      if (url === 'https://api.github.com/repos/owner/name') {
        return jsonResponse({
          full_name: 'owner/name',
          description: 'A repo',
          stargazers_count: 5,
          forks_count: 2,
          open_issues_count: 1,
          language: 'TypeScript',
          topics: ['cli'],
          default_branch: 'main',
          license: { spdx_id: 'MIT' },
          html_url: 'https://github.com/owner/name',
          size: 42,
        });
      }
      return undefined;
    });
    const { env } = createTestEnv();
    await processUpdate(env, messageUpdate('/gh repo owner/name'));
    const body = baleCalls(calls)[0].body;
    expect(body.text).toContain('🐙 *owner/name*');
    expect(body.text).toContain('⭐ 5  🍴 2  ❗ 1');
    expect(body.text).toContain('[🔗 GitHub](https://github.com/owner/name)');
  });

  it('/gh repo validates the owner/repo format', async () => {
    const calls = installFetchMock();
    const { env } = createTestEnv();
    await processUpdate(env, messageUpdate('/gh repo owneronly'));
    expect(baleCalls(calls)[0].body.text).toBe('❌ Use `/gh repo owner/repo`');
  });

  it('/getpage rejects invalid URLs', async () => {
    const calls = installFetchMock();
    const { env, userPlans } = createTestEnv();
    await processUpdate(env, messageUpdate('/getpage not-a-url'));
    expect(baleCalls(calls)[0].body.text).toBe('❌ Invalid URL.');
    expect(userPlans.store.has('dl_queue:123')).toBe(false);
  });

  it('/getpage locks the queue and dispatches getpage.yml', async () => {
    const calls = installFetchMock();
    const { env, userPlans } = createTestEnv();
    await processUpdate(env, messageUpdate('/getpage https://example.com/page'));
    const bale = baleCalls(calls);
    expect(bale[0].body.text).toBe('⏳ Downloading webpage: `https://example.com/page`\nYou’ll receive a ZIP once ready.');
    expect(userPlans.store.get('dl_queue:123')).toBe('true');
    expect(lastDispatch(calls)).toEqual({
      workflow: 'getpage.yml',
      body: {
        ref: 'main',
        inputs: { chat_id: '123', page_url: 'https://example.com/page', title: 'Webpage' },
      },
    });
  });

  it('/getpage respects an existing queue lock', async () => {
    const calls = installFetchMock();
    const { env, userPlans } = createTestEnv();
    userPlans.store.set('dl_queue:123', 'true');
    await processUpdate(env, messageUpdate('/getpage https://example.com/page'));
    expect(baleCalls(calls)[0].body.text).toBe('⚠️ You already have a download in progress. Please wait.');
    expect(dispatchCalls(calls)).toHaveLength(0);
  });

  it('/getdocs dispatches getdocs.yml', async () => {
    const calls = installFetchMock();
    const { env, userPlans } = createTestEnv();
    await processUpdate(env, messageUpdate('/getdocs https://example.com/docs'));
    expect(baleCalls(calls)[0].body.text).toBe('⏳ Mirroring documentation: `https://example.com/docs`\nThis may take a few minutes…');
    expect(userPlans.store.get('dl_queue:123')).toBe('true');
    expect(lastDispatch(calls)).toEqual({
      workflow: 'getdocs.yml',
      body: {
        ref: 'main',
        inputs: { chat_id: '123', docs_url: 'https://example.com/docs', title: 'docs' },
      },
    });
  });
});

describe('plain link handlers', () => {
  it('blocks YouTube links for non-premium users', async () => {
    const calls = installFetchMock();
    const { env } = createTestEnv();
    await processUpdate(env, messageUpdate('https://www.youtube.com/watch?v=dQw4w9WgXcQ'));
    expect(baleCalls(calls)).toHaveLength(1);
    expect(baleCalls(calls)[0].body).toEqual({
      chat_id: 123,
      text: '🔒 Only premium members can fetch videos. Use /buy to upgrade.',
    });
    expect(dispatchCalls(calls)).toHaveLength(0);
  });

  it('dispatches formats for YouTube Shorts links for premium users', async () => {
    const calls = installFetchMock();
    const { env, userPlans } = createTestEnv();
    userPlans.store.set('premium:123', 'true');
    await processUpdate(env, messageUpdate('look https://youtube.com/shorts/dQw4w9WgXcQ?si=abc'));
    const bale = baleCalls(calls);
    expect(bale[0].body.text).toBe('🔍 Fetching available qualities...');
    expect(lastDispatch(calls)).toEqual({
      workflow: 'bot.yml',
      body: {
        ref: 'main',
        inputs: { action: 'formats', chat_id: '123', video_url: 'https://youtu.be/dQw4w9WgXcQ' },
      },
    });
  });

  it('blocks Instagram links for non-premium users', async () => {
    const calls = installFetchMock();
    const { env, botState } = createTestEnv();
    await processUpdate(env, messageUpdate('https://www.instagram.com/reel/ABC123/'));
    expect(baleCalls(calls)[0].body.text).toBe('🔒 Only premium members can download from Instagram.');
    expect(botState.puts).toHaveLength(0);
    expect(dispatchCalls(calls)).toHaveLength(0);
  });

  it('with S3 disabled, an Instagram link queues directly', async () => {
    const calls = installFetchMock();
    const { env, userPlans, botState } = createTestEnv();
    userPlans.store.set('premium:123', 'true');
    await processUpdate(env, messageUpdate('https://www.instagram.com/reel/ABC123/'));
    expect(baleCalls(calls)[0].body).toEqual({ chat_id: 123, text: '⏳ Download queued.' });
    expect(botState.store.has('ig_choice:123')).toBe(false);
    expect(botState.deletes).toContain('ig_choice:123');
    expect(userPlans.store.get('dl_queue:123')).toBe('true');
    expect(lastDispatch(calls).body.inputs).toEqual({
      action: 'instagram',
      chat_id: '123',
      video_url: 'https://www.instagram.com/reel/ABC123',
      delivery: 'bale',
    });
  });

  it('with S3 enabled, an Instagram link asks for the delivery method', async () => {
    const calls = installFetchMock();
    const { env, userPlans, botState } = createTestEnv({ ENABLE_S3: 'true' });
    userPlans.store.set('premium:123', 'true');
    await processUpdate(env, messageUpdate('https://www.instagram.com/reel/ABC123/'));
    const body = baleCalls(calls)[0].body;
    expect(body.text).toBe('📤 *Choose delivery method:*');
    expect(body.reply_markup.inline_keyboard[0]).toEqual([
      { text: '📥 Send to Bale', callback_data: 'ig_dlmethod|bale' },
      { text: '☁️ Send to S3', callback_data: 'ig_dlmethod|s3' },
    ]);
    expect(botState.store.get('ig_choice:123')).toBe('https://www.instagram.com/reel/ABC123');
    expect(botState.puts.find((p) => p.key === 'ig_choice:123')!.options).toEqual({ expirationTtl: 120 });
    expect(userPlans.store.has('dl_queue:123')).toBe(false);
    expect(dispatchCalls(calls)).toHaveLength(0);
  });

  it('ignores text that is not a command or link', async () => {
    const calls = installFetchMock();
    const { env } = createTestEnv();
    await processUpdate(env, messageUpdate('just talking'));
    expect(calls).toHaveLength(0);
  });

  it('does not match commands with missing/trailing-space differences', async () => {
    const calls = installFetchMock();
    const { env } = createTestEnv();
    await processUpdate(env, messageUpdate('/search'));
    await processUpdate(env, messageUpdate('/searchfoo'));
    expect(calls).toHaveLength(0);
  });
});
