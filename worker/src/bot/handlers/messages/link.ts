// worker/src/bot/handlers/messages/link.ts
import type { MessageHandler } from '../../types';
import { callBaleApi } from '../../../lib/bale';
import { LINK_CODE_TTL_SECONDS, linkCodeKey } from '../../../lib/keys';

export const linkHandler: MessageHandler = {
  match: (text) => text.startsWith('/link '),
  handle: async ({ env, chatId, text }) => {
    const platform = text.slice(6).trim().toLowerCase();
    if (platform !== 'telegram') {
      await callBaleApi(env, 'sendMessage', { chat_id: chatId, text: '❌ Currently only `telegram` linking is supported. Use `/link telegram`.' });
      return;
    }
    const code = 'tg_' + Math.random().toString(36).substring(2, 10);
    await env.USER_PLANS.put(linkCodeKey(code), chatId.toString(), { expirationTtl: LINK_CODE_TTL_SECONDS });
    await callBaleApi(env, 'sendMessage', {
      chat_id: chatId,
      text: `🔗 *Your Telegram link code:* \`${code}\`\n\nGo to your Telegram bot and send:\n/start ${code}\n\nThis code expires in 5 minutes.`,
      parse_mode: 'Markdown',
    });
  },
};
