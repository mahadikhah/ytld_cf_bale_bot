// worker/src/bot/handlers/messages/channels.ts
import type { MessageHandler } from '../../types';
import type { Env } from '../../../env';
import { callBaleApi } from '../../../lib/bale';
import {
  MAX_CHANNELS,
  addChannel,
  getChannels,
  removeChannel,
  renameChannel,
  type ChannelRecord,
} from '../../../services/channels';
import { isAdminChat } from '../../../services/premium';

const ADMIN_ONLY_MESSAGE = '⛔ This command is only available to the admin.';
const HELP_MESSAGE =
  '📺 YouTube channel monitor\n\n' +
  '/channels — list monitored channels\n' +
  '/channels add <channel URL | @handle | UC...> — add a channel\n' +
  '/channels remove <number | @handle | channel ID> — remove a channel\n' +
  '/channels rename <number | @handle | channel ID> <new name> — rename a channel\n' +
  '/channels help — show this help\n\n' +
  'New uploads are checked once a day and sent only to you.';

async function reply(env: Env, chatId: number, text: string) {
  await callBaleApi(env, 'sendMessage', { chat_id: chatId, text });
}

function formatChannelList(channels: ChannelRecord[]): string {
  if (channels.length === 0) {
    return '📺 No YouTube channels configured yet.\nAdd one with:\n/channels add https://www.youtube.com/@carwow';
  }
  const lines = [`📺 YouTube channels (${channels.length}):`, ''];
  channels.forEach((channel, index) => {
    lines.push(`${index + 1}. ${channel.title}${channel.handle ? ` (${channel.handle})` : ''}`);
    lines.push(`   ID: ${channel.id}`);
    if (channel.lastVideoId) {
      lines.push(`   Last seen: https://www.youtube.com/watch?v=${channel.lastVideoId}`);
    }
    if (channel.lastCheckedAt) {
      lines.push(`   Last checked: ${new Date(channel.lastCheckedAt * 1000).toISOString().slice(0, 10)}`);
    }
    lines.push('');
  });
  lines.push('Manage: /channels add <url|@handle>, /channels remove <number|@handle|id>, /channels rename <...> <name>');
  return lines.join('\n');
}

export const channelsHandler: MessageHandler = {
  match: (text) => text === '/channels' || text.startsWith('/channels '),
  handle: async ({ env, chatId, text }) => {
    if (!isAdminChat(env, chatId)) {
      await reply(env, chatId, ADMIN_ONLY_MESSAGE);
      return;
    }

    const rest = text.slice('/channels'.length).trim();
    if (!rest || rest.toLowerCase() === 'list') {
      await reply(env, chatId, formatChannelList(await getChannels(env)));
      return;
    }

    const firstSpace = rest.search(/\s/);
    const subcommand = (firstSpace === -1 ? rest : rest.slice(0, firstSpace)).toLowerCase();
    const args = firstSpace === -1 ? '' : rest.slice(firstSpace + 1).trim();

    if (subcommand === 'help') {
      await reply(env, chatId, HELP_MESSAGE);
      return;
    }

    if (subcommand === 'add') {
      if (!args) {
        await reply(env, chatId, 'Usage: /channels add <channel URL | @handle | UC...>');
        return;
      }
      const result = await addChannel(env, args);
      if (!result.ok) {
        if (result.reason === 'duplicate') {
          await reply(env, chatId, `⚠️ This channel is already in the list (${result.id}).`);
        } else if (result.reason === 'limit') {
          await reply(env, chatId, `⚠️ Maximum ${MAX_CHANNELS} channels reached. Remove one first.`);
        } else {
          await reply(
            env,
            chatId,
            '❌ Channel not found. Use a channel URL like https://www.youtube.com/@carwow or https://www.youtube.com/channel/UC..., or the channel ID.'
          );
        }
        return;
      }
      const channel = result.channel;
      let message =
        `✅ Added ${channel.title}${channel.handle ? ` (${channel.handle})` : ''}.\nID: ${channel.id}\n`;
      if (channel.lastVideoId) {
        if (result.latestVideoTitle) {
          message += `Latest video: ${result.latestVideoTitle}\nhttps://www.youtube.com/watch?v=${channel.lastVideoId}\n`;
        } else {
          message += `Latest video on YouTube: https://www.youtube.com/watch?v=${channel.lastVideoId}\n`;
        }
      }
      message += 'Existing uploads will not be sent; new uploads will be checked daily.';
      if (!result.feedAvailable) {
        message += '\n⚠️ Could not read its video feed right now; it will baseline on the first daily check.';
      }
      await reply(env, chatId, message);
      return;
    }

    if (subcommand === 'remove') {
      if (!args) {
        await reply(env, chatId, 'Usage: /channels remove <number | @handle | channel ID>');
        return;
      }
      const result = await removeChannel(env, args);
      if (!result.ok) {
        await reply(env, chatId, '❌ Channel not found in the list.');
        return;
      }
      await reply(env, chatId, `🗑️ Removed: ${result.channel.title} (${result.channel.id})`);
      return;
    }

    if (subcommand === 'rename') {
      const match = args.match(/^(\S+)\s+([\s\S]+)$/);
      if (!match) {
        await reply(env, chatId, 'Usage: /channels rename <number | @handle | channel ID> <new name>');
        return;
      }
      const result = await renameChannel(env, match[1], match[2]);
      if (!result.ok) {
        if (result.reason === 'invalid') {
          await reply(env, chatId, '❌ The new name must be between 1 and 80 characters.');
        } else {
          await reply(env, chatId, '❌ Channel not found in the list.');
        }
        return;
      }
      await reply(env, chatId, `✏️ Renamed to: ${result.channel.title}`);
      return;
    }

    await reply(env, chatId, `Unknown subcommand.\n\n${HELP_MESSAGE}`);
  },
};
