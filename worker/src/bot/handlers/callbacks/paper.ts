// worker/src/bot/handlers/callbacks/paper.ts
import type { CallbackHandler } from '../../types';
import { answerCallbackSafe, callBaleApi, sendBaleDocument } from '../../../lib/bale';
import { triggerWorkflow } from '../../../lib/github-actions';
import { buildPaperMessage, searchPapers } from '../../../features/paper';
import { isDownloadQueued, setDownloadQueued } from '../../../services/download-queue';

export const paperDownloadHandler: CallbackHandler = {
  match: (data) => data.startsWith('paper|'),
  handle: async ({ env, chatId, callbackId, data }) => {
    const parts = data.split('|');
    if (parts.length < 3) return;
    const pdfUrl = decodeURIComponent(parts[1]);
    const title = decodeURIComponent(parts[2]);

    let directSuccess = false;
    try {
      const { ok, status, data: responseData } = await sendBaleDocument(env, {
        chat_id: chatId,
        document: pdfUrl,
        caption: title,
      });
      directSuccess = ok;
      if (directSuccess) {
        await answerCallbackSafe(env, callbackId, '✅ Paper sent.');
        return;
      }
      console.log('Direct send failed:', status, responseData);
    } catch (e) {
      console.log('Direct send error:', e);
    }

    if (!directSuccess) {
      if (await isDownloadQueued(env, chatId)) {
        await answerCallbackSafe(env, callbackId, '⚠️ You already have a download in progress.', true);
        return;
      }
      await setDownloadQueued(env, chatId);
      await answerCallbackSafe(env, callbackId, '⏳ Downloading via workflow…');
      await callBaleApi(env, 'sendMessage', {
        chat_id: chatId,
        text: `📥 Large paper – processing. You'll receive the file shortly.`,
      });
      await triggerWorkflow(
        env,
        {
          chat_id: chatId.toString(),
          paper_url: pdfUrl,
          title,
        },
        'paper_download.yml'
      );
    }
  },
};

export const paperPaginationHandler: CallbackHandler = {
  match: (data) => data.startsWith('paper_next|') || data.startsWith('paper_prev|'),
  handle: async ({ env, chatId, callbackId, data, message }) => {
    const parts = data.split('|');
    if (parts.length < 3) return;
    const query = decodeURIComponent(parts[1]);
    const start = parseInt(parts[2], 10);

    const response = await searchPapers(query, start);
    const { text: msgText, keyboard } = buildPaperMessage(response, query);

    await callBaleApi(env, 'editMessageText', {
      chat_id: chatId,
      message_id: message.message_id,
      text: msgText,
      parse_mode: 'Markdown',
      reply_markup: { inline_keyboard: keyboard },
    });
    await answerCallbackSafe(env, callbackId);
  },
};
