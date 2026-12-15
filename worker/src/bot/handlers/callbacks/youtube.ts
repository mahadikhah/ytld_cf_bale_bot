// worker/src/bot/handlers/callbacks/youtube.ts
import type { CallbackHandler } from '../../types';
import { answerCallbackSafe, callBaleApi } from '../../../lib/bale';
import { ytFilterKey, ytQueryKey } from '../../../lib/keys';
import { buildYtMessage, searchYouTube } from '../../../features/youtube/search';

export const ytdlHandler: CallbackHandler = {
  match: (data) => data.startsWith('ytdl|'),
  handle: async ({ env, chatId, callbackId, data }) => {
    const videoId = data.split('|')[1];
    await callBaleApi(env, 'sendMessage', {
      chat_id: chatId,
      text: `https://youtu.be/${videoId}`,
    });
    await answerCallbackSafe(env, callbackId, '✅ Link sent for download.');
  },
};

export const thumbHandler: CallbackHandler = {
  match: (data) => data.startsWith('thumb|'),
  handle: async ({ env, chatId, callbackId, data }) => {
    const videoId = data.split('|')[1];
    const thumbUrl = `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`;
    await callBaleApi(env, 'sendPhoto', {
      chat_id: chatId,
      photo: thumbUrl,
      caption: `Thumbnail for ${videoId}`,
    });
    await answerCallbackSafe(env, callbackId, '🖼️ Thumbnail sent.');
  },
};

export const ytNextHandler: CallbackHandler = {
  match: (data) => data.startsWith('yt_next|'),
  handle: async ({ env, chatId, callbackId, data, message }) => {
    const nextToken = data.substring(8);
    const originalQuery = await env.BOT_STATE.get(ytQueryKey(chatId));
    const originalFilter = (await env.BOT_STATE.get(ytFilterKey(chatId))) as 'relevance' | 'date' | null;

    if (!originalQuery) {
      await answerCallbackSafe(env, callbackId, 'Search session expired.', true);
      return;
    }

    const page = await searchYouTube(
      originalQuery,
      originalFilter || 'relevance',
      nextToken
    );
    const { text: messageText, keyboard } = buildYtMessage(page);

    await callBaleApi(env, 'editMessageText', {
      chat_id: chatId,
      message_id: message.message_id,
      text: messageText,
      parse_mode: 'Markdown',
      reply_markup: { inline_keyboard: keyboard },
    });
    await answerCallbackSafe(env, callbackId);
  },
};
