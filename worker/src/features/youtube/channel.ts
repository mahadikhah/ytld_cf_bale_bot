// worker/src/features/youtube/channel.ts
// Resolve YouTube channel inputs (channel ID/URL/handle) and read RSS metadata.

const CHANNEL_ID_RE = /^UC[A-Za-z0-9_-]{22}$/;
const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36';

export interface ChannelFeedMeta {
  title?: string;
  latestVideoId: string | null;
  latestPublished: string | null;
}

export interface ResolvedChannel {
  id: string;
  title: string;
  handle?: string;
  url: string;
  latestVideoId: string | null;
  latestPublished: string | null;
  feedAvailable: boolean;
}

interface ParsedChannelInput {
  id?: string;
  handle?: string;
  url?: string;
  fetchUrl?: string;
}

function decodeCodePoint(code: number): string {
  try {
    return String.fromCodePoint(code);
  } catch {
    return '';
  }
}

function decodeEntities(value: string): string {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => decodeCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => decodeCodePoint(parseInt(dec, 10)));
}

async function fetchText(url: string): Promise<string | null> {
  try {
    const resp = await fetch(url, {
      headers: { 'User-Agent': BROWSER_USER_AGENT },
    });
    if (!resp.ok) return null;
    return await resp.text();
  } catch {
    return null;
  }
}

function parseChannelInput(input: string): ParsedChannelInput | null {
  const raw = input.trim();
  if (!raw) return null;

  if (CHANNEL_ID_RE.test(raw)) {
    return { id: raw, url: `https://www.youtube.com/channel/${raw}` };
  }

  if (raw.startsWith('@') && !raw.includes('/')) {
    return {
      handle: raw,
      fetchUrl: `https://www.youtube.com/${raw}`,
      url: `https://www.youtube.com/${raw}`,
    };
  }

  const urlText = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  let url: URL;
  try {
    url = new URL(urlText);
  } catch {
    return null;
  }

  const host = url.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
  if (host !== 'youtube.com') return null;

  const channelQuery = url.searchParams.get('channel_id');
  if (channelQuery && CHANNEL_ID_RE.test(channelQuery)) {
    return { id: channelQuery, url: `https://www.youtube.com/channel/${channelQuery}` };
  }

  const path = url.pathname;
  const channelMatch = path.match(/^\/channel\/(UC[A-Za-z0-9_-]{22})(?:\/|$)/);
  if (channelMatch) {
    return { id: channelMatch[1], url: `https://www.youtube.com/channel/${channelMatch[1]}` };
  }

  const handleMatch = path.match(/^\/@([^/]+)/);
  if (handleMatch) {
    let handlePart = handleMatch[1];
    try {
      handlePart = decodeURIComponent(handlePart);
    } catch {
      // keep the raw path segment
    }
    const handle = `@${handlePart}`;
    return {
      handle,
      fetchUrl: `https://www.youtube.com/${handle}`,
      url: `https://www.youtube.com/${handle}`,
    };
  }

  if (/^\/(?:c|user)\/[^/]+/.test(path)) {
    const cleanPath = path.replace(/\/+$/, '');
    return {
      fetchUrl: `https://www.youtube.com${cleanPath}`,
      url: `https://www.youtube.com${cleanPath}`,
    };
  }

  return null;
}

function extractChannelIdFromHtml(html: string): string | null {
  const patterns = [
    /<meta[^>]+itemprop=["']identifier["'][^>]+content=["'](UC[A-Za-z0-9_-]{22})["']/i,
    /<meta[^>]+content=["'](UC[A-Za-z0-9_-]{22})["'][^>]+itemprop=["']identifier["']/i,
    /<link[^>]+rel=["']canonical["'][^>]+href=["']https?:\/\/(?:www\.)?youtube\.com\/channel\/(UC[A-Za-z0-9_-]{22})["']/i,
    /<link[^>]+href=["']https?:\/\/(?:www\.)?youtube\.com\/channel\/(UC[A-Za-z0-9_-]{22})["'][^>]+rel=["']canonical["']/i,
    /"channelId":"(UC[A-Za-z0-9_-]{22})"/,
    /"externalId":"(UC[A-Za-z0-9_-]{22})"/,
    /"browseId":"(UC[A-Za-z0-9_-]{22})"/,
  ];
  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (match) return match[1];
  }
  return null;
}

function extractPageTitle(html: string): string | null {
  const og =
    html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i) ||
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i);
  if (og) return decodeEntities(og[1]).trim();
  const title = html.match(/<title>([\s\S]*?)<\/title>/i);
  if (title) return decodeEntities(title[1]).trim();
  return null;
}

export async function fetchChannelFeedXml(channelId: string): Promise<string | null> {
  return fetchText(
    `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`
  );
}

export async function fetchChannelFeedMeta(channelId: string): Promise<ChannelFeedMeta | null> {
  const xml = await fetchChannelFeedXml(channelId);
  if (!xml) return null;

  const titleMatch = xml.match(/<title>([\s\S]*?)<\/title>/i);
  const entry = xml.match(/<entry>([\s\S]*?)<\/entry>/i);
  let latestVideoId: string | null = null;
  let latestPublished: string | null = null;
  if (entry) {
    const idMatch = entry[1].match(/<yt:videoId>([^<]+)<\/yt:videoId>/i);
    const publishedMatch = entry[1].match(/<published>([^<]+)<\/published>/i);
    if (idMatch) latestVideoId = idMatch[1].trim();
    if (publishedMatch) latestPublished = publishedMatch[1].trim();
  }

  return {
    title: titleMatch ? decodeEntities(titleMatch[1]).trim() : undefined,
    latestVideoId,
    latestPublished,
  };
}

export async function resolveChannelInput(input: string): Promise<ResolvedChannel | null> {
  const parsed = parseChannelInput(input);
  if (!parsed) return null;

  let id = parsed.id;
  let pageTitle: string | null = null;
  if (!id) {
    if (!parsed.fetchUrl) return null;
    const html = await fetchText(parsed.fetchUrl);
    if (!html) return null;
    id = extractChannelIdFromHtml(html) || undefined;
    pageTitle = extractPageTitle(html);
    if (!id) return null;
  }

  if (!CHANNEL_ID_RE.test(id)) return null;

  const meta = await fetchChannelFeedMeta(id);
  return {
    id,
    title: meta?.title || pageTitle || parsed.handle || id,
    handle: parsed.handle,
    url: parsed.url || `https://www.youtube.com/channel/${id}`,
    latestVideoId: meta?.latestVideoId ?? null,
    latestPublished: meta?.latestPublished ?? null,
    feedAvailable: meta !== null,
  };
}
