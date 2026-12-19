// worker/src/features/youtube/channel.ts
// Resolve YouTube channel inputs (channel ID/URL/handle) and read RSS metadata.

const CHANNEL_ID_RE = /^UC[A-Za-z0-9_-]{22}$/;
const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36';

export interface ChannelFeedMeta {
  title?: string;
  latestVideoId: string | null;
  latestPublished: string | null;
  latestVideoTitle: string | null;
}

export interface ResolvedChannel {
  id: string;
  title: string;
  handle?: string;
  url: string;
  latestVideoId: string | null;
  latestPublished: string | null;
  latestVideoTitle: string | null;
  feedAvailable: boolean;
}

export interface ChannelVideoEntry {
  videoId: string;
  title: string;
  published: string;
  thumbnailUrl: string | null;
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
      headers: {
        'User-Agent': BROWSER_USER_AGENT,
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });
    if (!resp.ok) return null;
    return await resp.text();
  } catch {
    return null;
  }
}

// ---------- Channel page fallback (used when the RSS feed is rate-limited) ----------
const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

interface PageVideoEntry {
  videoId: string;
  title: string;
  published: string;
  thumbnailUrl: string | null;
}

function textFromNode(value: any): string {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(textFromNode).join('');
  if (typeof value === 'object') {
    if (typeof value.text === 'string') return value.text;
    if (typeof value.simpleText === 'string') return value.simpleText;
    if (typeof value.content === 'string') return value.content;
    if (Array.isArray(value.runs)) {
      return value.runs
        .map((run: any) => (run && typeof run.text === 'string' ? run.text : ''))
        .join('');
    }
  }
  return '';
}

function pickThumbnailUrl(list: any): string | null {
  if (!Array.isArray(list) || list.length === 0) return null;
  for (let i = list.length - 1; i >= 0; i--) {
    const item = list[i];
    if (item && typeof item.url === 'string' && item.url) return item.url;
  }
  return null;
}

function extractYtInitialData(html: string): any | null {
  const marker = 'ytInitialData';
  let searchFrom = 0;
  while (true) {
    const markerIndex = html.indexOf(marker, searchFrom);
    if (markerIndex === -1) return null;
    searchFrom = markerIndex + marker.length;
    const start = html.indexOf('{', markerIndex);
    if (start === -1) return null;

    let depth = 0;
    let inString = false;
    let escape = false;
    for (let i = start; i < html.length; i++) {
      const ch = html[i];
      if (inString) {
        if (escape) escape = false;
        else if (ch === '\\') escape = true;
        else if (ch === '"') inString = false;
        continue;
      }
      if (ch === '"') inString = true;
      else if (ch === '{') depth++;
      else if (ch === '}') {
        depth--;
        if (depth === 0) {
          try {
            return JSON.parse(html.slice(start, i + 1));
          } catch {
            break; // try the next occurrence of the marker
          }
        }
      }
    }
  }
}

function collectPageVideos(data: any): PageVideoEntry[] {
  const entries: PageVideoEntry[] = [];
  const seen = new Set<string>();

  const visit = (node: any) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) visit(item);
      return;
    }

    let videoId: string | null = null;
    if (typeof node.videoId === 'string' && VIDEO_ID_RE.test(node.videoId)) {
      videoId = node.videoId;
    } else if (
      typeof node.contentId === 'string' &&
      VIDEO_ID_RE.test(node.contentId) &&
      (!node.contentType || String(node.contentType).includes('VIDEO'))
    ) {
      videoId = node.contentId;
    }

    if (videoId && !seen.has(videoId)) {
      const title =
        textFromNode(node.title) ||
        textFromNode(node.headline) ||
        textFromNode(node.metadata?.lockupMetadataViewModel?.title) ||
        '';
      if (title) {
        const thumbnailUrl =
          pickThumbnailUrl(node.thumbnail?.thumbnails) ||
          pickThumbnailUrl(node.contentImage?.thumbnailViewModel?.image?.sources) ||
          null;
        const published = textFromNode(node.publishedTimeText) || '';
        seen.add(videoId);
        entries.push({ videoId, title, published, thumbnailUrl });
      }
    }

    for (const key of Object.keys(node)) visit(node[key]);
  };

  visit(data);
  return entries.slice(0, 30);
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildFeedXml(channelTitle: string, entries: PageVideoEntry[]): string {
  const parts: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" ' +
      'xmlns:media="http://search.yahoo.com/mrss/" ' +
      'xmlns="http://www.w3.org/2005/Atom">',
    `<title>${escapeXml(channelTitle)}</title>`,
  ];
  for (const entry of entries) {
    parts.push('<entry>');
    parts.push(`<yt:videoId>${escapeXml(entry.videoId)}</yt:videoId>`);
    parts.push(`<title>${escapeXml(entry.title)}</title>`);
    if (entry.published) parts.push(`<published>${escapeXml(entry.published)}</published>`);
    if (entry.thumbnailUrl) {
      parts.push(
        `<media:group><media:thumbnail url="${escapeXml(entry.thumbnailUrl)}"/></media:group>`
      );
    }
    parts.push('</entry>');
  }
  parts.push('</feed>');
  return parts.join('');
}

