// worker/src/bot/handlers/messages/web.ts
import type { MessageHandler } from '../../types';
import { callBaleApi } from '../../../lib/bale';
import { triggerWorkflow } from '../../../lib/github-actions';
import { searchWeb } from '../../../features/web-search';
import { isDownloadQueued, setDownloadQueued } from '../../../services/download-queue';

export const searchCommandHandler: MessageHandler = {
  match: (text) => text.startsWith('/search '),
  handle: async ({ env, chatId, text }) => {
    const query = text.slice(8).trim();
    if (query) {
      const result = await searchWeb(query);
      await callBaleApi(env, 'sendMessage', {
        chat_id: chatId,
        text: result,
        parse_mode: 'Markdown',
        disable_web_page_preview: true
      });
    }
  },
};

export const getPageHandler: MessageHandler = {
  match: (text) => text.startsWith('/getpage '),
  handle: async ({ env, chatId, text }) => {
    const url = text.slice(9).trim();
    if (!url) return;

    if (!/^https?:\/\/.+\..+/.test(url)) {
      await callBaleApi(env, 'sendMessage', { chat_id: chatId, text: '❌ Invalid URL.' });
      return;
    }

    if (await isDownloadQueued(env, chatId)) {
      await callBaleApi(env, 'sendMessage', {
        chat_id: chatId,
        text: '⚠️ You already have a download in progress. Please wait.',
      });
      return;
    }

    await setDownloadQueued(env, chatId);
    await callBaleApi(env, 'sendMessage', {
      chat_id: chatId,
      text: `⏳ Downloading webpage: \`${url}\`\nYou’ll receive a ZIP once ready.`,
      parse_mode: 'Markdown',
    });

    await triggerWorkflow(
      env,
      {
        chat_id: chatId.toString(),
        page_url: url,
        title: 'Webpage',
      },
      'getpage.yml'
    );
  },
};

export const getDocsHandler: MessageHandler = {
  match: (text) => text.startsWith('/getdocs '),
  handle: async ({ env, chatId, text }) => {
    const url = text.slice(9).trim();
    if (!url) return;

    if (!/^https?:\/\/.+\..+/.test(url)) {
      await callBaleApi(env, 'sendMessage', { chat_id: chatId, text: '❌ Invalid URL.' });
      return;
    }

    if (await isDownloadQueued(env, chatId)) {
      await callBaleApi(env, 'sendMessage', { chat_id: chatId, text: '⚠️ You already have a download in progress.' });
      return;
    }

    await setDownloadQueued(env, chatId);
    await callBaleApi(env, 'sendMessage', {
      chat_id: chatId,
      text: `⏳ Mirroring documentation: \`${url}\`\nThis may take a few minutes…`,
      parse_mode: 'Markdown',
    });

    await triggerWorkflow(
      env,
      {
        chat_id: chatId.toString(),
        docs_url: url,
        title: 'docs',
      },
      'getdocs.yml'
    );
  },
};
