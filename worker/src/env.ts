// worker/src/env.ts

export interface Env {
  BOT_STATE: KVNamespace;
  USER_PLANS: KVNamespace;
  BALE_BOT_TOKEN: string;
  GITHUB_TOKEN: string;
  GITHUB_REPO: string;
  BALE_PAYMENT_TOKEN: string;
  ADMIN_CHAT_ID: string;
  WORKER_SECRET: string;
  TELEGRAM_BOT_TOKEN: string;
  ENABLE_S3: string;
  TG_CHANNEL_ID: string;
  /** When truthy ("true"/"1"/"yes"/"on"), /buy grants premium for free instead of sending an invoice. */
  BYPASS_PAYMENT?: string;
  /** Duration in days for free grants made while BYPASS_PAYMENT is on. Defaults to 30. */
  BYPASS_PAYMENT_DAYS?: string;
}
