// worker/src/bot/handlers/callbacks/music.ts
import type { CallbackHandler } from '../../types';
import { answerCallbackSafe, callBaleApi } from '../../../lib/bale';
import { triggerWorkflow } from '../../../lib/github-actions';
import { CHOICE_TTL_SECONDS, dlChoiceKey } from '../../../lib/keys';
import { isDownloadQueued, setDownloadQueued } from '../../../services/download-queue';

export const musicSelectionHandler: CallbackHandler = {
  match: (data) => data.startsWith('music|'),
  handle: async ({ env, chatId, callbackId, data }) => {
    const encodedUrl = data.substring(6);
    const songUrl = decodeURIComponent(encodedUrl);
    // Store choice
    await env.BOT_STATE.put(dlChoiceKey(chatId), JSON.stringify({
      url: songUrl,
      type: 'music',
    }), { expirationTtl: CHOICE_TTL_SECONDS });

    const s3Enabled = env.ENABLE_S3 === 'true';
    if (s3Enabled) {
      await callBaleApi(env, 'sendMessage', {
        chat_id: chatId,
        text: '📤 *Choose delivery method:*',
        parse_mode: 'Markdown',
        reply_markup: {
          inline_keyboard: [
            [
              { text: '📥 Send to Bale', callback_data: 'dlmethod|bale' },
              { text: '☁️ Send to S3', callback_data: 'dlmethod|s3' }
            ]
          ]
        }
      });
      await answerCallbackSafe(env, callbackId, 'Select delivery method');
    } else {
      // S3 disabled – start download immediately
      const choice = await env.BOT_STATE.get(dlChoiceKey(chatId));
      if (!choice) { await answerCallbackSafe(env, callbackId, 'Session expired.', true); return; }
      const { url } = JSON.parse(choice);
      await env.BOT_STATE.delete(dlChoiceKey(chatId));
      if (await isDownloadQueued(env, chatId)) {
        await answerCallbackSafe(env, callbackId, '⚠️ Download in progress.', true);
        return;
      }
      await setDownloadQueued(env, chatId);
      await answerCallbackSafe(env, callbackId, 'Download started...');
      await callBaleApi(env, 'sendMessage', { chat_id: chatId, text: '⏳ Download queued.' });
      await triggerWorkflow(env, {
        action: 'music_download',
        chat_id: chatId.toString(),
        video_url: url,
        delivery: 'bale'
      });
    }
  },
};
