// worker/src/bot/handlers/callbacks/instagram.ts
import type { CallbackHandler } from '../../types';
import { answerCallbackSafe, callBaleApi } from '../../../lib/bale';
import { triggerWorkflow } from '../../../lib/github-actions';
import { igChoiceKey } from '../../../lib/keys';
import { isDownloadQueued, setDownloadQueued } from '../../../services/download-queue';

export const igDlmethodHandler: CallbackHandler = {
  match: (data) => data.startsWith('ig_dlmethod|'),
  handle: async ({ env, chatId, callbackId, data }) => {
    const method = data.split('|')[1];
    const igUrl = await env.BOT_STATE.get(igChoiceKey(chatId));
    if (!igUrl) {
      await answerCallbackSafe(env, callbackId, 'Session expired.', true);
      return;
    }
    await env.BOT_STATE.delete(igChoiceKey(chatId));
    if (await isDownloadQueued(env, chatId)) {
      await answerCallbackSafe(env, callbackId, '⚠️ Download in progress.', true);
      return;
    }
    await setDownloadQueued(env, chatId);
    await answerCallbackSafe(env, callbackId, 'Download started...');
    await callBaleApi(env, 'sendMessage', { chat_id: chatId, text: '⏳ Download queued.' });
    await triggerWorkflow(env, {
      action: 'instagram',
      chat_id: chatId.toString(),
      video_url: igUrl,
      delivery: method
    });
  },
};
