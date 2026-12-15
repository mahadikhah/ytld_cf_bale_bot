// worker/src/bot/handlers/messages/premium.ts
import type { MessageHandler } from '../../types';
import { callBaleApi } from '../../../lib/bale';
import { expiryKey, premiumKey } from '../../../lib/keys';
import {
  bypassPremiumDays,
  grantPremium,
  hasAccess,
  isPaymentBypassEnabled,
} from '../../../services/premium';

export const buyHandler: MessageHandler = {
  match: (text) => text === '/buy',
  handle: async ({ env, chatId }) => {
    if (await hasAccess(env, chatId)) {
      await callBaleApi(env, 'sendMessage', { chat_id: chatId, text: 'You already have access!' });
      return;
    }

    // Payment bypass: grant premium directly, no invoice involved.
    if (isPaymentBypassEnabled(env)) {
      const days = bypassPremiumDays(env);
      const expiry = await grantPremium(env, chatId, days);
      const expiryText = new Date(expiry * 1000).toISOString().slice(0, 10);
      await callBaleApi(env, 'sendMessage', {
        chat_id: chatId,
        text: `🎁 *Free premium activated!*\n\nPayment is currently bypassed by the admin, so you got *${days} days* of premium access for free.\n\nExpires: ${expiryText} (UTC)\nUse /status to check your access.`,
        parse_mode: 'Markdown',
      });
      return;
    }

    const invoiceData = {
      chat_id: chatId,
      title: 'YouTube Bot Premium',
      description: '30-day premium subscription',
      payload: `premium_${chatId}`,
      provider_token: env.BALE_PAYMENT_TOKEN,
      currency: 'IRR',
      prices: [{ label: 'Premium 30 days', amount: 1500000 }],
    };
    await callBaleApi(env, 'sendInvoice', invoiceData);
  },
};

export const statusHandler: MessageHandler = {
  match: (text) => text === '/status',
  handle: async ({ env, chatId }) => {
    const isPremium = await env.USER_PLANS.get(premiumKey(chatId)) === 'true';
    const expiry = await env.USER_PLANS.get(expiryKey(chatId));
    const expiresAt = expiry ? parseInt(expiry, 10) : NaN;
    const isExpired = Number.isFinite(expiresAt) && expiresAt * 1000 <= Date.now();

    let msg: string;
    if (isPremium && isExpired) msg = '❌ Your premium subscription has expired.';
    else if (isPremium) msg = '✅ You have premium access.';
    else msg = '❌ No premium subscription.';

    if (Number.isFinite(expiresAt)) {
      msg += `\nExpires: ${new Date(expiresAt * 1000).toISOString().slice(0, 10)} (UTC)`;
    }

    if (!isPremium && isPaymentBypassEnabled(env)) {
      msg += `\n\n🎁 Free premium is enabled right now – use /buy to activate it.`;
    }

    await callBaleApi(env, 'sendMessage', { chat_id: chatId, text: msg });
  },
};
