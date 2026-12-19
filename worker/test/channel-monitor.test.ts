import { describe, it, expect, afterEach, vi } from 'vitest';
import {
  processChannelMonitorRun,
  startChannelMonitorRun,
  triggerChannelMonitorWorkflow,
} from '../src/services/channel-monitor';
import {
  parseChannelFeedEntries,
  selectNewChannelEntries,
} from '../src/features/youtube/channel';
import { baleCalls, createTestEnv, installFetchMock } from './helpers';

afterEach(() => {
  vi.unstubAllGlobals();
});

const CHANNEL_A = 'UCaaaaaaaaaaaaaaaaaaaaaa';
const CHANNEL_B = 'UCbbbbbbbbbbbbbbbbbbbbbb';

function textResponse(body: string, status = 200): Response {
  return new Response(body, { status, headers: { 'Content-Type': 'text/html' } });
}

function jsonResponse(data: any): Response {
  return new Response(JSON.stringify(data), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

function feedXml(entries: Array<{ id: string; title: string; published: string; thumb?: string }>, channelTitle = 'Carwow'): string {
  const entryXml = entries
    .map(
      (entry) => `<entry>
  <yt:videoId>${entry.id}</yt:videoId>
  <title>${entry.title}</title>
  <published>${entry.published}</published>
  ${entry.thumb ? `<media:group><media:thumbnail url="${entry.thumb}"/></media:group>` : ''}
</entry>`
    )
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015"
      xmlns:media="http://search.yahoo.com/mrss/"
      xmlns="http://www.w3.org/2005/Atom">
  <title>${channelTitle}</title>
  ${entryXml}
</feed>`;
}

const SAMPLE_FEED = feedXml([
  { id: 'NEW2', title: 'Newest video', published: '2026-03-03T10:00:00+00:00', thumb: 'https://i.ytimg.com/vi/NEW2/hqdefault.jpg' },
  { id: 'NEW1', title: 'Newer video', published: '2026-03-02T10:00:00+00:00' },
  { id: 'OLD1', title: 'Old video', published: '2026-03-01T10:00:00+00:00' },
]);

describe('channel feed entry parsing', () => {
  it('parses entries, titles, thumbnails and preserves order', () => {
    const entries = parseChannelFeedEntries(SAMPLE_FEED);
    expect(entries.map((e) => e.videoId)).toEqual(['NEW2', 'NEW1', 'OLD1']);
    expect(entries[0]).toEqual({
      videoId: 'NEW2',
      title: 'Newest video',
      published: '2026-03-03T10:00:00+00:00',
      thumbnailUrl: 'https://i.ytimg.com/vi/NEW2/hqdefault.jpg',
    });
    expect(entries[1].thumbnailUrl).toBeNull();
  });

  it('selects new entries using last video id, then timestamp fallback', () => {
    const entries = parseChannelFeedEntries(SAMPLE_FEED);
    expect(selectNewChannelEntries(entries, null, null)).toEqual([]);
    expect(selectNewChannelEntries(entries, 'OLD1', '2026-03-01T10:00:00+00:00').map((e) => e.videoId))
      .toEqual(['NEW1', 'NEW2']);
    expect(selectNewChannelEntries(entries, 'MISSING', '2026-03-01T12:00:00+00:00').map((e) => e.videoId))
      .toEqual(['NEW1', 'NEW2']);
    expect(selectNewChannelEntries(entries, 'NEW2', '2026-03-03T10:00:00+00:00')).toEqual([]);
  });
});

describe('Worker channel monitor run', () => {
  it('checks channels one by one, sends title+thumbnail+link alerts, then saves state', async () => {
    const calls = installFetchMock((url) => {
      if (url.includes('/feeds/videos.xml')) return textResponse(SAMPLE_FEED);
      return undefined;
    });
    const { env, botState } = createTestEnv();
    botState.store.set('yt_channels', JSON.stringify([
      {
        id: CHANNEL_A,
        title: 'Carwow',
        lastVideoId: 'OLD1',
        lastPublished: '2026-03-01T10:00:00+00:00',
      },
    ]));

    expect(await startChannelMonitorRun(env)).toBe(true);
    await processChannelMonitorRun(env);

    const bale = baleCalls(calls);
    expect(bale).toHaveLength(2);
    expect(bale[0].url).toContain('/sendMessage');
    expect(bale[0].body.chat_id).toBe(999);
    expect(bale[0].body.text).toContain('New video from Carwow');
    expect(bale[0].body.text).toContain('Newer video');
    expect(bale[0].body.text).toContain('https://www.youtube.com/watch?v=NEW1');
    expect(bale[1].url).toContain('/sendPhoto');
    expect(bale[1].body.chat_id).toBe(999);
    expect(bale[1].body.photo).toBe('https://i.ytimg.com/vi/NEW2/hqdefault.jpg');
    expect(bale[1].body.caption).toContain('Newest video');
    expect(bale[1].body.caption).toContain('https://www.youtube.com/watch?v=NEW2');

    const stored = JSON.parse(botState.store.get('yt_channels')!);
    expect(stored[0]).toMatchObject({
      id: CHANNEL_A,
      lastVideoId: 'NEW2',
      lastPublished: '2026-03-03T10:00:00+00:00',
    });
    expect(typeof stored[0].lastCheckedAt).toBe('number');
    expect(botState.store.has('yt_channel_run')).toBe(false);
  });

  it('falls back to a text message when sendPhoto fails', async () => {
    const feed = feedXml([
      { id: 'NEW2', title: 'Newest video', published: '2026-03-03T10:00:00+00:00', thumb: 'https://i.ytimg.com/vi/NEW2/hqdefault.jpg' },
      { id: 'OLD1', title: 'Old video', published: '2026-03-01T10:00:00+00:00' },
    ]);
    const calls = installFetchMock((url) => {
      if (url.includes('/feeds/videos.xml')) return textResponse(feed);
      if (url.includes('/sendPhoto')) return jsonResponse({ ok: false });
      return undefined;
    });
    const { env, botState } = createTestEnv();
    botState.store.set('yt_channels', JSON.stringify([
      { id: CHANNEL_A, title: 'Carwow', lastVideoId: 'OLD1', lastPublished: '2026-03-01T10:00:00+00:00' },
    ]));

    await startChannelMonitorRun(env);
    await processChannelMonitorRun(env);

    const bale = baleCalls(calls);
    expect(bale.map((c) => c.url.split('/').pop())).toEqual(['sendPhoto', 'sendMessage']);
    expect(bale[1].body.text).toContain('https://www.youtube.com/watch?v=NEW2');
  });

  it('baselines channels without saved state without sending alerts', async () => {
    const calls = installFetchMock((url) => {
      if (url.includes('/feeds/videos.xml')) return textResponse(SAMPLE_FEED);
      return undefined;
    });
    const { env, botState } = createTestEnv();
    botState.store.set('yt_channels', JSON.stringify([
      { id: CHANNEL_A, title: 'Carwow' },
    ]));

    await startChannelMonitorRun(env);
    await processChannelMonitorRun(env);

    expect(baleCalls(calls)).toHaveLength(0);
    const stored = JSON.parse(botState.store.get('yt_channels')!);
    expect(stored[0]).toMatchObject({
      lastVideoId: 'NEW2',
      lastPublished: '2026-03-03T10:00:00+00:00',
    });
    expect(botState.store.has('yt_channel_run')).toBe(false);
  });

  it('checks all channels before sending collected alerts', async () => {
    const calls = installFetchMock((url) => {
      if (url.includes(`channel_id=${CHANNEL_A}`)) {
        return textResponse(feedXml([
          { id: 'A_NEW', title: 'A new', published: '2026-03-03T10:00:00+00:00' },
          { id: 'A_OLD', title: 'A old', published: '2026-03-01T10:00:00+00:00' },
        ], 'Channel A'));
      }
      if (url.includes(`channel_id=${CHANNEL_B}`)) {
        return textResponse(feedXml([
          { id: 'B_NEW', title: 'B new', published: '2026-03-03T10:00:00+00:00' },
          { id: 'B_OLD', title: 'B old', published: '2026-03-01T10:00:00+00:00' },
        ], 'Channel B'));
      }
      return undefined;
    });
    const { env, botState } = createTestEnv();
    botState.store.set('yt_channels', JSON.stringify([
      { id: CHANNEL_A, title: 'Channel A', lastVideoId: 'A_OLD', lastPublished: '2026-03-01T10:00:00+00:00' },
      { id: CHANNEL_B, title: 'Channel B', lastVideoId: 'B_OLD', lastPublished: '2026-03-01T10:00:00+00:00' },
    ]));

    await startChannelMonitorRun(env);
    await processChannelMonitorRun(env);

    const feedCalls = calls.filter((c) => c.url.includes('/feeds/videos.xml'));
    const bale = baleCalls(calls);
    expect(feedCalls).toHaveLength(2);
    expect(bale).toHaveLength(2);
    expect(bale[0].body.text).toContain('A new');
    expect(bale[1].body.text).toContain('B new');
    // Both feeds must be fetched before the first alert is sent.
    const firstBaleIndex = calls.findIndex((c) => c.url.includes('tapi.bale.ai'));
    const lastFeedIndex = calls.map((c) => c.url.includes('/feeds/videos.xml')).lastIndexOf(true);
    expect(lastFeedIndex).toBeLessThan(firstBaleIndex);
  });

  it('does not start a second run on the same UTC day', async () => {
    const { env, botState } = createTestEnv();
    botState.store.set('yt_channels', JSON.stringify([{ id: CHANNEL_A, title: 'Carwow' }]));
    botState.store.set('yt_channel_last_run', new Date().toISOString().slice(0, 10));
    expect(await startChannelMonitorRun(env)).toBe(false);
    expect(botState.store.has('yt_channel_run')).toBe(false);
  });
});

describe('Worker triggers GitHub channel monitor workflow', () => {
  it('dispatches repository event once per day', async () => {
    const calls = installFetchMock();
    const { env, botState } = createTestEnv();
    await triggerChannelMonitorWorkflow(env);

    const dispatch = calls.find((c) => c.url.includes('/dispatches'));
    expect(dispatch).toBeDefined();
    expect(dispatch!.body).toEqual({ event_type: 'channel_monitor', client_payload: {} });
    expect(botState.store.get('yt_channel_last_dispatch')).toBe(
      new Date().toISOString().slice(0, 10)
    );

    await triggerChannelMonitorWorkflow(env);
    expect(calls.filter((c) => c.url.includes('/dispatches'))).toHaveLength(1);
  });
});
