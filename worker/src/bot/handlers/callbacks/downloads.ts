// worker/src/bot/handlers/callbacks/downloads.ts
import type { CallbackHandler } from '../../types';
import { answerCallbackSafe, callBaleApi } from '../../../lib/bale';
import { triggerWorkflow } from '../../../lib/github-actions';
import { CHOICE_TTL_SECONDS, dlChoiceKey } from '../../../lib/keys';
import { isDownloadQueued, setDownloadQueued } from '../../../services/download-queue';
import { hasAccess } from '../../../services/premium';

export const formatHandler: CallbackHandler = {
  match: (data) => data.startsWith('format|'),
  handle: async ({ env, chatId, callbackId, data }) => {
    if (!(await hasAccess(env, chatId))) {
      await answerCallbackSafe(env, callbackId, '🔒 Only premium members can download.', true);
      return;
    }

    if (await isDownloadQueued(env, chatId)) {
      await answerCallbackSafe(env, callbackId, '⚠️ You already have a download in progress. Please wait!', true);
      return;
    }

    const parts = data.split('|');
    if (parts.length < 3) return;
    const [, encodedUrl, encodedFormat] = parts;

    // Store chosen format in KV temporarily
    await env.BOT_STATE.put(dlChoiceKey(chatId), JSON.stringify({
      url: decodeURIComponent(encodedUrl),
      format: decodeURIComponent(encodedFormat)
    }), { expirationTtl: CHOICE_TTL_SECONDS });

    const s3Enabled = env.ENABLE_S3 === 'true';
    if (s3Enabled) {
      // Show both options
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
      // S3 disabled – skip choice and go straight to Bale download
      const choice = await env.BOT_STATE.get(dlChoiceKey(chatId));
      if (!choice) {
        await answerCallbackSafe(env, callbackId, 'Session expired.', true);
        return;
      }
      const { url, format } = JSON.parse(choice);
      await env.BOT_STATE.delete(dlChoiceKey(chatId));
      await setDownloadQueued(env, chatId);
      await answerCallbackSafe(env, callbackId, 'Download started...');
      await callBaleApi(env, 'sendMessage', {
        chat_id: chatId,
        text: '⏳ Download queued. You will receive the file shortly.'
      });
      await triggerWorkflow(env, {
        action: 'download',
        chat_id: chatId.toString(),
        video_url: url,
        format_id: format,
        delivery: 'bale'
      });
    }
  },
};

export const dlmethodHandler: CallbackHandler = {
  match: (data) => data.startsWith('dlmethod|'),
  handle: async ({ env, chatId, callbackId, data }) => {
    const method = data.split('|')[1];
    const choiceKey = dlChoiceKey(chatId);
    const choiceData = await env.BOT_STATE.get(choiceKey);
    if (!choiceData) {
      await answerCallbackSafe(env, callbackId, 'Session expired.', true);
      return;
    }
    const { url, format, type = 'video' } = JSON.parse(choiceData);
    await env.BOT_STATE.delete(choiceKey);

    if (await isDownloadQueued(env, chatId)) {
      await answerCallbackSafe(env, callbackId, '⚠️ Download in progress.', true);
      return;
    }

    await setDownloadQueued(env, chatId);
    await answerCallbackSafe(env, callbackId, 'Download started...');
    await callBaleApi(env, 'sendMessage', { chat_id: chatId, text: '⏳ Download queued.' });

    if (type === 'music') {
      await triggerWorkflow(env, {
        action: 'music_download',
        chat_id: chatId.toString(),
        video_url: url,
        delivery: method,
      });
    } else {
      await triggerWorkflow(env, {
        action: 'download',
        chat_id: chatId.toString(),
        video_url: url,
        format_id: format,
        delivery: method,
      });
    }
  },
};
