// worker/src/bot/types.ts
import type { Env } from '../env';

export interface MessageContext {
  env: Env;
  chatId: number;
  text: string;
  message: any;
}

export interface CallbackContext {
  env: Env;
  chatId: number;
  callbackId: string;
  data: string;
  message: any;
}

export interface MessageHandler {
  match: (text: string) => boolean;
  handle: (context: MessageContext) => Promise<void>;
}

export interface CallbackHandler {
  match: (data: string) => boolean;
  handle: (context: CallbackContext) => Promise<void>;
}
