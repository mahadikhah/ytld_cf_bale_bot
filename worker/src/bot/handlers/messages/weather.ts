// worker/src/bot/handlers/messages/weather.ts
import type { MessageHandler } from '../../types';
import { callBaleApi } from '../../../lib/bale';
import { getWeatherReport } from '../../../features/weather';

export const weatherHandler: MessageHandler = {
  match: (text) => text.startsWith('/weather '),
  handle: async ({ env, chatId, text }) => {
    const city = text.slice(9).trim();
    if (!city) return;
    const result = await getWeatherReport(city, 0);
    if (!result) {
      await callBaleApi(env, 'sendMessage', { chat_id: chatId, text: '❌ Could not fetch weather.' });
      return;
    }
    await callBaleApi(env, 'sendMessage', {
      chat_id: chatId,
      text: result.text,
      parse_mode: 'Markdown',
      reply_markup: result.keyboard.length ? { inline_keyboard: result.keyboard } : undefined,
    });
  },
};
