// worker/src/services/polling.ts
import type { Env } from '../env';
import { LAST_UPDATE_ID_KEY } from '../lib/keys';
import { processUpdate } from '../bot/router';
import { handlePaymentUpdate } from './payment';

async function wrappedProcessUpdate(env: Env, update: any) {
  await handlePaymentUpdate(env, update);
  await processUpdate(env, update);
}

export async function pollUpdates(env: Env) {
  const OFFSET_KEY = LAST_UPDATE_ID_KEY;
  let offset = parseInt(await env.BOT_STATE.get(OFFSET_KEY) || '0', 10);

  const MAX_DURATION = 170_000;
  const startTime = Date.now();

  while (Date.now() - startTime < MAX_DURATION) {
    try {
      const url = `https://tapi.bale.ai/bot${env.BALE_BOT_TOKEN}/getUpdates`;
      const params = new URLSearchParams({ offset: offset.toString(), timeout: '6' });
      const resp = await fetch(`${url}?${params}`);
      const data = await resp.json() as any;

      if (data.ok && data.result) {
        for (const update of data.result) {
          offset = Math.max(offset, update.update_id + 1);
          await wrappedProcessUpdate(env, update);
        }
      }
    } catch (err) {
      console.error('Polling error:', err);
      await new Promise(r => setTimeout(r, 1000));
    }
  }

  await env.BOT_STATE.put(OFFSET_KEY, offset.toString());
}
