// worker/src/services/download-queue.ts
import type { Env } from '../env';
import { downloadQueueKey } from '../lib/keys';

export async function isDownloadQueued(env: Env, chatId: string | number): Promise<boolean> {
  return (await env.USER_PLANS.get(downloadQueueKey(chatId))) === 'true';
}

export async function setDownloadQueued(env: Env, chatId: string | number): Promise<void> {
  await env.USER_PLANS.put(downloadQueueKey(chatId), 'true');
}

export async function clearDownloadQueued(env: Env, chatId: string | number): Promise<void> {
  await env.USER_PLANS.delete(downloadQueueKey(chatId));
}
