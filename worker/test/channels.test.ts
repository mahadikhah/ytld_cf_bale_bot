import { describe, it, expect, afterEach, vi } from 'vitest';
import { processUpdate } from '../src/bot/router';
import worker from '../src/index';
import {
  baleCalls,
  createTestEnv,
  installFetchMock,
  messageUpdate,
} from './helpers';

afterEach(() => {
  vi.unstubAllGlobals();
});

const ADMIN_CHAT = 999;
const CHANNEL_A = 'UCaaaaaaaaaaaaaaaaaaaaaa';
const CHANNEL_B = 'UCbbbbbbbbbbbbbbbbbbbbbb';

function textResponse(body: string, status = 200): Response {
  return new Response(body, { status, headers: { 'Content-Type': 'text/html' } });
}

function feedXml(title: string, videoId: string, published: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns="http://www.w3.org/2005/Atom">
  <title>${title}</title>
  <entry>
    <yt:videoId>${videoId}</yt:videoId>
    <title>Latest video</title>
    <published>${published}</published>
  </entry>
</feed>`;
}

function createContext() {
  return {
    waitUntil: vi.fn(),
    passThroughOnException: vi.fn(),
  } as unknown as ExecutionContext;
}

function lastBaleText(calls: ReturnType<typeof installFetchMock>): string {
  const bale = baleCalls(calls);
  return bale[bale.length - 1].body.text;
}

describe('/channels admin commands', () => {
  it('rejects non-admin users without touching channels', async () => {
    const calls = installFetchMock();
    const { env, botState } = createTestEnv();
    await processUpdate(env, messageUpdate('/channels'));
    expect(lastBaleText(calls)).toBe('⛔ This command is only available to the admin.');
    expect(botState.store.has('yt_channels')).toBe(false);
  });

  it('lists an empty channel list for the admin', async () => {
    const calls = installFetchMock();
    const { env } = createTestEnv();
    await processUpdate(env, messageUpdate('/channels', ADMIN_CHAT));
    expect(lastBaleText(calls)).toContain('No YouTube channels configured yet.');
    expect(lastBaleText(calls)).toContain('/channels add https://www.youtube.com/@carwow');
  });

  it('adds a channel by channel ID and baselines the latest video', async () => {
    const calls = installFetchMock((url) => {
      if (url.includes('/feeds/videos.xml')) {
        return textResponse(feedXml('Carwow', 'VID1', '2026-01-01T00:00:00+00:00'));
      }
      return undefined;
    });
    const { env, botState } = createTestEnv();
    await processUpdate(env, messageUpdate(`/channels add ${CHANNEL_A}`, ADMIN_CHAT));

    const stored = JSON.parse(botState.store.get('yt_channels')!);
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({
      id: CHANNEL_A,
      title: 'Carwow',
      lastVideoId: 'VID1',
      lastPublished: '2026-01-01T00:00:00+00:00',
    });
    expect(typeof stored[0].addedAt).toBe('number');
    expect(lastBaleText(calls)).toContain('✅ Added Carwow');
    expect(lastBaleText(calls)).toContain(`ID: ${CHANNEL_A}`);
    expect(lastBaleText(calls)).toContain('Latest video: Latest video');
    expect(lastBaleText(calls)).toContain('https://www.youtube.com/watch?v=VID1');
  });

  it('resolves a @handle through the channel page and RSS feed', async () => {
    installFetchMock((url) => {
      if (url === 'https://www.youtube.com/@Carwow') {
        return textResponse(
          `<html><head><title>Carwow - YouTube</title>
          <meta itemprop="identifier" content="${CHANNEL_B}"></head></html>`
        );
      }
      if (url.includes('/feeds/videos.xml')) {
        return textResponse(feedXml('Carwow &amp; friends', 'VID2', '2026-02-02T00:00:00+00:00'));
      }
      return undefined;
    });
    const { env, botState } = createTestEnv();
    await processUpdate(env, messageUpdate('/channels add @Carwow', ADMIN_CHAT));

    const stored = JSON.parse(botState.store.get('yt_channels')!);
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({
      id: CHANNEL_B,
      title: 'Carwow & friends',
      handle: '@Carwow',
      url: 'https://www.youtube.com/@Carwow',
      lastVideoId: 'VID2',
    });
  });

  it('rejects duplicate and unresolvable channels', async () => {
    const calls = installFetchMock((url) => {
      if (url.includes('/feeds/videos.xml')) {
        return textResponse(feedXml('Carwow', 'VID1', '2026-01-01T00:00:00+00:00'));
      }
      return undefined;
    });
    const { env, botState } = createTestEnv();
    botState.store.set('yt_channels', JSON.stringify([{ id: CHANNEL_A, title: 'Carwow' }]));

    await processUpdate(env, messageUpdate(`/channels add ${CHANNEL_A}`, ADMIN_CHAT));
    expect(lastBaleText(calls)).toContain('already in the list');

    await processUpdate(env, messageUpdate('/channels add not-a-channel', ADMIN_CHAT));
    expect(lastBaleText(calls)).toContain('Channel not found');

    expect(JSON.parse(botState.store.get('yt_channels')!)).toHaveLength(1);
  });

  it('removes and renames channels by index or handle', async () => {
    const calls = installFetchMock();
    const { env, botState } = createTestEnv();
    botState.store.set('yt_channels', JSON.stringify([
      { id: CHANNEL_A, title: 'Carwow', handle: '@carwow' },
      { id: CHANNEL_B, title: 'Laravel Daily', handle: '@LaravelDaily' },
    ]));

    await processUpdate(env, messageUpdate('/channels remove 2', ADMIN_CHAT));
    expect(lastBaleText(calls)).toContain('Removed: Laravel Daily');
    expect(JSON.parse(botState.store.get('yt_channels')!)).toHaveLength(1);

    await processUpdate(env, messageUpdate('/channels rename @carwow Carwow Reviews', ADMIN_CHAT));
    expect(lastBaleText(calls)).toContain('Renamed to: Carwow Reviews');
    expect(JSON.parse(botState.store.get('yt_channels')!)[0].title).toBe('Carwow Reviews');

    await processUpdate(env, messageUpdate('/channels remove @carwow', ADMIN_CHAT));
    expect(JSON.parse(botState.store.get('yt_channels')!)).toHaveLength(0);
  });

  it('lists configured channels with last-seen state', async () => {
    const calls = installFetchMock();
    const { env, botState } = createTestEnv();
    botState.store.set('yt_channels', JSON.stringify([
      {
        id: CHANNEL_A,
        title: 'Carwow',
        handle: '@carwow',
        lastVideoId: 'VID1',
        lastCheckedAt: 1766000000,
      },
    ]));
    await processUpdate(env, messageUpdate('/channels list', ADMIN_CHAT));
    const text = lastBaleText(calls);
    expect(text).toContain('YouTube channels (1)');
    expect(text).toContain('1. Carwow (@carwow)');
    expect(text).toContain('https://www.youtube.com/watch?v=VID1');
  });
});

describe('channel feed proxy API', () => {
  it('proxies channel feed requests only with the worker secret', async () => {
    const { env } = createTestEnv();
    const ctx = createContext();
    const calls = installFetchMock((url) => {
      if (url.includes('/feeds/videos.xml')) {
        return textResponse(feedXml('Carwow', 'VID1', '2026-01-01T00:00:00+00:00'), 200);
      }
      return undefined;
    });

    const unauthorized = await worker.fetch(new Request('https://worker.example/channels/feed', {
      method: 'POST',
      body: JSON.stringify({ secret: 'wrong', channel_id: CHANNEL_A }),
    }), env, ctx);
    expect(unauthorized.status).toBe(401);

    const badId = await worker.fetch(new Request('https://worker.example/channels/feed', {
      method: 'POST',
      body: JSON.stringify({ secret: 'worker-secret', channel_id: 'nope' }),
    }), env, ctx);
    expect(badId.status).toBe(400);

    const ok = await worker.fetch(new Request('https://worker.example/channels/feed', {
      method: 'POST',
      body: JSON.stringify({ secret: 'worker-secret', channel_id: CHANNEL_A }),
    }), env, ctx);
    expect(ok.status).toBe(200);
    const body = await ok.json();
    expect(body.xml).toContain('<title>Carwow</title>');
    expect(calls.some((c) => c.url.includes(`channel_id=${CHANNEL_A}`))).toBe(true);
  });

  it('returns 502 when the upstream feed fetch fails', async () => {
    const { env } = createTestEnv();
    const ctx = createContext();
    installFetchMock((url) => {
      if (url.includes('/feeds/videos.xml')) return new Response('', { status: 503 });
      return undefined;
    });
    const resp = await worker.fetch(new Request('https://worker.example/channels/feed', {
      method: 'POST',
      body: JSON.stringify({ secret: 'worker-secret', channel_id: CHANNEL_A }),
    }), env, ctx);
    expect(resp.status).toBe(502);
  });

  it('falls back to scraping the channel page when RSS is unavailable', async () => {
    const { env } = createTestEnv();
    const ctx = createContext();
    const ytInitialData = {
      contents: {
        twoColumnBrowseResultsRenderer: {
          tabs: [{
            tabRenderer: {
              content: {
                richGridRenderer: {
                  contents: [{
                    richItemRenderer: {
                      content: {
                        videoRenderer: {
                          videoId: 'PAGEVID1234',
                          title: { runs: [{ text: 'Page video' }] },
                          thumbnail: {
                            thumbnails: [{ url: 'https://i.ytimg.com/vi/PAGEVID1234/hqdefault.jpg' }],
                          },
                          publishedTimeText: { simpleText: '1 day ago' },
                        },
                      },
                    },
                  }],
                },
              },
            },
          }],
        },
      },
    };
    const pageHtml = `<html><head><title>Carwow - YouTube</title></head><body>
      <script>var ytInitialData = ${JSON.stringify(ytInitialData)};</script>
    </body></html>`;
    const calls = installFetchMock((url) => {
      if (url.includes('/feeds/videos.xml')) return new Response('', { status: 503 });
      if (url.includes(`/channel/${CHANNEL_A}/videos`)) {
        return new Response(pageHtml, { status: 200, headers: { 'Content-Type': 'text/html' } });
      }
      return undefined;
    });

    const resp = await worker.fetch(new Request('https://worker.example/channels/feed', {
      method: 'POST',
      body: JSON.stringify({ secret: 'worker-secret', channel_id: CHANNEL_A }),
    }), env, ctx);
    expect(resp.status).toBe(200);
    const body = await resp.json();
    expect(body.xml).toContain('<yt:videoId>PAGEVID1234</yt:videoId>');
    expect(body.xml).toContain('<title>Page video</title>');
    expect(body.xml).toContain('https://i.ytimg.com/vi/PAGEVID1234/hqdefault.jpg');
    expect(calls.some((c) => c.url.includes(`/channel/${CHANNEL_A}/videos`))).toBe(true);
  });
});

describe('channel monitor internal API', () => {
  it('returns a snapshot only with the worker secret', async () => {
    const { env, botState } = createTestEnv();
    const channels = [{ id: CHANNEL_A, title: 'Carwow' }];
    botState.store.set('yt_channels', JSON.stringify(channels));
    const ctx = createContext();

    const unauthorized = await worker.fetch(new Request('https://worker.example/channels/snapshot', {
      method: 'POST',
      body: JSON.stringify({ secret: 'wrong' }),
    }), env, ctx);
    expect(unauthorized.status).toBe(401);

    const ok = await worker.fetch(new Request('https://worker.example/channels/snapshot', {
      method: 'POST',
      body: JSON.stringify({ secret: 'worker-secret' }),
    }), env, ctx);
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ channels });
  });

  it('merges state updates for known channels only', async () => {
    const { env, botState } = createTestEnv();
    botState.store.set('yt_channels', JSON.stringify([
      { id: CHANNEL_A, title: 'Carwow' },
      { id: CHANNEL_B, title: 'Laravel Daily' },
    ]));
    const ctx = createContext();

    const unauthorized = await worker.fetch(new Request('https://worker.example/channels/state', {
      method: 'POST',
      body: JSON.stringify({ secret: 'wrong', updates: [] }),
    }), env, ctx);
    expect(unauthorized.status).toBe(401);

    const bad = await worker.fetch(new Request('https://worker.example/channels/state', {
      method: 'POST',
      body: JSON.stringify({ secret: 'worker-secret', updates: 'nope' }),
    }), env, ctx);
    expect(bad.status).toBe(400);

    const ok = await worker.fetch(new Request('https://worker.example/channels/state', {
      method: 'POST',
      body: JSON.stringify({
        secret: 'worker-secret',
        updates: [
          { id: CHANNEL_A, lastVideoId: 'NEWVID', lastPublished: '2026-03-03T00:00:00+00:00' },
          { id: 'UCunknownunknownunknown00', lastVideoId: 'X' },
        ],
      }),
    }), env, ctx);
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ success: true, updated: 1 });

    const stored = JSON.parse(botState.store.get('yt_channels')!);
    expect(stored).toHaveLength(2);
    expect(stored[0]).toMatchObject({
      id: CHANNEL_A,
      lastVideoId: 'NEWVID',
      lastPublished: '2026-03-03T00:00:00+00:00',
    });
    expect(typeof stored[0].lastCheckedAt).toBe('number');
    expect(stored[1]).toEqual({ id: CHANNEL_B, title: 'Laravel Daily' });
  });
});
