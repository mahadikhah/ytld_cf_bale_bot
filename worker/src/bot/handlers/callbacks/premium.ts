// worker/src/bot/handlers/callbacks/premium.ts
import type { CallbackHandler } from '../../types';
import { answerCallbackSafe } from '../../../lib/bale';
import { hasAccess } from '../../../services/premium';

export const checkPremiumHandler: CallbackHandler = {
  match: (data) => data === 'check_premium',
  handle: async ({ env, chatId, callbackId }) => {
    const access = await hasAccess(env, chatId);
    const msg = access ? '✅ You have premium/admin access.' : '❌ No premium subscription found.';
    await answerCallbackSafe(env, callbackId, msg, true);
  },
};
