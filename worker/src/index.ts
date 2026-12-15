// worker/src/index.ts
import type { Env } from './env';
import { downloadQueueKey } from './lib/keys';
import { processTelegramUpdate } from './features/telegram-bridge';
import { pollUpdates } from './services/polling';
import { maybeTriggerS3Cleanup } from './services/s3-cleanup';

export default {
  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(pollUpdates(env));
    ctx.waitUntil(maybeTriggerS3Cleanup(env));
  },
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/github/done' && request.method === 'POST') {
      const body = await request.json() as any;
      if (body.secret === env.WORKER_SECRET && body.chat_id) {
        await env.USER_PLANS.delete(downloadQueueKey(body.chat_id));
        return Response.json({ success: true, message: 'Queue unlocked' });
      }
      return new Response('Unauthorized', { status: 401 });
    }

    // ---------- Telegram webhook ----------
    if (url.pathname === '/telegram/webhook' && request.method === 'POST') {
      const update: any = await request.json();
      ctx.waitUntil(processTelegramUpdate(env, update));
      return new Response('OK');
    }

    return new Response('Not found', { status: 404 });
  }
};
