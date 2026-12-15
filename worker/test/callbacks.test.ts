import { describe, it, expect, afterEach, vi } from 'vitest';
import { processUpdate } from '../src/bot/router';
import {
  baleCalls,
  baleMethod,
  callbackUpdate,
  createTestEnv,
  dispatchCalls,
  installFetchMock,
  lastDispatch,
} from './helpers';

afterEach(() => {
  vi.unstubAllGlobals();
});

function answers(calls: ReturnType<typeof installFetchMock>) {
  return baleCalls(calls).filter((c) => baleMethod(c) === 'answerCallbackQuery');
}

function jsonResponse(data: any): Response {
  return new Response(JSON.stringify(data), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('format| and dlmethod| callbacks', () => {
  it('format| with S3 disabled queues the download immediately', async () => {
    const { env, userPlans, botState } = createTestEnv();
    userPlans.store.set('premium:123', 'true');
    const calls = installFetchMock();
    await processUpdate(env, callbackUpdate('format|https%3A%2F%2Fyoutu.be%2Fabc|137'));

    const choicePut = botState.puts.find((p) => p.key === 'dl_choice:123')!;
    expect(choicePut.options).toEqual({ expirationTtl: 120 });
    expect(JSON.parse(choicePut.value)).toEqual({ url: 'https://youtu.be/abc', format: '137' });
    expect(botState.store.has('dl_choice:123')).toBe(false);
    expect(userPlans.store.get('dl_queue:123')).toBe('true');

    const bale = baleCalls(calls);
    expect(bale.map(baleMethod)).toEqual(['answerCallbackQuery', 'sendMessage']);
    expect(answers(calls)[0].body.text).toBe('Download started...');
    expect(bale[1].body.text).toBe('⏳ Download queued. You will receive the file shortly.');
    expect(lastDispatch(calls)).toEqual({
      workflow: 'bot.yml',
      body: {
        ref: 'main',
        inputs: {
          action: 'download',
          chat_id: '123',
          video_url: 'https://youtu.be/abc',
          format_id: '137',
          delivery: 'bale',
        },
      },
    });
  });

  it('format| blocks non-premium users', async () => {
    const { env, userPlans } = createTestEnv();
    const calls = installFetchMock();
    await processUpdate(env, callbackUpdate('format|https%3A%2F%2Fyoutu.be%2Fabc|137'));
    expect(answers(calls)[0].body).toEqual({
      callback_query_id: 'cb-1',
      text: '🔒 Only premium members can download.',
      show_alert: true,
    });
    expect(userPlans.store.has('dl_queue:123')).toBe(false);
    expect(dispatchCalls(calls)).toHaveLength(0);
  });

  it('format| refuses when a download is already queued', async () => {
    const { env, userPlans } = createTestEnv();
    userPlans.store.set('premium:123', 'true');
    userPlans.store.set('dl_queue:123', 'true');
    const calls = installFetchMock();
    await processUpdate(env, callbackUpdate('format|https%3A%2F%2Fyoutu.be%2Fabc|137'));
    expect(answers(calls)[0].body.text).toBe('⚠️ You already have a download in progress. Please wait!');
    expect(answers(calls)[0].body.show_alert).toBe(true);
    expect(dispatchCalls(calls)).toHaveLength(0);
  });

  it('format| with S3 enabled asks for the delivery method', async () => {
    const { env, userPlans, botState } = createTestEnv({ ENABLE_S3: 'true' });
    userPlans.store.set('premium:123', 'true');
    const calls = installFetchMock();
    await processUpdate(env, callbackUpdate('format|https%3A%2F%2Fyoutu.be%2Fabc|137'));

    expect(botState.store.get('dl_choice:123')).toBe(JSON.stringify({ url: 'https://youtu.be/abc', format: '137' }));
    expect(userPlans.store.has('dl_queue:123')).toBe(false);
    const bale = baleCalls(calls);
    expect(bale.map(baleMethod)).toEqual(['sendMessage', 'answerCallbackQuery']);
    expect(bale[0].body.text).toBe('📤 *Choose delivery method:*');
    expect(bale[0].body.reply_markup).toEqual({
      inline_keyboard: [[
        { text: '📥 Send to Bale', callback_data: 'dlmethod|bale' },
        { text: '☁️ Send to S3', callback_data: 'dlmethod|s3' },
      ]],
    });
    expect(answers(calls)[0].body.text).toBe('Select delivery method');
  });

  it('dlmethod| starts a video download with the chosen delivery', async () => {
    const { env, userPlans, botState } = createTestEnv();
    botState.store.set('dl_choice:123', JSON.stringify({ url: 'https://youtu.be/abc', format: '137' }));
    const calls = installFetchMock();
    await processUpdate(env, callbackUpdate('dlmethod|s3'));
    expect(botState.store.has('dl_choice:123')).toBe(false);
    expect(userPlans.store.get('dl_queue:123')).toBe('true');
    expect(lastDispatch(calls).body.inputs).toEqual({
      action: 'download',
      chat_id: '123',
      video_url: 'https://youtu.be/abc',
      format_id: '137',
      delivery: 's3',
    });
  });

  it('dlmethod| starts a music download for music choices', async () => {
    const { env, botState } = createTestEnv();
    botState.store.set('dl_choice:123', JSON.stringify({ url: 'https://youtu.be/song', type: 'music' }));
    const calls = installFetchMock();
    await processUpdate(env, callbackUpdate('dlmethod|bale'));
    expect(lastDispatch(calls).body.inputs).toEqual({
      action: 'music_download',
      chat_id: '123',
      video_url: 'https://youtu.be/song',
      delivery: 'bale',
    });
  });

  it('dlmethod| expires an unknown session', async () => {
    const { env } = createTestEnv();
    const calls = installFetchMock();
    await processUpdate(env, callbackUpdate('dlmethod|bale'));
    expect(answers(calls)[0].body).toMatchObject({ text: 'Session expired.', show_alert: true });
  });
});

describe('other download callbacks', () => {
  it('ig_dlmethod| dispatches the stored Instagram URL', async () => {
    const { env, userPlans, botState } = createTestEnv();
    botState.store.set('ig_choice:123', 'https://www.instagram.com/reel/ABC123');
    const calls = installFetchMock();
    await processUpdate(env, callbackUpdate('ig_dlmethod|s3'));
    expect(botState.store.has('ig_choice:123')).toBe(false);
    expect(userPlans.store.get('dl_queue:123')).toBe('true');
    expect(lastDispatch(calls).body.inputs).toEqual({
      action: 'instagram',
      chat_id: '123',
      video_url: 'https://www.instagram.com/reel/ABC123',
      delivery: 's3',
    });
  });

  it('music| with S3 disabled starts the download', async () => {
    const { env, userPlans, botState } = createTestEnv();
    const calls = installFetchMock();
    await processUpdate(env, callbackUpdate(`music|${encodeURIComponent('https://youtu.be/song')}`));
    const put = botState.puts.find((p) => p.key === 'dl_choice:123')!;
    expect(put.options).toEqual({ expirationTtl: 120 });
    expect(JSON.parse(put.value)).toEqual({ url: 'https://youtu.be/song', type: 'music' });
    expect(botState.store.has('dl_choice:123')).toBe(false);
    expect(userPlans.store.get('dl_queue:123')).toBe('true');
    expect(lastDispatch(calls).body.inputs).toEqual({
      action: 'music_download',
      chat_id: '123',
      video_url: 'https://youtu.be/song',
      delivery: 'bale',
    });
  });

  it('music| with S3 enabled asks for the delivery method', async () => {
    const { env, botState } = createTestEnv({ ENABLE_S3: 'true' });
    const calls = installFetchMock();
    await processUpdate(env, callbackUpdate(`music|${encodeURIComponent('https://youtu.be/song')}`));
    expect(botState.store.get('dl_choice:123')).toBe(JSON.stringify({ url: 'https://youtu.be/song', type: 'music' }));
    expect(baleCalls(calls).map(baleMethod)).toEqual(['sendMessage', 'answerCallbackQuery']);
    expect(dispatchCalls(calls)).toHaveLength(0);
  });
});

describe('youtube callbacks', () => {
  it('ytdl| sends a youtu.be link', async () => {
    const { env } = createTestEnv();
    const calls = installFetchMock();
    await processUpdate(env, callbackUpdate('ytdl|dQw4w9WgXcQ'));
    const bale = baleCalls(calls);
    expect(bale[0].body).toEqual({ chat_id: 123, text: 'https://youtu.be/dQw4w9WgXcQ' });
    expect(answers(calls)[0].body.text).toBe('✅ Link sent for download.');
  });

  it('thumb| sends the thumbnail photo', async () => {
    const { env } = createTestEnv();
    const calls = installFetchMock();
    await processUpdate(env, callbackUpdate('thumb|dQw4w9WgXcQ'));
    const bale = baleCalls(calls);
    expect(bale[0].body).toEqual({
      chat_id: 123,
      photo: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/maxresdefault.jpg',
      caption: 'Thumbnail for dQw4w9WgXcQ',
    });
    expect(answers(calls)[0].body.text).toBe('🖼️ Thumbnail sent.');
  });

  it('yt_next| edits the message with the next page', async () => {
    const { env, botState } = createTestEnv();
    botState.store.set('yt_query:123', 'cats');
    botState.store.set('yt_filter:123', 'date');
    const calls = installFetchMock();
    await processUpdate(env, callbackUpdate('yt_next|TOKEN123'));
    const bale = baleCalls(calls);
    const edit = bale.find((c) => baleMethod(c) === 'editMessageText')!;
    expect(edit.body).toEqual({
      chat_id: 123,
      message_id: 77,
      text: '⚠️ No more video results found.',
      parse_mode: 'Markdown',
      reply_markup: { inline_keyboard: [] },
    });
    const answer = answers(calls)[0];
    expect(answer.body.show_alert).toBe(false);
  });

  it('yt_next| reports an expired search session', async () => {
    const { env } = createTestEnv();
    const calls = installFetchMock();
    await processUpdate(env, callbackUpdate('yt_next|TOKEN123'));
    expect(answers(calls)[0].body).toMatchObject({ text: 'Search session expired.', show_alert: true });
  });
});

describe('paper callbacks', () => {
  it('paper| sends the PDF directly when Bale accepts the URL', async () => {
    const { env, userPlans } = createTestEnv();
    const calls = installFetchMock();
    const pdf = 'https://arxiv.org/pdf/1234.pdf';
    await processUpdate(env, callbackUpdate(`paper|${encodeURIComponent(pdf)}|${encodeURIComponent('A Paper')}`));
    const sendDoc = baleCalls(calls).find((c) => baleMethod(c) === 'sendDocument')!;
    expect(sendDoc.body).toEqual({ chat_id: 123, document: pdf, caption: 'A Paper' });
    expect(answers(calls)[0].body.text).toBe('✅ Paper sent.');
    expect(userPlans.store.has('dl_queue:123')).toBe(false);
    expect(dispatchCalls(calls)).toHaveLength(0);
  });

  it('paper| falls back to the workflow when direct send fails', async () => {
    const { env, userPlans } = createTestEnv();
    const calls = installFetchMock((url) => {
      if (url.includes('/sendDocument')) return jsonResponse({ ok: false });
      return undefined;
    });
    const pdf = 'https://arxiv.org/pdf/1234.pdf';
    await processUpdate(env, callbackUpdate(`paper|${encodeURIComponent(pdf)}|${encodeURIComponent('A Paper')}`));
    expect(userPlans.store.get('dl_queue:123')).toBe('true');
    expect(answers(calls)[0].body.text).toBe('⏳ Downloading via workflow…');
    expect(baleCalls(calls).some((c) => c.body?.text === "📥 Large paper – processing. You'll receive the file shortly.")).toBe(true);
    expect(lastDispatch(calls)).toEqual({
      workflow: 'paper_download.yml',
      body: {
        ref: 'main',
        inputs: { chat_id: '123', paper_url: pdf, title: 'A Paper' },
      },
    });
  });

  it('paper_next|/paper_prev| re-run the search and edit the message', async () => {
    const { env } = createTestEnv();
    const calls = installFetchMock();
    await processUpdate(env, callbackUpdate('paper_next|quantum|10'));
    const edit = baleCalls(calls).find((c) => baleMethod(c) === 'editMessageText')!;
    expect(edit.body).toEqual({
      chat_id: 123,
      message_id: 77,
      text: 'No scholarly articles found. Try a broader query.',
      parse_mode: 'Markdown',
      reply_markup: { inline_keyboard: [] },
    });
    expect(answers(calls)[0].body.show_alert).toBe(false);
  });
});

describe('weather callback', () => {
  it('weather| reports expired data when the forecast cannot be fetched', async () => {
    const { env } = createTestEnv();
    const calls = installFetchMock();
    await processUpdate(env, callbackUpdate('weather|Tehran|1'));
    expect(answers(calls)[0].body).toMatchObject({ text: 'Weather data expired.', show_alert: true });
  });
});

describe('github callbacks', () => {
  it('gh_search| edits the message with search results', async () => {
    const { env } = createTestEnv();
    const calls = installFetchMock();
    await processUpdate(env, callbackUpdate('gh_search|react|2'));
    const edit = baleCalls(calls).find((c) => baleMethod(c) === 'editMessageText')!;
    expect(edit.body.text).toBe('No repositories found.');
    expect(edit.body.message_id).toBe(77);
    expect(answers(calls)[0].body.show_alert).toBe(false);
  });

  it('gh_tree| renders directory contents', async () => {
    const { env } = createTestEnv();
    const calls = installFetchMock((url) => {
      if (url.includes('/repos/owner/repo/contents/')) {
        return jsonResponse([
          { name: 'README.md', path: 'README.md', type: 'file', size: 2048, download_url: null, html_url: 'https://github.com/owner/repo/blob/main/README.md' },
        ]);
      }
      return undefined;
    });
    await processUpdate(env, callbackUpdate(`gh_tree|${encodeURIComponent('owner/repo')}|`));
    const edit = baleCalls(calls).find((c) => baleMethod(c) === 'editMessageText')!;
    expect(edit.body.text).toContain('📂 *owner/repo*');
    expect(edit.body.text).toContain('📄 README.md (2.0 KB)');
    expect(edit.body.reply_markup.inline_keyboard[0][0].callback_data).toBe(
      `gh_file|${encodeURIComponent('owner/repo')}|${encodeURIComponent('README.md')}`
    );
  });

  it('gh_item_detail| renders an issue with comments', async () => {
    const { env } = createTestEnv();
    const calls = installFetchMock((url) => {
      if (url.includes('/issues/5/comments')) {
        return jsonResponse([{ user: { login: 'alice' }, body: 'looks good', created_at: '2024-01-02T03:04:05Z' }]);
      }
      if (url.endsWith('/issues/5')) {
        return jsonResponse({
          number: 5,
          title: 'Bug report',
          state: 'open',
          html_url: 'https://github.com/owner/repo/issues/5',
          user: { login: 'bob' },
          labels: [{ name: 'bug' }],
          comments: 1,
        });
      }
      return undefined;
    });
    await processUpdate(env, callbackUpdate(`gh_item_detail|issues|${encodeURIComponent('owner/repo')}|5`));
    const edit = baleCalls(calls).find((c) => baleMethod(c) === 'editMessageText')!;
    expect(edit.body.text).toContain('Issue #5');
    expect(edit.body.text).toContain('looks good');
    expect(edit.body.reply_markup.inline_keyboard[0][0].callback_data).toBe(
      `gh_issues|${encodeURIComponent('owner/repo')}|open`
    );
  });

  it('gh_dl| sends the archive directly when Bale accepts it', async () => {
    const { env, userPlans } = createTestEnv();
    const calls = installFetchMock();
    await processUpdate(env, callbackUpdate(`gh_dl|${encodeURIComponent('owner/repo')}`));
    expect(answers(calls)[0].body.text).toBe('✅ Sent ZIP.');
    expect(userPlans.store.has('dl_queue:123')).toBe(false);
    expect(dispatchCalls(calls)).toHaveLength(0);
  });

  it('gh_dl| falls back to the download workflow', async () => {
    const { env, userPlans } = createTestEnv();
    const calls = installFetchMock((url) => {
      if (url.includes('/sendDocument')) return jsonResponse({ ok: false });
      return undefined;
    });
    await processUpdate(env, callbackUpdate(`gh_dl|${encodeURIComponent('owner/repo')}`));
    expect(userPlans.store.get('dl_queue:123')).toBe('true');
    expect(answers(calls)[0].body.text).toBe('Downloading via workflow...');
    expect(lastDispatch(calls)).toEqual({
      workflow: 'gh_download.yml',
      body: { ref: 'main', inputs: { chat_id: '123', repo_full: 'owner/repo' } },
    });
  });
});

describe('check_premium callback', () => {
  it('reports admin access', async () => {
    const { env } = createTestEnv();
    const calls = installFetchMock();
    await processUpdate(env, callbackUpdate('check_premium', 999));
    expect(answers(calls)[0].body).toMatchObject({
      text: '✅ You have premium/admin access.',
      show_alert: true,
    });
  });

  it('reports missing access', async () => {
    const { env, userPlans } = createTestEnv();
    const calls = installFetchMock();
    await processUpdate(env, callbackUpdate('check_premium'));
    expect(answers(calls)[0].body).toMatchObject({
      text: '❌ No premium subscription found.',
      show_alert: true,
    });
    userPlans.store.set('premium:123', 'true');
  });
});
