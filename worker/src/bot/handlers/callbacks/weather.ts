// worker/src/bot/handlers/callbacks/weather.ts
import type { CallbackHandler } from '../../types';
import { answerCallbackSafe, callBaleApi } from '../../../lib/bale';
import { getWeatherReport } from '../../../features/weather';

export const weatherPaginationHandler: CallbackHandler = {
  match: (data) => data.startsWith('weather|'),
  handle: async ({ env, chatId, callbackId, data, message }) => {
    const [, cityEnc, offsetStr] = data.split('|');
    const city = decodeURIComponent(cityEnc);
    const offset = parseInt(offsetStr, 10);
    const result = await getWeatherReport(city, offset);
    if (!result) {
      await answerCallbackSafe(env, callbackId, 'Weather data expired.', true);
      return;
    }
    await callBaleApi(env, 'editMessageText', {
      chat_id: chatId,
      message_id: message.message_id,
      text: result.text,
      parse_mode: 'Markdown',
      reply_markup: result.keyboard.length ? { inline_keyboard: result.keyboard } : undefined,
    });
    await answerCallbackSafe(env, callbackId);
  },
};
