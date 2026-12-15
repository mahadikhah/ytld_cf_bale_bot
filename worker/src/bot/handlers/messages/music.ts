// worker/src/bot/handlers/messages/music.ts
import type { MessageHandler } from '../../types';
import { callBaleApi } from '../../../lib/bale';
import { triggerWorkflow } from '../../../lib/github-actions';
import { isDownloadQueued, setDownloadQueued } from '../../../services/download-queue';

export const musicSearchHandler: MessageHandler = {
  match: (text) => text.startsWith('/music '),
  handle: async ({ env, chatId, text }) => {
    const query = text.slice(7).trim();
    if (!query) return;
    if (await isDownloadQueued(env, chatId)) {
      await callBaleApi(env, 'sendMessage', { chat_id: chatId, text: '⚠️ Download already in progress.' });
      return;
    }
    await callBaleApi(env, 'sendMessage', { chat_id: chatId, text: `🔎 Searching music: \`${query}\`…` });
    await triggerWorkflow(env, {
      action: 'music_search',
      chat_id: chatId.toString(),
      query: query,
    });
  },
};

export const batchMusicHandler: MessageHandler = {
  match: (text) => text.startsWith('/batchmusic '),
  handle: async ({ env, chatId, text }) => {
    const raw = text.slice(12).trim();
    if (!raw) return;
    const lines = raw.split('\n').map(l => l.trim()).filter(l => l.length > 0);
    if (lines.length === 0) {
      await callBaleApi(env, 'sendMessage', { chat_id: chatId, text: '❌ Please send a list of songs, one per line. Example:\n/batchmusic\nArtist - Title\nAnother Song' });
      return;
    }
    if (lines.length > 10) {
      await callBaleApi(env, 'sendMessage', { chat_id: chatId, text: '⚠️ Maximum 10 songs at a time to keep download fast.' });
      return;
    }
    if (await isDownloadQueued(env, chatId)) {
      await callBaleApi(env, 'sendMessage', { chat_id: chatId, text: '⚠️ Download already in progress.' });
      return;
    }
    await setDownloadQueued(env, chatId);
    await callBaleApi(env, 'sendMessage', { chat_id: chatId, text: `📦 Queued ${lines.length} song(s) for download…` });
    await triggerWorkflow(env, {
      action: 'batch_music',
      chat_id: chatId.toString(),
      query: lines.join('\n'),
      delivery: 'bale',   // will use Bale with S3 fallback
    });
  },
};
