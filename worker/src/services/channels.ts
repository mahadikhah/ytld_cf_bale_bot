// worker/src/services/channels.ts
import type { Env } from '../env';
import { YT_CHANNELS_KEY } from '../lib/keys';
import { resolveChannelInput } from '../features/youtube/channel';

export interface ChannelRecord {
  id: string;
  title: string;
  handle?: string;
  url?: string;
  lastVideoId?: string | null;
  lastPublished?: string | null;
  lastCheckedAt?: number | null;
  addedAt?: number;
}

export interface ChannelStateUpdate {
  id?: unknown;
  lastVideoId?: unknown;
  lastPublished?: unknown;
}

export const MAX_CHANNELS = 50;

export async function getChannels(env: Env): Promise<ChannelRecord[]> {
  const raw = await env.BOT_STATE.get(YT_CHANNELS_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is ChannelRecord =>
        !!item &&
        typeof item === 'object' &&
        typeof item.id === 'string' &&
        typeof item.title === 'string'
    );
  } catch {
    return [];
  }
}

export async function saveChannels(env: Env, channels: ChannelRecord[]): Promise<void> {
  await env.BOT_STATE.put(YT_CHANNELS_KEY, JSON.stringify(channels));
}

export type AddChannelResult =
  | { ok: true; channel: ChannelRecord; feedAvailable: boolean; latestVideoTitle: string | null }
  | { ok: false; reason: 'not_found' | 'duplicate' | 'limit'; id?: string };

export async function addChannel(env: Env, input: string): Promise<AddChannelResult> {
  const resolved = await resolveChannelInput(input);
  if (!resolved) return { ok: false, reason: 'not_found' };

  const channels = await getChannels(env);
  if (channels.some((channel) => channel.id === resolved.id)) {
    return { ok: false, reason: 'duplicate', id: resolved.id };
  }
  if (channels.length >= MAX_CHANNELS) {
    return { ok: false, reason: 'limit' };
  }

  const channel: ChannelRecord = {
    id: resolved.id,
    title: resolved.title,
    handle: resolved.handle,
    url: resolved.url,
    lastVideoId: resolved.latestVideoId ?? null,
    lastPublished: resolved.latestPublished ?? null,
    addedAt: Math.floor(Date.now() / 1000),
  };
  channels.push(channel);
  await saveChannels(env, channels);
  return {
    ok: true,
    channel,
    feedAvailable: resolved.feedAvailable,
    latestVideoTitle: resolved.latestVideoTitle,
  };
}

function normalizeHandle(value: string): string {
  return value.trim().replace(/^@/, '').toLowerCase();
}

export function findChannelIndex(channels: ChannelRecord[], target: string): number {
  const value = target.trim();
  if (!value) return -1;

  if (/^\d+$/.test(value)) {
    const index = parseInt(value, 10) - 1;
    return index >= 0 && index < channels.length ? index : -1;
  }

  const normalizedHandle = normalizeHandle(value);
  const normalizedUrl = value.replace(/\/+$/, '');
  return channels.findIndex(
    (channel) =>
      channel.id === value ||
      (channel.handle ? normalizeHandle(channel.handle) === normalizedHandle : false) ||
      (channel.url ? channel.url.replace(/\/+$/, '') === normalizedUrl : false)
  );
}

export type RemoveChannelResult =
  | { ok: true; channel: ChannelRecord }
  | { ok: false; reason: 'not_found' };

export async function removeChannel(env: Env, target: string): Promise<RemoveChannelResult> {
  const channels = await getChannels(env);
  const index = findChannelIndex(channels, target);
  if (index === -1) return { ok: false, reason: 'not_found' };
  const [channel] = channels.splice(index, 1);
  await saveChannels(env, channels);
  return { ok: true, channel };
}

export type RenameChannelResult =
  | { ok: true; channel: ChannelRecord }
  | { ok: false; reason: 'not_found' | 'invalid' };

export async function renameChannel(
  env: Env,
  target: string,
  newTitle: string
): Promise<RenameChannelResult> {
  const title = newTitle.trim();
  if (!title || title.length > 80) return { ok: false, reason: 'invalid' };

  const channels = await getChannels(env);
  const index = findChannelIndex(channels, target);
  if (index === -1) return { ok: false, reason: 'not_found' };
  channels[index] = { ...channels[index], title };
  await saveChannels(env, channels);
  return { ok: true, channel: channels[index] };
}

export async function applyChannelStateUpdates(env: Env, updates: unknown[]): Promise<number> {
  const channels = await getChannels(env);
  const indexById = new Map(channels.map((channel, index) => [channel.id, index]));
  const now = Math.floor(Date.now() / 1000);
  let updated = 0;

  for (const raw of updates) {
    if (!raw || typeof raw !== 'object') continue;
    const update = raw as ChannelStateUpdate;
    if (typeof update.id !== 'string') continue;
    const index = indexById.get(update.id);
    if (index === undefined) continue;

    const channel = channels[index];
    if (typeof update.lastVideoId === 'string' || update.lastVideoId === null) {
      channel.lastVideoId = update.lastVideoId as string | null;
    }
    if (typeof update.lastPublished === 'string' || update.lastPublished === null) {
      channel.lastPublished = update.lastPublished as string | null;
    }
    channel.lastCheckedAt = now;
    updated++;
  }

  if (updated > 0) await saveChannels(env, channels);
  return updated;
}
