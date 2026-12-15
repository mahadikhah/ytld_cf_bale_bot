// worker/src/bot/handlers/messages/paper.ts
import type { MessageHandler } from '../../types';
import { callBaleApi } from '../../../lib/bale';
import { buildPaperMessage, searchPapers } from '../../../features/paper';

export const paperHandler: MessageHandler = {
  match: (text) => text.startsWith('/paper '),
  handle: async ({ env, chatId, text }) => {
    const query = text.slice(7).trim();
    if (!query) return;
    const papers = await searchPapers(query);
    const { text: msgText, keyboard } = buildPaperMessage(papers);
    await callBaleApi(env, 'sendMessage', {
      chat_id: chatId,
      text: msgText,
      parse_mode: 'Markdown',
      reply_markup: keyboard.length ? { inline_keyboard: keyboard } : undefined,
    });
  },
};
