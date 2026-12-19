// worker/src/services/channel-monitor.ts
// Worker-side daily YouTube channel monitor.
// Runs channels one at a time, persists progress in KV after every step so a
// short Worker invocation never loses state, and sends alerts to the admin.
import type { Env } from '../env';
import { callBaleApi } from '../lib/bale';
import {
  YT_CHANNEL_LAST_DISPATCH_KEY,
  YT_CHANNEL_LAST_RUN_KEY,
  YT_CHANNEL_RUN_KEY,
} from '../lib/keys';
import {
  fetchChannelEntries,
  selectNewChannelEntries,
} from '../features/youtube/channel';
import { applyChannelStateUpdates, getChannels } from './channels';

const RUN_TIME_BUDGET_MS = 8000;
const RUN_MAX_AGE_MS = 3 * 60 * 60 * 1000;

interface PendingChannel {
  id: string;
  title: string;
  lastVideoId: string | null;
  lastPublished: string | null;
}

interface PendingAlert {
  channelId: string;
  channelTitle: string;
  videoId: string;
  title: string;
  thumbnailUrl: string | null;
}

interface StateUpdateRecord {
  id: string;
  lastVideoId?: string | null;
  lastPublished?: string | null;
}

interface ChannelMonitorRun {
  version: number;
  startedAt: number;
  pending: PendingChannel[];
  alerts: PendingAlert[];
  stateUpdates: StateUpdateRecord[];
  totalChannels: number;
}

function utcDateString(now = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}

async function loadRun(env: Env): Promise<ChannelMonitorRun | null> {
  const raw = await env.BOT_STATE.get(YT_CHANNEL_RUN_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      !Array.isArray(parsed.pending) ||
      !Array.isArray(parsed.alerts) ||
      !Array.isArray(parsed.stateUpdates) ||
      typeof parsed.startedAt !== 'number'
    ) {
      return null;
    }
    return parsed as ChannelMonitorRun;
  } catch {
    return null;
  }
}

async function saveRun(env: Env, run: ChannelMonitorRun): Promise<void> {
  await env.BOT_STATE.put(YT_CHANNEL_RUN_KEY, JSON.stringify(run));
}

async function clearRun(env: Env): Promise<void> {
  await env.BOT_STATE.delete(YT_CHANNEL_RUN_KEY);
}

async function sendChannelAlert(
  env: Env,
  adminChatId: number,
  alert: PendingAlert
): Promise<boolean> {
  const caption =
    `📺 New video from ${alert.channelTitle}\n` +
    `${alert.title}\n` +
    `Download: https://www.youtube.com/watch?v=${alert.videoId}`;

  if (alert.thumbnailUrl) {
    try {
      const resp = await callBaleApi(env, 'sendPhoto', {
        chat_id: adminChatId,
        photo: alert.thumbnailUrl,
        caption,
      });
      if (resp && resp.ok) return true;
      console.warn(`Channel monitor: sendPhoto failed for ${alert.videoId}`, resp);
    } catch (e) {
      console.warn(`Channel monitor: sendPhoto error for ${alert.videoId}`, e);
    }
  }

  try {
    const resp = await callBaleApi(env, 'sendMessage', {
      chat_id: adminChatId,
      text: caption,
    });
    return !!(resp && resp.ok);
  } catch (e) {
    console.error(`Channel monitor: sendMessage error for ${alert.videoId}`, e);
    return false;
  }
}

/** Begin a new run if one is not already active and today's run has not happened. */
export async function startChannelMonitorRun(env: Env): Promise<boolean> {
  const now = Date.now();
  const existing = await loadRun(env);
  if (existing && now - existing.startedAt <= RUN_MAX_AGE_MS) {
    console.log('Channel monitor run already active');
    return false;
  }
  if (existing) await clearRun(env);

  const today = utcDateString(now);
  const lastRun = await env.BOT_STATE.get(YT_CHANNEL_LAST_RUN_KEY);
  if (lastRun === today) {
    console.log('Channel monitor already ran today');
    return false;
  }

  const channels = await getChannels(env);
  if (channels.length === 0) {
    console.log('No YouTube channels configured for Worker check');
    return false;
  }

  const run: ChannelMonitorRun = {
    version: 1,
    startedAt: now,
    pending: channels.map((channel) => ({
      id: channel.id,
      title: channel.title,
      lastVideoId: channel.lastVideoId ?? null,
      lastPublished: channel.lastPublished ?? null,
    })),
    alerts: [],
    stateUpdates: [],
    totalChannels: channels.length,
  };
  await saveRun(env, run);
  await env.BOT_STATE.put(YT_CHANNEL_LAST_RUN_KEY, today);
  console.log(`Channel monitor run started for ${channels.length} channel(s)`);
  return true;
}

