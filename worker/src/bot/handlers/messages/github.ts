// worker/src/bot/handlers/messages/github.ts
import type { MessageHandler } from '../../types';
import { callBaleApi } from '../../../lib/bale';
import {
  buildRepoMessage,
  buildSearchMessage,
  getRepoDetails,
  searchRepos,
} from '../../../features/github';

export const ghSearchHandler: MessageHandler = {
  match: (text) => text.startsWith('/gh search '),
  handle: async ({ env, chatId, text }) => {
    const query = text.slice(11).trim();
    if (!query) return;
    const result = await searchRepos(query);
    const { text: msgText, keyboard } = buildSearchMessage(result, query, 1);
    await callBaleApi(env, 'sendMessage', {
      chat_id: chatId,
      text: msgText,
      parse_mode: 'Markdown',
      reply_markup: { inline_keyboard: keyboard },
    });
  },
};

export const ghRepoHandler: MessageHandler = {
  match: (text) => text.startsWith('/gh repo '),
  handle: async ({ env, chatId, text }) => {
    const repoFull = text.slice(9).trim();
    const [owner, repo] = repoFull.split('/');
    if (!owner || !repo) { await callBaleApi(env, 'sendMessage', { chat_id: chatId, text: '❌ Use `/gh repo owner/repo`' }); return; }
    const details = await getRepoDetails(owner, repo);
    if (!details) { await callBaleApi(env, 'sendMessage', { chat_id: chatId, text: '❌ Repository not found.' }); return; }
    const { text: msgText, keyboard } = buildRepoMessage(details);
    await callBaleApi(env, 'sendMessage', {
      chat_id: chatId,
      text: msgText,
      parse_mode: 'Markdown',
      reply_markup: { inline_keyboard: keyboard },
    });
  },
};
