// worker/src/bot/handlers/messages/index.ts
// Order matters: the first matching handler wins, mirroring the original
// if/return chain in processUpdate.
import type { MessageHandler } from '../../types';
import { startHandler } from './help';
import { buyHandler, statusHandler } from './premium';
import { channelsHandler } from './channels';
import { linkHandler } from './link';
import { getDocsHandler, getPageHandler, searchCommandHandler } from './web';
import { igCommandHandler, instagramLinkHandler } from './instagram';
import { batchMusicHandler, musicSearchHandler } from './music';
import { youtubeLinkHandler, youtubeSearchHandler } from './youtube';
import { paperHandler } from './paper';
import { weatherHandler } from './weather';
import { ghRepoHandler, ghSearchHandler } from './github';

export const messageHandlers: MessageHandler[] = [
  startHandler,
  buyHandler,
  statusHandler,
  channelsHandler,
  linkHandler,
  searchCommandHandler,
  igCommandHandler,
  musicSearchHandler,
  batchMusicHandler,
  youtubeSearchHandler,
  paperHandler,
  weatherHandler,
  ghSearchHandler,
  ghRepoHandler,
  getPageHandler,
  getDocsHandler,
  youtubeLinkHandler,
  instagramLinkHandler,
];
