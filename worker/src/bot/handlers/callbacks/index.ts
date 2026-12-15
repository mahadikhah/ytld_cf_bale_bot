// worker/src/bot/handlers/callbacks/index.ts
// Order matters: the first matching handler wins, mirroring the original
// if/return chain in processUpdate.
import type { CallbackHandler } from '../../types';
import { dlmethodHandler, formatHandler } from './downloads';
import { checkPremiumHandler } from './premium';
import { igDlmethodHandler } from './instagram';
import { musicSelectionHandler } from './music';
import { thumbHandler, ytdlHandler, ytNextHandler } from './youtube';
import { paperDownloadHandler, paperPaginationHandler } from './paper';
import { weatherPaginationHandler } from './weather';
import {
  ghDlHandler,
  ghFileHandler,
  ghIssuesHandler,
  ghItemDetailHandler,
  ghRepoHandler,
  ghSearchHandler,
  ghTreeHandler,
} from './github';

export const callbackHandlers: CallbackHandler[] = [
  formatHandler,
  dlmethodHandler,
  igDlmethodHandler,
  musicSelectionHandler,
  ytdlHandler,
  thumbHandler,
  ytNextHandler,
  paperDownloadHandler,
  paperPaginationHandler,
  weatherPaginationHandler,
  ghSearchHandler,
  ghRepoHandler,
  ghTreeHandler,
  ghFileHandler,
  ghIssuesHandler,
  ghItemDetailHandler,
  ghDlHandler,
  checkPremiumHandler,
];
