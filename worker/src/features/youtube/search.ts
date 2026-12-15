// worker/src/features/youtube/search.ts
// ======================================
//  YOUTUBE SEARCH – NO API KEYS
// ======================================
import { escapeMarkdown } from '../../lib/markdown';

const YT_MAX_RESULTS = 20;
const BROWSER_USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36";

// ---------------- Types ----------------
export interface YtResult {
  title: string;
  videoId: string;
  duration: string;
  published: string;
  thumb: string;
  channel: string;
}

export interface YtPage {
  results: YtResult[];
  nextToken: string | null;
}

// ============================================
//  fetchYtPage – using Internal Innertube API
// ============================================
export async function fetchYtPage(
  query: string,
  filter: "relevance" | "date",
  continuationToken?: string
): Promise<YtPage> {
  const url = "https://www.youtube.com/youtubei/v1/search?prettyPrint=false";

  // YouTube Web Client Context
  const body: any = {
    context: {
      client: {
        clientName: "WEB",
        clientVersion: "2.20240105.01.00",
        hl: "en",
        gl: "US"
      }
    }
  };

  // Configure payload for Initial Query vs Pagination Continuation
  if (continuationToken) {
    body.continuation = continuationToken;
  } else {
    body.query = query;
    if (filter === "date") {
      body.params = "CAI%3D"; // Standard Innertube base64 filter param for "Upload Date"
    }
  }

  try {
    const resp = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": BROWSER_USER_AGENT
      },
      body: JSON.stringify(body)
    });

    if (!resp.ok) {
        console.error("YouTube API failed with status:", resp.status);
        return { results: [], nextToken: null };
    }

    const data = await resp.json() as any;
    let items: any[] = [];
    let nextToken: string | null = null;

    // ----- Extract Continuation JSON properly -----
    if (continuationToken) {
      const actions = data.onResponseReceivedCommands || [];
      for (const action of actions) {
        const contItems = action.appendContinuationItemsAction?.continuationItems || [];
        for (const item of contItems) {
            // Find Video Results
            if (item.itemSectionRenderer?.contents) {
                items.push(...item.itemSectionRenderer.contents);
                const token = item.itemSectionRenderer.continuations?.[0]?.nextContinuationData?.continuation;
                if (token) nextToken = token;
            }
            // Find Pagination Token
            else if (item.continuationItemRenderer?.continuationEndpoint?.continuationCommand?.token) {
                nextToken = item.continuationItemRenderer.continuationEndpoint.continuationCommand.token;
            }
        }
      }
    } else {
    // ----- Extract Initial Page JSON properly -----
      const primary = data.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer;
      if (primary) {
        for (const content of primary.contents || []) {
          if (content.itemSectionRenderer?.contents) {
            items.push(...content.itemSectionRenderer.contents);
          }
        }
        nextToken = primary.continuations?.[0]?.nextContinuationData?.continuation || null;
      }
    }

    // ----- Build Results -----
    const results: YtResult[] = [];
    for (const item of items) {
      const vr = item.videoRenderer;
      if (!vr || !vr.videoId) continue;

      const videoId = vr.videoId;
      const titleRaw = vr.title?.runs?.[0]?.text || "Untitled";

      let duration = "";
      if (vr.lengthText?.simpleText) {
        duration = vr.lengthText.simpleText;
      } else if (vr.lengthText?.accessibility?.accessibilityData?.label) {
        duration = vr.lengthText.accessibility.accessibilityData.label.replace(/^.*?: /, "").trim();
      }

      let published = vr.publishedTimeText?.simpleText || "";
      let channel = vr.ownerText?.runs?.[0]?.text || vr.shortBylineText?.runs?.[0]?.text || "";

      const thumbs = vr.thumbnail?.thumbnails;
      const thumb = (thumbs && thumbs.length > 0) ? thumbs[thumbs.length - 1].url : `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

      results.push({
        title: titleRaw,
        videoId,
        duration,
        published,
        thumb,
        channel,
      });

      if (results.length >= YT_MAX_RESULTS) break;
    }

    return { results, nextToken };
  } catch (error) {
    console.error("fetchYtPage error:", error);
    return { results: [], nextToken: null };
  }
}

// ============================================
//  buildYtMessage
// ============================================
export function buildYtMessage(page: YtPage): { text: string; keyboard: any[][] } {
  let text = "🎬 *YouTube results:*\n\n";
  const keyboard: any[][] = [];

  if (page.results.length === 0) {
    text = "⚠️ No more video results found.";
    return { text, keyboard };
  }

  page.results.forEach((r, i) => {
    const idx = i + 1;
    const title = escapeMarkdown(r.title);
    const details: string[] = [];
    if (r.channel) details.push(`👤 ${escapeMarkdown(r.channel)}`);
    if (r.published) details.push(`📅 ${r.published}`);
    if (r.duration) details.push(`⏱ ${r.duration}`);

    text += `${idx}\\. *${title}*\n`;
    if (details.length) text += `_${details.join(" | ")}_\n`;
    text += "\n";

    keyboard.push([
      { text: `▶️ ${idx}. Download`, callback_data: `ytdl|${r.videoId}` },
      { text: `🖼️ Thumb`, callback_data: `thumb|${r.videoId}` },
    ]);
  });

  if (page.nextToken) {
    keyboard.push([{ text: "Next Page ➡️", callback_data: `yt_next|${page.nextToken}` }]);
  }

  return { text, keyboard };
}

export async function searchYouTube(
  query: string,
  filter: "relevance" | "date" = "relevance",
  nextToken?: string
): Promise<YtPage> {
  return fetchYtPage(query, filter, nextToken);
}
