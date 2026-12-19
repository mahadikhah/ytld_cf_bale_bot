import { describe, it, expect } from 'vitest';
import {
  CHOICE_TTL_SECONDS,
  LAST_S3_CLEANUP_KEY,
  LAST_UPDATE_ID_KEY,
  LINK_CODE_TTL_SECONDS,
  TG_LARGE_TTL_SECONDS,
  YT_QUERY_TTL_SECONDS,
  YT_CHANNEL_LAST_DISPATCH_KEY,
  YT_CHANNEL_LAST_RUN_KEY,
  YT_CHANNEL_RUN_KEY,
  YT_CHANNELS_KEY,
  dlChoiceKey,
  downloadQueueKey,
  expiryKey,
  igChoiceKey,
  linkCodeKey,
  premiumKey,
  tgLargeKey,
  tgToBaleKey,
  ytFilterKey,
  ytQueryKey,
} from '../src/lib/keys';
import { escapeMarkdown, escapeTelegramMarkdown } from '../src/lib/markdown';
import { buildPaperMessage } from '../src/features/paper';
import type { SearchResponse } from '../src/features/paper';

describe('KV keys and TTLs', () => {
  it('keeps the persisted key format unchanged', () => {
    expect(premiumKey(123)).toBe('premium:123');
    expect(expiryKey('456')).toBe('expiry:456');
    expect(downloadQueueKey(123)).toBe('dl_queue:123');
    expect(dlChoiceKey(123)).toBe('dl_choice:123');
    expect(igChoiceKey(123)).toBe('ig_choice:123');
    expect(linkCodeKey('tg_abcd')).toBe('link_code:tg_abcd');
    expect(tgToBaleKey(7)).toBe('tg_to_bale:7');
    expect(tgLargeKey(7)).toBe('tg_large:7');
    expect(ytQueryKey(123)).toBe('yt_query:123');
    expect(ytFilterKey(123)).toBe('yt_filter:123');
    expect(LAST_UPDATE_ID_KEY).toBe('last_update_id');
    expect(LAST_S3_CLEANUP_KEY).toBe('last_s3_cleanup');
    expect(YT_CHANNELS_KEY).toBe('yt_channels');
    expect(YT_CHANNEL_RUN_KEY).toBe('yt_channel_run');
    expect(YT_CHANNEL_LAST_RUN_KEY).toBe('yt_channel_last_run');
    expect(YT_CHANNEL_LAST_DISPATCH_KEY).toBe('yt_channel_last_dispatch');
  });

  it('keeps TTL constants unchanged', () => {
    expect(CHOICE_TTL_SECONDS).toBe(120);
    expect(LINK_CODE_TTL_SECONDS).toBe(300);
    expect(YT_QUERY_TTL_SECONDS).toBe(300);
    expect(TG_LARGE_TTL_SECONDS).toBe(300);
  });
});

describe('markdown escaping', () => {
  function legacyBasic(text: string): string {
    return text
      .replace(/\\/g, '\\\\')
      .replace(/\*/g, '\\*')
      .replace(/_/g, '\\_')
      .replace(/\[/g, '\\[')
      .replace(/\]/g, '\\]')
      .replace(/\(/g, '\\(')
      .replace(/\)/g, '\\)')
      .replace(/~/g, '\\~')
      .replace(/`/g, '\\`');
  }

  function legacyTelegram(text: string): string {
    return text.replace(/[\\*_\[\]()~`>#+\-=|{}.!]/g, '\\$&');
  }

  const samples = [
    '',
    'plain text',
    'a*b_c[d](e)~f`g',
    '\\*_[]()~`',
    'github owner/repo #1 + - = | { } . ! >',
    'سلام دنیا!',
  ];

  it.each(samples)('escapeMarkdown matches the legacy implementation for %j', (s) => {
    expect(escapeMarkdown(s)).toBe(legacyBasic(s));
  });

  it.each(samples)('escapeTelegramMarkdown matches the legacy implementation for %j', (s) => {
    expect(escapeTelegramMarkdown(s)).toBe(legacyTelegram(s));
  });
});

describe('buildPaperMessage pagination quirk', () => {
  it('keeps the legacy "undefined" query when originalQuery is omitted', () => {
    const response: SearchResponse = {
      totalResults: 15,
      startIndex: 0,
      papers: [
        {
          title: 'Test paper',
          year: 2024,
          authors: ['A'],
          url: 'https://arxiv.org/abs/1234',
          openAccessPdf: 'https://arxiv.org/pdf/1234.pdf',
        },
      ],
    };
    const { keyboard } = buildPaperMessage(response);
    const flat = keyboard.flat();
    const next = flat.find((b) => b.callback_data.startsWith('paper_next|'));
    expect(next?.callback_data).toBe('paper_next|undefined|1');
  });
});
