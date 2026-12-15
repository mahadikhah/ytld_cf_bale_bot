import { describe, it, expect, afterEach, vi } from 'vitest';
import { processUpdate } from '../src/bot/router';
import { hasAccess } from '../src/services/premium';
import {
  baleCalls,
  baleMethod,
  createTestEnv,
  installFetchMock,
  messageUpdate,
} from './helpers';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('hasAccess', () => {
  it('grants access to the admin chat id', async () => {
    const { env } = createTestEnv();
    expect(await hasAccess(env, '999')).toBe(true);
    expect(await hasAccess(env, '123')).toBe(false);
  });

  it('keeps legacy premium entries without an expiry key valid', async () => {
    const { env, userPlans } = createTestEnv();
    userPlans.store.set('premium:123', 'true');
    expect(await hasAccess(env, 123)).toBe(true);
  });

  it('enforces expiry when an expiry key exists', async () => {
    const { env, userPlans } = createTestEnv();
    userPlans.store.set('premium:123', 'true');
    userPlans.store.set('expiry:123', String(Math.floor(Date.now() / 1000) + 60));
    expect(await hasAccess(env, 123)).toBe(true);
    userPlans.store.set('expiry:123', String(Math.floor(Date.now() / 1000) - 60));
    expect(await hasAccess(env, 123)).toBe(false);
  });
});

describe('/buy', () => {
  it('sends an invoice when bypass is disabled', async () => {
    const calls = installFetchMock();
    const { env, userPlans } = createTestEnv();
    await processUpdate(env, messageUpdate('/buy'));

    const bale = baleCalls(calls);
    expect(bale).toHaveLength(1);
    expect(baleMethod(bale[0])).toBe('sendInvoice');
    expect(bale[0].body).toEqual({
      chat_id: 123,
      title: 'YouTube Bot Premium',
      description: '30-day premium subscription',
      payload: 'premium_123',
      provider_token: 'pay-token',
      currency: 'IRR',
      prices: [{ label: 'Premium 30 days', amount: 1500000 }],
    });
    expect(userPlans.store.has('premium:123')).toBe(false);
  });

  it('grants premium directly when BYPASS_PAYMENT is enabled', async () => {
    const calls = installFetchMock();
    const { env, userPlans } = createTestEnv({ BYPASS_PAYMENT: 'true' });
    const before = Math.floor(Date.now() / 1000);
    await processUpdate(env, messageUpdate('/buy'));
    const after = Math.floor(Date.now() / 1000);

    const bale = baleCalls(calls);
    expect(bale.some((c) => baleMethod(c) === 'sendInvoice')).toBe(false);
    expect(baleMethod(bale[0])).toBe('sendMessage');
    expect(bale[0].body.parse_mode).toBe('Markdown');
    expect(bale[0].body.text).toContain('🎁 *Free premium activated!*');
    expect(bale[0].body.text).toContain('*30 days* of premium access for free.');
    expect(bale[0].body.text).toContain('Use /status to check your access.');

    expect(userPlans.store.get('premium:123')).toBe('true');
    const expiry = parseInt(userPlans.store.get('expiry:123')!, 10);
    expect(expiry).toBeGreaterThanOrEqual(before + 30 * 86400);
    expect(expiry).toBeLessThanOrEqual(after + 30 * 86400);
  });

  it('honors BYPASS_PAYMENT_DAYS and accepts truthy spellings', async () => {
    installFetchMock();
    const { env, userPlans } = createTestEnv({ BYPASS_PAYMENT: ' YES ', BYPASS_PAYMENT_DAYS: '7' });
    await processUpdate(env, messageUpdate('/buy'));
    expect(userPlans.store.get('premium:123')).toBe('true');
    const expiry = parseInt(userPlans.store.get('expiry:123')!, 10);
    expect(expiry - Math.floor(Date.now() / 1000)).toBeGreaterThan(7 * 86400 - 10);
    expect(expiry - Math.floor(Date.now() / 1000)).toBeLessThanOrEqual(7 * 86400);
  });

  it('falls back to 30 days for invalid BYPASS_PAYMENT_DAYS', async () => {
    installFetchMock();
    const { env, userPlans } = createTestEnv({ BYPASS_PAYMENT: '1', BYPASS_PAYMENT_DAYS: 'nope' });
    await processUpdate(env, messageUpdate('/buy'));
    const expiry = parseInt(userPlans.store.get('expiry:123')!, 10);
    expect(expiry - Math.floor(Date.now() / 1000)).toBeGreaterThan(29 * 86400);
  });

  it('reports existing access without granting again', async () => {
    const calls = installFetchMock();
    const { env, userPlans } = createTestEnv({ BYPASS_PAYMENT: 'true' });
    userPlans.store.set('premium:123', 'true');
    await processUpdate(env, messageUpdate('/buy'));
    expect(baleCalls(calls)[0].body).toEqual({ chat_id: 123, text: 'You already have access!' });
    expect(userPlans.puts).toHaveLength(0);
  });
});

describe('/status', () => {
  it('reports active premium', async () => {
    const calls = installFetchMock();
    const { env, userPlans } = createTestEnv();
    userPlans.store.set('premium:123', 'true');
    await processUpdate(env, messageUpdate('/status'));
    expect(baleCalls(calls)[0].body.text).toBe('✅ You have premium access.');
  });

  it('reports expired premium with the expiry date', async () => {
    const calls = installFetchMock();
    const { env, userPlans } = createTestEnv();
    userPlans.store.set('premium:123', 'true');
    userPlans.store.set('expiry:123', '1000000000');
    await processUpdate(env, messageUpdate('/status'));
    expect(baleCalls(calls)[0].body.text).toBe(
      '❌ Your premium subscription has expired.\nExpires: 2001-09-09 (UTC)'
    );
  });

  it('mentions free premium when bypass is enabled and user has none', async () => {
    const calls = installFetchMock();
    const { env } = createTestEnv({ BYPASS_PAYMENT: 'true' });
    await processUpdate(env, messageUpdate('/status'));
    expect(baleCalls(calls)[0].body.text).toBe(
      '❌ No premium subscription.\n\n🎁 Free premium is enabled right now – use /buy to activate it.'
    );
  });

  it('does not mention free premium when bypass is off', async () => {
    const calls = installFetchMock();
    const { env } = createTestEnv();
    await processUpdate(env, messageUpdate('/status'));
    expect(baleCalls(calls)[0].body.text).toBe('❌ No premium subscription.');
  });
});
