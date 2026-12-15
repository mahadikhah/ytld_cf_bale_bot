// worker/src/lib/markdown.ts

/** Escapes the Markdown characters used by search, papers, weather and GitHub messages. */
export function escapeMarkdown(text: string): string {
  if (!text) return '';
  return text.replace(/[\\*_\[\]()~`]/g, '\\$&');
}

/** Escapes the wider character set used when forwarding Telegram text to Bale. */
export function escapeTelegramMarkdown(text: string): string {
  return text.replace(/[\\*_\[\]()~`>#+\-=|{}.!]/g, '\\$&');
}
