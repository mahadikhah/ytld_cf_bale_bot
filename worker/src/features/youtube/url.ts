// worker/src/features/youtube/url.ts
// Pure helpers for recognizing YouTube video links in free-form text:
// watch, Shorts, Live, embed, youtu.be and youtube-nocookie links.

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_HOSTS = new Set(['youtube.com', 'youtu.be', 'youtube-nocookie.com']);

// Matches YouTube-ish URLs, with or without the scheme, anywhere in the text.
// The lookbehind keeps "youtube.com" from matching inside a larger hostname.
const CANDIDATE_URL_RE =
  /(?<![A-Za-z0-9.-])(?:https?:\/\/)?(?:[A-Za-z0-9-]+\.)*(?:youtube\.com|youtu\.be|youtube-nocookie\.com)\/[^\s<>"'`)\]]+/gi;

function normalizeHost(hostname: string): string {
  return hostname.toLowerCase().replace(/^(?:www|m|music)\./, '');
}

function parseCandidate(raw: string): URL | null {
  try {
    return new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
}

function idFromPath(pathname: string): string | null {
  const m = pathname.match(/^\/(?:shorts|embed|live|v)\/([A-Za-z0-9_-]{11})(?:\/|$)/i);
  return m ? m[1] : null;
}

function idFromYoutuBe(pathname: string): string | null {
  const m = pathname.match(/^\/([A-Za-z0-9_-]{11})(?:\/|$)/);
  return m ? m[1] : null;
}

function extractIdFromUrl(url: URL): string | null {
  const host = normalizeHost(url.hostname);
  if (!YOUTUBE_HOSTS.has(host)) return null;

  if (host === 'youtu.be') return idFromYoutuBe(url.pathname);

  const fromPath = idFromPath(url.pathname);
  if (fromPath) return fromPath;

  if (/^\/watch\/?$/i.test(url.pathname)) {
    const v = url.searchParams.get('v');
    return v && VIDEO_ID_RE.test(v) ? v : null;
  }

  return null;
}

/**
 * Extracts the video ID of the first YouTube video link found in `text`.
 * Supports youtube.com/watch?v=, /shorts/, /live/, /embed/, /v/, youtu.be
 * and youtube-nocookie.com/embed/, with optional scheme, www/m/music
 * subdomains, and any query parameters.
 */
export function extractYouTubeId(text: string): string | null {
  if (!text) return null;

  const candidates = text.match(CANDIDATE_URL_RE) ?? [];
  for (const raw of candidates) {
    const url = parseCandidate(raw.replace(/[.,;:!?]+$/, ''));
    if (!url) continue;
    const id = extractIdFromUrl(url);
    if (id) return id;
  }

  return null;
}
