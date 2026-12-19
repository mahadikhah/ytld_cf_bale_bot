// worker/src/lib/keys.ts
// Central definitions of KV keys and TTLs. The exact key strings are part of
// the Worker's persisted state format and must not change.

export const CHOICE_TTL_SECONDS = 120;
export const LINK_CODE_TTL_SECONDS = 300;
export const YT_QUERY_TTL_SECONDS = 300;
export const TG_LARGE_TTL_SECONDS = 300;

export const LAST_UPDATE_ID_KEY = 'last_update_id';
export const LAST_S3_CLEANUP_KEY = 'last_s3_cleanup';
export const YT_CHANNELS_KEY = 'yt_channels';
export const YT_CHANNEL_RUN_KEY = 'yt_channel_run';
export const YT_CHANNEL_LAST_RUN_KEY = 'yt_channel_last_run';
export const YT_CHANNEL_LAST_DISPATCH_KEY = 'yt_channel_last_dispatch';

export const premiumKey = (chatId: string | number) => `premium:${chatId}`;
export const expiryKey = (chatId: string | number) => `expiry:${chatId}`;
export const downloadQueueKey = (chatId: string | number) => `dl_queue:${chatId}`;
export const dlChoiceKey = (chatId: string | number) => `dl_choice:${chatId}`;
export const igChoiceKey = (chatId: string | number) => `ig_choice:${chatId}`;
export const linkCodeKey = (code: string) => `link_code:${code}`;
export const tgToBaleKey = (chatId: string | number) => `tg_to_bale:${chatId}`;
export const tgLargeKey = (chatId: string | number) => `tg_large:${chatId}`;
export const ytQueryKey = (chatId: string | number) => `yt_query:${chatId}`;
export const ytFilterKey = (chatId: string | number) => `yt_filter:${chatId}`;
