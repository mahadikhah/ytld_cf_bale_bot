// worker/src/lib/bale.ts
import type { Env } from '../env';

export async function callBaleApi(env: Env, method: string, body: any): Promise<any> {
  const url = `https://tapi.bale.ai/bot${env.BALE_BOT_TOKEN}/${method}`;
  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  const data: any = await resp.json();
  if (!resp.ok) console.error(`Bale API error (${method}):`, resp.status, data);
  return data;
}

export async function answerCallbackSafe(env: Env, callbackId: string, text?: string, showAlert = false) {
  try {
    await callBaleApi(env, 'answerCallbackQuery', {
      callback_query_id: callbackId,
      text,
      show_alert: showAlert
    });
  } catch (e) {
    console.error('answerCallbackQuery exception:', e);
  }
}

export async function sendBaleDocument(
  env: Env,
  body: { chat_id: number; document: string; caption?: string }
): Promise<{ ok: boolean; status: number; data: any }> {
  const resp = await fetch(`https://tapi.bale.ai/bot${env.BALE_BOT_TOKEN}/sendDocument`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data: any = await resp.json();
  return { ok: resp.ok && data.ok, status: resp.status, data };
}
