import { describe, it, expect, afterEach, vi } from 'vitest';
import { createTestEnv, installFetchMock } from './helpers';

vi.mock('../src/services/polling', () => ({
  pollUpdates: vi.fn(async () => {}),
}));
vi.mock('../src/services/s3-cleanup', () => ({
  maybeTriggerS3Cleanup: vi.fn(async () => {}),
}));
vi.mock('../src/services/channel-monitor', () => ({
  triggerChannelMonitorWorkflow: vi.fn(async () => {}),
  startChannelMonitorRun: vi.fn(async () => true),
  processChannelMonitorRun: vi.fn(async () => {}),
}));

import worker from '../src/index';
import { pollUpdates } from '../src/services/polling';
import { maybeTriggerS3Cleanup } from '../src/services/s3-cleanup';
import {
  processChannelMonitorRun,
  startChannelMonitorRun,
  triggerChannelMonitorWorkflow,
} from '../src/services/channel-monitor';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function createContext() {
  const pending: Promise<any>[] = [];
  const waitUntil = vi.fn((promise: Promise<any>) => {
    pending.push(promise);
  });
  return {
    ctx: { waitUntil, passThroughOnException: vi.fn() } as unknown as ExecutionContext,
    waitUntil,
    pending,
  };
}

describe('worker fetch routes', () => {
  it('POST /github/done unlocks the queue with the right secret', async () => {
    const { env, userPlans } = createTestEnv();
    userPlans.store.set('dl_queue:123', 'true');
    userPlans.store.set('dl_queue:456', 'true');
    const { ctx } = createContext();

    const request = new Request('https://worker.example/github/done', {
      method: 'POST',
      body: JSON.stringify({ secret: 'worker-secret', chat_id: '123' }),
    });
    const response = await worker.fetch(request, env, ctx);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true, message: 'Queue unlocked' });
    expect(userPlans.store.has('dl_queue:123')).toBe(false);
    expect(userPlans.store.get('dl_queue:456')).toBe('true');
  });

  it('POST /github/done rejects a bad secret', async () => {
    const { env, userPlans } = createTestEnv();
    userPlans.store.set('dl_queue:123', 'true');
    const { ctx } = createContext();
    const request = new Request('https://worker.example/github/done', {
      method: 'POST',
      body: JSON.stringify({ secret: 'wrong', chat_id: '123' }),
    });
    const response = await worker.fetch(request, env, ctx);
    expect(response.status).toBe(401);
    expect(await response.text()).toBe('Unauthorized');
    expect(userPlans.store.get('dl_queue:123')).toBe('true');
  });

  it('POST /telegram/webhook responds OK and processes the update via waitUntil', async () => {
    const { env, userPlans } = createTestEnv();
    const calls = installFetchMock();
    userPlans.store.set('tg_to_bale:5', '123');
    const { ctx, pending } = createContext();
    const request = new Request('https://worker.example/telegram/webhook', {
      method: 'POST',
      body: JSON.stringify({
        update_id: 1,
        message: { message_id: 2, chat: { id: 5 }, from: { first_name: 'Bob' }, text: 'hi' },
      }),
    });
    const response = await worker.fetch(request, env, ctx);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('OK');
    expect(pending).toHaveLength(1);
    await Promise.all(pending);
    expect(calls.some((c) => c.url.includes('tapi.bale.ai') && c.body?.chat_id === '123')).toBe(true);
  });

  it('returns 404 for unknown routes and wrong methods', async () => {
    const { env } = createTestEnv();
    const { ctx } = createContext();
    const notFound = await worker.fetch(new Request('https://worker.example/nope'), env, ctx);
    expect(notFound.status).toBe(404);
    expect(await notFound.text()).toBe('Not found');

    const wrongMethod = await worker.fetch(new Request('https://worker.example/github/done'), env, ctx);
    expect(wrongMethod.status).toBe(404);
  });
});

describe('worker scheduled handler', () => {
  it('runs polling, S3 cleanup and pending channel checks on the polling cron', async () => {
    const { env } = createTestEnv();
    const { ctx, waitUntil, pending } = createContext();
    await worker.scheduled({ cron: '*/3 * * * *' } as ScheduledController, env, ctx as any);
    expect(waitUntil).toHaveBeenCalledTimes(3);
    expect(pollUpdates).toHaveBeenCalledWith(env);
    expect(maybeTriggerS3Cleanup).toHaveBeenCalledWith(env);
    expect(processChannelMonitorRun).toHaveBeenCalledWith(env);
    await Promise.all(pending);
  });

  it('dispatches the GitHub channel monitor workflow on the 06:00 UTC cron', async () => {
    const { env } = createTestEnv();
    const { ctx, waitUntil, pending } = createContext();
    await worker.scheduled({ cron: '0 6 * * *' } as ScheduledController, env, ctx as any);
    expect(waitUntil).toHaveBeenCalledTimes(1);
    expect(triggerChannelMonitorWorkflow).toHaveBeenCalledWith(env);
    expect(pollUpdates).not.toHaveBeenCalled();
    expect(maybeTriggerS3Cleanup).not.toHaveBeenCalled();
    expect(processChannelMonitorRun).not.toHaveBeenCalled();
    await Promise.all(pending);
  });

  it('runs the Worker channel check on the 18:00 UTC cron', async () => {
    const { env } = createTestEnv();
    const { ctx, waitUntil, pending } = createContext();
    await worker.scheduled({ cron: '0 18 * * *' } as ScheduledController, env, ctx as any);
    expect(waitUntil).toHaveBeenCalledTimes(1);
    await Promise.all(pending);
    expect(startChannelMonitorRun).toHaveBeenCalledWith(env);
    expect(processChannelMonitorRun).toHaveBeenCalledWith(env);
    expect(pollUpdates).not.toHaveBeenCalled();
    expect(triggerChannelMonitorWorkflow).not.toHaveBeenCalled();
  });
});
