// worker/src/index.ts
import type { Env } from './env';
import { downloadQueueKey } from './lib/keys';
import { processTelegramUpdate } from './features/telegram-bridge';
import { fetchChannelFeedXml } from './features/youtube/channel';
import {
  processChannelMonitorRun,
  startChannelMonitorRun,
  triggerChannelMonitorWorkflow,
} from './services/channel-monitor';
import { applyChannelStateUpdates, getChannels } from './services/channels';
import { pollUpdates } from './services/polling';
import { maybeTriggerS3Cleanup } from './services/s3-cleanup';

export default {
  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    const cron = controller.cron;
    if (cron === '0 6 * * *') {
      // Daily: trigger the GitHub Actions channel monitor workflow.
      ctx.waitUntil(triggerChannelMonitorWorkflow(env));
      return;
    }
    if (cron === '0 18 * * *') {
      // Evening: run the Worker-side channel check.
      ctx.waitUntil((async () => {
        await startChannelMonitorRun(env);
        await processChannelMonitorRun(env);
      })());
      return;
    }
    ctx.waitUntil(pollUpdates(env));
    ctx.waitUntil(maybeTriggerS3Cleanup(env));
    // Continue an in-progress Worker channel check one step at a time.
    ctx.waitUntil(processChannelMonitorRun(env));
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

    // ---------- Internal channel-monitor API ----------
    if (url.pathname === '/channels/snapshot' && request.method === 'POST') {
      let body: any;
      try {
        body = await request.json();
      } catch {
        return new Response('Bad Request', { status: 400 });
      }
      if (!env.WORKER_SECRET || !body || body.secret !== env.WORKER_SECRET) {
        return new Response('Unauthorized', { status: 401 });
      }
      return Response.json({ channels: await getChannels(env) });
    }

    if (url.pathname === '/channels/state' && request.method === 'POST') {
      let body: any;
      try {
        body = await request.json();
      } catch {
        return new Response('Bad Request', { status: 400 });
      }
      if (!env.WORKER_SECRET || !body || body.secret !== env.WORKER_SECRET) {
        return new Response('Unauthorized', { status: 401 });
      }
      if (!Array.isArray(body.updates)) {
        return new Response('Bad Request', { status: 400 });
      }
      const updated = await applyChannelStateUpdates(env, body.updates);
      return Response.json({ success: true, updated });
    }

    if (url.pathname === '/channels/feed' && request.method === 'POST') {
      let body: any;
      try {
        body = await request.json();
      } catch {
        return new Response('Bad Request', { status: 400 });
      }
      if (!env.WORKER_SECRET || !body || body.secret !== env.WORKER_SECRET) {
        return new Response('Unauthorized', { status: 401 });
      }
      if (typeof body.channel_id !== 'string' || !/^UC[A-Za-z0-9_-]{22}$/.test(body.channel_id)) {
        return new Response('Bad Request', { status: 400 });
      }
      const xml = await fetchChannelFeedXml(body.channel_id);
      if (!xml) {
        return new Response('Bad Gateway', { status: 502 });
      }
      return Response.json({ xml });
    }

    return new Response('Not found', { status: 404 });
  }
};
