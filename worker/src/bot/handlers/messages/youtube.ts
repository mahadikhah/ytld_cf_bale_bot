// worker/src/bot/handlers/messages/youtube.ts
import type { MessageHandler } from '../../types';
import { callBaleApi } from '../../../lib/bale';
import { triggerWorkflow } from '../../../lib/github-actions';
import { YT_QUERY_TTL_SECONDS, ytFilterKey, ytQueryKey } from '../../../lib/keys';
import { buildYtMessage, searchYouTube } from '../../../features/youtube/search';
import { extractYouTubeId } from '../../../features/youtube/url';
import { hasAccess } from '../../../services/premium';

export const youtubeSearchHandler: MessageHandler = {
  match: (text) => text.startsWith('/ysearch ') || text.startsWith('/ysearch_latest '),
  handle: async ({ env, chatId, text }) => {
    const args = text.split(' ');
    let filter: 'relevance' | 'date' = 'relevance';
    let queryStartIndex = 1;

    if (args[0] === '/ysearch_latest') {
      filter = 'date';
      queryStartIndex = 1;
    } else if (args[1] === 'latest') {
      filter = 'date';
      queryStartIndex = 2;
    }

    const query = args.slice(queryStartIndex).join(' ').trim();
    if (!query) return;

    const page = await searchYouTube(query, filter);
    const { text: messageText, keyboard } = buildYtMessage(page);

    await env.BOT_STATE.put(ytQueryKey(chatId), query, { expirationTtl: YT_QUERY_TTL_SECONDS });
    await env.BOT_STATE.put(ytFilterKey(chatId), filter, { expirationTtl: YT_QUERY_TTL_SECONDS });

    await callBaleApi(env, 'sendMessage', {
      chat_id: chatId,
      text: messageText,
      parse_mode: 'Markdown',
      reply_markup: { inline_keyboard: keyboard },
    });
  },
};

export const youtubeLinkHandler: MessageHandler = {
  match: (text) => extractYouTubeId(text) !== null,
  handle: async ({ env, chatId, text }) => {
    const videoId = extractYouTubeId(text);
    if (!videoId) return;
    if (!(await hasAccess(env, chatId))) {
      await callBaleApi(env, 'sendMessage', { chat_id: chatId, text: '🔒 Only premium members can fetch videos. Use /buy to upgrade.' });
      return;
    }
    await callBaleApi(env, 'sendMessage', { chat_id: chatId, text: '🔍 Fetching available qualities...' });
    await triggerWorkflow(env, {
      action: 'formats',
      chat_id: chatId.toString(),
      video_url: `https://youtu.be/${videoId}`
    });
  },
};
