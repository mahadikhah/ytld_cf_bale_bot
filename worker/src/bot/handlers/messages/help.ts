// worker/src/bot/handlers/messages/help.ts
import type { MessageHandler } from '../../types';
import { callBaleApi } from '../../../lib/bale';
import { isPaymentBypassEnabled } from '../../../services/premium';

export const startHandler: MessageHandler = {
  match: (text) => text === '/start',
  handle: async ({ env, chatId }) => {
    const welcome =
      `🎬 *Welcome to your Search & Media Bot*\n\n` +
      `• 📥 *YouTube Downloader* – Send a YouTube link to get download qualities.\n` +
      `• 📸 *Instagram Downloader* – \`/ig <instagram link>\` Send an Instagram link to get all media.\n` +
      `• 🎵 *Music Download* – \`/music <song name>\` to search and download as MP3.\n` +
      `• 🔍 *YouTube Search* – \`/ysearch <query>\` or \`/ysearch_latest <query>\` for newest videos.\n` +
      `• 📄 *Paper Search* – \`/paper <query>\` searches arXiv and lets you download PDFs.\n` +
      `• 🌦️ *Weather* – \`/weather <city>\` for hourly + 7‑day forecast.\n`+
      `• 📦 *Webpage Saver* – \`/getpage <url>\` downloads the full page as a ZIP.\n`+
      `• 🌐 *Web Search* – \`/search <query>\` for web search.\n` +
      `• 🐙 *GitHub* – \`/gh search <query>\`, \`/gh repo owner/repo\`\n` +
      `• 📸 *Telegram Bridge* – \`/link telegram\` then copy the token and run  \`/start token\` in telegram and forward message and files to the telegram bot you will recive them back in here chunked if its too big .\n` +
      `• 💎 *Premium* – Priority queue. ` +
      (isPaymentBypassEnabled(env)
        ? `Free right now – use /buy to activate instantly.`
        : `Use /buy to upgrade.`);
    await callBaleApi(env, 'sendMessage', {
      chat_id: chatId,
      text: welcome,
      parse_mode: 'Markdown',
      reply_markup: { inline_keyboard: [[{ text: '🔍 Check Premium Status', callback_data: 'check_premium' }]] }
    });
  },
};