/** Continue an active run: process channels/alerts within the invocation budget. */
export async function processChannelMonitorRun(env: Env): Promise<void> {
  const run = await loadRun(env);
  if (!run) return;

  const now = Date.now();
  if (now - run.startedAt > RUN_MAX_AGE_MS) {
    console.warn('Channel monitor run expired; discarding');
    await clearRun(env);
    return;
  }

  const deadline = now + RUN_TIME_BUDGET_MS;

  while (run.pending.length > 0 && Date.now() < deadline) {
    const channel = run.pending[0];
    try {
      const entries = await fetchChannelEntries(channel.id);
      if (entries === null) {
        console.error(`Channel monitor: failed to fetch feed for ${channel.id}`);
      } else {
        const newEntries = selectNewChannelEntries(
          entries,
          channel.lastVideoId,
          channel.lastPublished
        );
        for (const entry of newEntries) {
          run.alerts.push({
            channelId: channel.id,
            channelTitle: channel.title,
            videoId: entry.videoId,
            title: entry.title,
            thumbnailUrl: entry.thumbnailUrl,
          });
        }
        if (entries.length > 0) {
          const newest = entries[0];
          run.stateUpdates.push({
            id: channel.id,
            lastVideoId: newest.videoId,
            lastPublished: newest.published || null,
          });
        } else {
          run.stateUpdates.push({ id: channel.id });
        }
      }
    } catch (e) {
      console.error(`Channel monitor: error checking ${channel.id}:`, e);
    }
    run.pending.shift();
    await saveRun(env, run);
  }

  if (run.pending.length > 0) return;

  if (run.alerts.length > 0) {
    const adminChatId = parseInt(env.ADMIN_CHAT_ID || '', 10);
    if (!Number.isFinite(adminChatId)) {
      console.error('Channel monitor: ADMIN_CHAT_ID is not a valid number');
      await clearRun(env);
      return;
    }

    while (run.alerts.length > 0 && Date.now() < deadline) {
      const alert = run.alerts[0];
      const sent = await sendChannelAlert(env, adminChatId, alert);
      if (!sent) {
        console.error(
          `Channel monitor: failed to send alert for ${alert.videoId}; will retry`
        );
        break;
      }
      run.alerts.shift();
      await saveRun(env, run);
    }
    if (run.alerts.length > 0) return;
  }

  if (run.stateUpdates.length > 0) {
    await applyChannelStateUpdates(env, run.stateUpdates);
  }
  await clearRun(env);
  console.log(
    `Channel monitor run complete: ${run.totalChannels} channel(s) checked`
  );
}

/** Trigger the GitHub Actions channel monitor workflow once per day. */
export async function triggerChannelMonitorWorkflow(env: Env): Promise<void> {
  const today = utcDateString();
  const last = await env.BOT_STATE.get(YT_CHANNEL_LAST_DISPATCH_KEY);
  if (last === today) {
    console.log('Channel monitor workflow already dispatched today');
    return;
  }

  try {
    const [owner, repo] = env.GITHUB_REPO.split('/');
    const resp = await fetch(
      `https://api.github.com/repos/${owner}/${repo}/dispatches`,
      {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${env.GITHUB_TOKEN}`,
          'Accept': 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'Content-Type': 'application/json',
          'User-Agent': 'BaleYouTubeBot/1.0',
        },
        body: JSON.stringify({
          event_type: 'channel_monitor',
          client_payload: {},
        }),
      }
    );
    if (!resp.ok) {
      console.error('Channel monitor dispatch failed:', resp.status, await resp.text());
      return;
    }
    await env.BOT_STATE.put(YT_CHANNEL_LAST_DISPATCH_KEY, today);
    console.log('Channel monitor workflow dispatched at', new Date().toISOString());
  } catch (e) {
    console.error('Channel monitor dispatch error:', e);
  }
}