async function fetchChannelFeedFromPage(channelId: string): Promise<string | null> {
  const html = await fetchText(`https://www.youtube.com/channel/${encodeURIComponent(channelId)}/videos`);
  if (!html) return null;
  const data = extractYtInitialData(html);
  if (!data) return null;
  const entries = collectPageVideos(data);
  if (entries.length === 0) return null;
  const channelTitle = extractPageTitle(html) || channelId;
  return buildFeedXml(channelTitle, entries);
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
  const xml = await fetchText(
    `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`
  );
  if (xml && xml.includes('<feed')) return xml;
  // RSS is rate-limited (503) from some egress IPs; scrape the channel page instead.
  const pageXml = await fetchChannelFeedFromPage(channelId);
  return pageXml || xml;
}

export function parseChannelFeedEntries(xml: string): ChannelVideoEntry[] {
  const entries: ChannelVideoEntry[] = [];
  const seen = new Set<string>();
  const entryRe = /<entry>([\s\S]*?)<\/entry>/g;
  let match: RegExpExecArray | null;
  while ((match = entryRe.exec(xml)) !== null) {
    const body = match[1];
    const idMatch = body.match(/<yt:videoId>([^<]+)<\/yt:videoId>/i);
    if (!idMatch) continue;
    const videoId = idMatch[1].trim();
    if (!videoId || seen.has(videoId)) continue;
    seen.add(videoId);

    const titleMatch = body.match(/<title>([\s\S]*?)<\/title>/i);
    const title = titleMatch ? decodeEntities(titleMatch[1]).trim() : '';
    const publishedMatch = body.match(/<published>([^<]+)<\/published>/i);
    const published = publishedMatch ? publishedMatch[1].trim() : '';
    const thumbMatch = body.match(/<media:thumbnail[^>]+url=["']([^"']+)["']/i);
    const thumbnailUrl = thumbMatch ? decodeEntities(thumbMatch[1]).trim() : null;

    entries.push({
      videoId,
      title: title || 'Untitled',
      published,
      thumbnailUrl: thumbnailUrl || null,
    });
  }
  return entries;
}

export function selectNewChannelEntries(
  entries: ChannelVideoEntry[],
  lastVideoId?: string | null,
  lastPublished?: string | null
): ChannelVideoEntry[] {
  if (!lastVideoId && !lastPublished) return [];

  if (lastVideoId) {
    const index = entries.findIndex((entry) => entry.videoId === lastVideoId);
    if (index !== -1) return entries.slice(0, index).reverse();
  }

  const lastTime = Date.parse(lastPublished || '');
  if (!Number.isFinite(lastTime)) return [];
  const newer = entries.filter((entry) => {
    const time = Date.parse(entry.published || '');
    return Number.isFinite(time) && time > lastTime;
  });
  return newer.reverse();
}

export async function fetchChannelEntries(channelId: string): Promise<ChannelVideoEntry[] | null> {
  const xml = await fetchChannelFeedXml(channelId);
  if (!xml) return null;
  return parseChannelFeedEntries(xml);
}

export async function fetchChannelFeedMeta(channelId: string): Promise<ChannelFeedMeta | null> {
  const xml = await fetchChannelFeedXml(channelId);
  if (!xml) return null;

  const titleMatch = xml.match(/<title>([\s\S]*?)<\/title>/i);
  const entries = parseChannelFeedEntries(xml);
  const latest = entries.length > 0 ? entries[0] : null;

  return {
    title: titleMatch ? decodeEntities(titleMatch[1]).trim() : undefined,
    latestVideoId: latest?.videoId ?? null,
    latestPublished: latest?.published || null,
    latestVideoTitle: latest?.title ?? null,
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
    latestVideoTitle: meta?.latestVideoTitle ?? null,
    feedAvailable: meta !== null,
  };
}
