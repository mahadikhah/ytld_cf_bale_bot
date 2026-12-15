// worker/src/bot/handlers/callbacks/github.ts
import type { CallbackHandler } from '../../types';
import { answerCallbackSafe, callBaleApi, sendBaleDocument } from '../../../lib/bale';
import { triggerWorkflow } from '../../../lib/github-actions';
import {
  buildIssueDetail,
  buildIssueList,
  buildPrDetail,
  buildRepoMessage,
  buildSearchMessage,
  buildTreeMessage,
  getFileRawUrl,
  getIssueComments,
  getIssueDetail,
  getIssues,
  getPrCommits,
  getPrComments,
  getPrDetail,
  getPrFiles,
  getPulls,
  getRepoContents,
  getRepoDetails,
  searchRepos,
} from '../../../features/github';
import { isDownloadQueued, setDownloadQueued } from '../../../services/download-queue';

export const ghSearchHandler: CallbackHandler = {
  match: (data) => data.startsWith('gh_search|'),
  handle: async ({ env, chatId, callbackId, data, message }) => {
    const [, queryEnc, pageStr] = data.split('|');
    const query = decodeURIComponent(queryEnc);
    const page = parseInt(pageStr);
    const token = env.GITHUB_TOKEN; // optional
    const result = await searchRepos(query, page, token);
    const { text: msgText, keyboard } = buildSearchMessage(result, query, page);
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

export const ghRepoHandler: CallbackHandler = {
  match: (data) => data.startsWith('gh_repo|'),
  handle: async ({ env, chatId, callbackId, data, message }) => {
    const fullName = decodeURIComponent(data.substring(8));
    const [owner, repo] = fullName.split('/');
    const token = env.GITHUB_TOKEN;
    const details = await getRepoDetails(owner, repo, token);
    if (!details) {
      await answerCallbackSafe(env, callbackId, 'Repository not found.', true);
      return;
    }
    const { text: msgText, keyboard } = buildRepoMessage(details);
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

export const ghTreeHandler: CallbackHandler = {
  match: (data) => data.startsWith('gh_tree|'),
  handle: async ({ env, chatId, callbackId, data, message }) => {
    try {
      const parts = data.split('|');
      const fullName = decodeURIComponent(parts[1]);
      const path = decodeURIComponent(parts[2] || '');
      const [owner, repo] = fullName.split('/');
      const token = env.GITHUB_TOKEN;
      const items = await getRepoContents(owner, repo, path, token);
      const { text: msgText, keyboard } = buildTreeMessage(fullName, path, items);
      await callBaleApi(env, 'editMessageText', {
        chat_id: chatId,
        message_id: message.message_id,
        text: msgText,
        parse_mode: 'Markdown',
        reply_markup: { inline_keyboard: keyboard },
      });
    } catch (e) {
      console.error('gh_tree error:', e);
      await answerCallbackSafe(env, callbackId, 'Failed to load files.', true);
    }
    await answerCallbackSafe(env, callbackId);
  },
};

export const ghFileHandler: CallbackHandler = {
  match: (data) => data.startsWith('gh_file|'),
  handle: async ({ env, chatId, callbackId, data }) => {
    const parts = data.split('|');
    const fullName = decodeURIComponent(parts[1]);
    const path = decodeURIComponent(parts[2]);
    const [owner, repo] = fullName.split('/');
    const token = env.GITHUB_TOKEN;
    const rawUrl = await getFileRawUrl(owner, repo, path, token);
    if (!rawUrl) {
      await answerCallbackSafe(env, callbackId, 'File not found.', true);
      return;
    }
    // Send as document via Bale (raw URL)
    try {
      const { ok } = await sendBaleDocument(env, {
        chat_id: chatId,
        document: rawUrl,
        caption: path.split('/').pop() || 'file',
      });
      if (ok) {
        await answerCallbackSafe(env, callbackId, '✅ File sent.');
      } else {
        // Fallback: send URL
        await callBaleApi(env, 'sendMessage', {
          chat_id: chatId,
          text: `📄 Download link:\n${rawUrl}`,
        });
        await answerCallbackSafe(env, callbackId, 'Download link sent.');
      }
    } catch (e) {
      console.error('File send error:', e);
      await answerCallbackSafe(env, callbackId, 'Failed to send file.');
    }
  },
};

export const ghIssuesHandler: CallbackHandler = {
  match: (data) => data.startsWith('gh_issues|') || data.startsWith('gh_pulls|'),
  handle: async ({ env, chatId, callbackId, data, message }) => {
    try {
      const parts = data.split('|');
      const type = parts[0] === 'gh_issues' ? 'issues' : 'pulls';
      const fullName = decodeURIComponent(parts[1]);
      const state = parts[2] || 'open';
      const page = parseInt(parts[3] || '1');
      const [owner, repo] = fullName.split('/');
      const token = env.GITHUB_TOKEN;
      const items = type === 'issues'
        ? await getIssues(owner, repo, state, page, token)
        : await getPulls(owner, repo, state, page, token);
      const { text: msgText, keyboard } = buildIssueList(items, type, fullName, state, page);
      await callBaleApi(env, 'editMessageText', {
        chat_id: chatId,
        message_id: message.message_id,
        text: msgText,
        parse_mode: 'Markdown',
        reply_markup: { inline_keyboard: keyboard },
      });
      await answerCallbackSafe(env, callbackId);
    } catch (e) {
      console.error('gh_issues error:', e);
      await answerCallbackSafe(env, callbackId, 'Failed to load issue`s details.', true);
    }
  },
};

export const ghItemDetailHandler: CallbackHandler = {
  match: (data) => data.startsWith('gh_item_detail|'),
  handle: async ({ env, chatId, callbackId, data, message }) => {
    const parts = data.split('|');
    const type = parts[1] as 'issues' | 'pulls';
    const fullName = decodeURIComponent(parts[2]);
    const number = parseInt(parts[3]);
    const [owner, repo] = fullName.split('/');
    const token = env.GITHUB_TOKEN;

    try {
      if (type === 'issues') {
        const issue = await getIssueDetail(owner, repo, number, token);
        if (!issue) {
          await answerCallbackSafe(env, callbackId, 'Issue not found.', true);
          return;
        }
        const comments = await getIssueComments(owner, repo, number, 1, token);
        const { text: msgText, keyboard } = buildIssueDetail(issue, comments, fullName);
        await callBaleApi(env, 'editMessageText', {
          chat_id: chatId,
          message_id: message.message_id,
          text: msgText,
          parse_mode: 'Markdown',
          reply_markup: { inline_keyboard: keyboard },
        });
      } else {
        const pr = await getPrDetail(owner, repo, number, token);
        if (!pr) {
          await answerCallbackSafe(env, callbackId, 'PR not found.', true);
          return;
        }
        const [commits, files, comments] = await Promise.all([
          getPrCommits(owner, repo, number, token),
          getPrFiles(owner, repo, number, token),
          getPrComments(owner, repo, number, token),
        ]);
        const { text: msgText, keyboard } = buildPrDetail(pr, commits, files, comments, fullName);
        await callBaleApi(env, 'editMessageText', {
          chat_id: chatId,
          message_id: message.message_id,
          text: msgText,
          parse_mode: 'Markdown',
          reply_markup: { inline_keyboard: keyboard },
        });
      }
      await answerCallbackSafe(env, callbackId);
    } catch (e) {
      console.error('gh_item_detail error:', e);
      await answerCallbackSafe(env, callbackId, 'Failed to load details. Please try again.', true);
    }
  },
};

export const ghDlHandler: CallbackHandler = {
  match: (data) => data.startsWith('gh_dl|'),
  handle: async ({ env, chatId, callbackId, data }) => {
    const fullName = decodeURIComponent(data.substring(6));
    const [owner, repo] = fullName.split('/');
    const archiveUrl = `https://api.github.com/repos/${owner}/${repo}/zipball`;
    try {
      const { ok } = await sendBaleDocument(env, {
        chat_id: chatId,
        document: archiveUrl,
        caption: `${repo}.zip`,
      });
      if (ok) {
        await answerCallbackSafe(env, callbackId, '✅ Sent ZIP.');
        return;
      }
    } catch (e) { /* fallback to workflow */ }
    if (await isDownloadQueued(env, chatId)) {
      await answerCallbackSafe(env, callbackId, '⚠️ Download already in progress.', true);
      return;
    }
    await setDownloadQueued(env, chatId);
    await answerCallbackSafe(env, callbackId, 'Downloading via workflow...');
    await callBaleApi(env, 'sendMessage', {
      chat_id: chatId,
      text: `⏳ Fetching repository: \`${fullName}\`\nYou'll receive the ZIP shortly.`,
      parse_mode: 'Markdown',
    });
    await triggerWorkflow(env, {
      chat_id: chatId.toString(),
      repo_full: fullName,
    }, 'gh_download.yml');
  },
};
