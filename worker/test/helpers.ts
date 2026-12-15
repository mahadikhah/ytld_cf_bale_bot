// worker/test/helpers.ts
import { vi } from 'vitest';
import type { Env } from '../src/env';

export interface PutCall {
  key: string;
  value: string;
  options: any;
}

export interface MemoryKV {
  store: Map<string, string>;
  puts: PutCall[];
  deletes: string[];
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: any): Promise<void>;
  delete(key: string): Promise<void>;
}

export function createMemoryKV(initial: Record<string, string> = {}): MemoryKV {
  const store = new Map<string, string>(Object.entries(initial));
  const puts: PutCall[] = [];
  const deletes: string[] = [];
  return {
    store,
    puts,
    deletes,
    async get(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    async put(key: string, value: string, options?: any) {
      puts.push({ key, value, options });
      store.set(key, value);
    },
    async delete(key: string) {
      deletes.push(key);
      store.delete(key);
    },
  };
}

export function createTestEnv(overrides: Partial<Env> = {}) {
  const botState = createMemoryKV();
  const userPlans = createMemoryKV();
  const env = {
    BOT_STATE: botState as unknown as KVNamespace,
    USER_PLANS: userPlans as unknown as KVNamespace,
    BALE_BOT_TOKEN: 'bale-token',
    GITHUB_TOKEN: 'gh-token',
    GITHUB_REPO: 'owner/repo',
    BALE_PAYMENT_TOKEN: 'pay-token',
    ADMIN_CHAT_ID: '999',
    WORKER_SECRET: 'worker-secret',
    TELEGRAM_BOT_TOKEN: 'tg-token',
    ENABLE_S3: 'false',
    TG_CHANNEL_ID: '',
    ...overrides,
  } as Env;
  return { env, botState, userPlans };
}

export interface FetchCall {
  url: string;
  method: string;
  body: any;
}

function jsonResponse(data: any): Response {
  return new Response(JSON.stringify(data), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

/**
 * Stubs global fetch and records every request. Default responses mimic a
 * successful Bale API / GitHub Actions dispatch; tests can override a URL
 * pattern by returning a Response from `override`.
 */
export function installFetchMock(
  override?: (url: string, init?: RequestInit) => Response | undefined
): FetchCall[] {
  const calls: FetchCall[] = [];
  const fn = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const method = init?.method ?? 'GET';
    let body: any = init?.body;
    if (typeof body === 'string') {
      try { body = JSON.parse(body); } catch { /* leave raw */ }
    }
    calls.push({ url, method, body });

    const overridden = override?.(url, init);
    if (overridden) return overridden;

    if (url.includes('tapi.bale.ai')) return jsonResponse({ ok: true, result: { message_id: 1 } });
    if (url.includes('api.github.com')) return jsonResponse({ ok: true });
    if (url.includes('api.telegram.org')) return jsonResponse({ ok: true, result: {} });
    return jsonResponse({});
  };
  vi.stubGlobal('fetch', fn);
  return calls;
}

export function messageUpdate(text: string, chatId = 123) {
  return { update_id: 1, message: { message_id: 55, chat: { id: chatId }, text } };
}

export function callbackUpdate(data: string, chatId = 123, messageId = 77) {
  return {
    update_id: 1,
    callback_query: {
      id: 'cb-1',
      data,
      message: { message_id: messageId, chat: { id: chatId } },
    },
  };
}

export function baleCalls(calls: FetchCall[]) {
  return calls.filter((c) => c.url.includes('tapi.bale.ai'));
}

export function baleMethod(call: FetchCall): string {
  return call.url.split('/').pop()!.split('?')[0];
}

export function workflowCalls(calls: FetchCall[]) {
  return calls.filter((c) => c.url.includes('api.github.com'));
}

export function dispatchCalls(calls: FetchCall[]) {
  return workflowCalls(calls).filter((c) => c.url.includes('/actions/workflows/'));
}

export function lastDispatch(calls: FetchCall[]): { workflow: string; body: any } {
  const dispatches = dispatchCalls(calls);
  const call = dispatches[dispatches.length - 1];
  const match = call.url.match(/workflows\/([^/]+)\/dispatches$/);
  return { workflow: match ? match[1] : '', body: call.body };
}
