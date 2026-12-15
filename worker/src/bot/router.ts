// worker/src/bot/router.ts
import type { Env } from '../env';
import type { CallbackContext, MessageContext } from './types';
import { callbackHandlers } from './handlers/callbacks';
import { messageHandlers } from './handlers/messages';

export async function processUpdate(env: Env, update: any) {
  if (update.callback_query) {
    const cb = update.callback_query;
    const data = cb.data;
    const chatId = cb.message?.chat?.id;
    const callbackId = cb.id;

    if (!chatId || !callbackId) return;

    const context: CallbackContext = { env, chatId, callbackId, data, message: cb.message };
    for (const handler of callbackHandlers) {
      if (handler.match(data)) {
        await handler.handle(context);
        return;
      }
    }
    return;
  }

  const message = update.message;
  if (!message?.text) return;

  const chatId = message.chat.id;
  const text = message.text.trim();
  const context: MessageContext = { env, chatId, text, message };
  for (const handler of messageHandlers) {
    if (handler.match(text)) {
      await handler.handle(context);
      return;
    }
  }
}
