// worker/src/bot/handlers/messages/instagram.ts
import type { MessageHandler } from '../../types';
import { callBaleApi } from '../../../lib/bale';
import { triggerWorkflow } from '../../../lib/github-actions';
import { CHOICE_TTL_SECONDS, igChoiceKey } from '../../../lib/keys';
import { extractInstagramUrl } from '../../../features/instagram';
import { isDownloadQueued, setDownloadQueued } from '../../../services/download-queue';
import { hasAccess } from '../../../services/premium';

export const igCommandHandler: MessageHandler = {
  match: (text) => text.startsWith('/ig '),
  handle: async ({ env, chatId, text }) => {
    const url = text.slice(4).trim();
    if (!url) return;
    if (await isDownloadQueued(env, chatId)) {
      await callBaleApi(env, 'sendMessage', { chat_id: chatId, text: '⚠️ Download already in progress.' });
      return;
    }
    await setDownloadQueued(env, chatId);
    await callBaleApi(env, 'sendMessage', { chat_id: chatId, text: '⏳ Download queued.' });
    await triggerWorkflow(env, {
      action: 'instagram',
      chat_id: chatId.toString(),
      video_url: url,
      delivery: 'bale'
    });
  },
};

export const instagramLinkHandler: MessageHandler = {
  match: (text) => extractInstagramUrl(text) !== null,
  handle: async ({ env, chatId, text }) => {
    const igUrl = extractInstagramUrl(text);
    if (!igUrl) return;
    if (!(await hasAccess(env, chatId))) {
      await callBaleApi(env, 'sendMessage', { chat_id: chatId, text: '🔒 Only premium members can download from Instagram.' });
      return;
    }
    if (await isDownloadQueued(env, chatId)) {
      await callBaleApi(env, 'sendMessage', { chat_id: chatId, text: '⚠️ Download already in progress.' });
      return;
    }
    // Store the URL and ask delivery method
    await env.BOT_STATE.put(igChoiceKey(chatId), igUrl, { expirationTtl: CHOICE_TTL_SECONDS });
    const s3Enabled = env.ENABLE_S3 === 'true';
    if (s3Enabled) {
      await callBaleApi(env, 'sendMessage', {
        chat_id: chatId,
        text: '📤 *Choose delivery method:*',
        parse_mode: 'Markdown',
        reply_markup: {
          inline_keyboard: [
            [{ text: '📥 Send to Bale', callback_data: `ig_dlmethod|bale` },
             { text: '☁️ Send to S3', callback_data: `ig_dlmethod|s3` }]
          ]
        }
      });
    } else {
      const storedUrl = await env.BOT_STATE.get(igChoiceKey(chatId));
      if (!storedUrl) return;
      await env.BOT_STATE.delete(igChoiceKey(chatId));
      await setDownloadQueued(env, chatId);
      await callBaleApi(env, 'sendMessage', { chat_id: chatId, text: '⏳ Download queued.' });
      await triggerWorkflow(env, {
        action: 'instagram',
        chat_id: chatId.toString(),
        video_url: storedUrl,
        delivery: 'bale'
      });
    }
  },
};
