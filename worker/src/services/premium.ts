// worker/src/services/premium.ts
import type { Env } from '../env';
import { expiryKey, premiumKey } from '../lib/keys';

export function isAdminChat(env: Env, chatId: string | number): boolean {
  return !!env.ADMIN_CHAT_ID && chatId.toString() === env.ADMIN_CHAT_ID;
}

export async function hasAccess(env: Env, chatId: string | number): Promise<boolean> {
  if (isAdminChat(env, chatId)) return true;
  const isPremium = await env.USER_PLANS.get(premiumKey(chatId));
  if (isPremium !== 'true') return false;
  // Legacy entries may not have an expiry key – only enforce expiry when one exists.
  const expiry = await env.USER_PLANS.get(expiryKey(chatId));
  if (expiry) {
    const expiresAt = parseInt(expiry, 10);
    if (Number.isFinite(expiresAt) && expiresAt * 1000 <= Date.now()) return false;
  }
  return true;
}

const DEFAULT_FREE_PREMIUM_DAYS = 30;

export function isPaymentBypassEnabled(env: Env): boolean {
  const raw = (env.BYPASS_PAYMENT ?? '').trim().toLowerCase();
  return raw === 'true' || raw === '1' || raw === 'yes' || raw === 'on';
}

export function bypassPremiumDays(env: Env): number {
  const days = parseInt((env.BYPASS_PAYMENT_DAYS ?? '').trim(), 10);
  return Number.isFinite(days) && days > 0 ? days : DEFAULT_FREE_PREMIUM_DAYS;
}

export async function grantPremium(env: Env, chatId: string | number, days: number): Promise<number> {
  const expiry = Math.floor(Date.now() / 1000) + days * 86400;
  await env.USER_PLANS.put(premiumKey(chatId), 'true');
  await env.USER_PLANS.put(expiryKey(chatId), expiry.toString());
  return expiry;
}
