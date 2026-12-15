// worker/src/features/web-search.ts
// ======================================
//  WEB SEARCH – Multi-Layered Fallback System
// ======================================
import { escapeMarkdown } from '../lib/markdown';

const BROWSER_USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36";

// Strategy 1: DuckDuckGo HTML POST (Bypasses Cloudflare block easily)
async function tryDuckDuckGoHTMLPost(query: string): Promise<string | null> {
    try {
      const resp = await fetch("https://html.duckduckgo.com/html/", {
        method: "POST",
        headers: {
          "User-Agent": BROWSER_USER_AGENT,
          "Content-Type": "application/x-www-form-urlencoded"
        },
        body: `q=${encodeURIComponent(query)}&b=`
      });
      const html = await resp.text();

      const regex = /<h2 class="result__title">\s*<a[^>]*href="([^"]+)"[^>]*>(.*?)<\/a>/gi;
      let match;
      const results: {title: string, url: string}[] = [];

      while ((match = regex.exec(html)) !== null) {
        let link = match[1];
        // Decode DDG secure redirects
        if (link.includes("uddg=")) {
          const urlMatch = link.match(/uddg=([^&]+)/);
          if (urlMatch) link = decodeURIComponent(urlMatch[1]);
        } else if (link.startsWith("//")) {
           link = "https:" + link;
        }

        const title = match[2].replace(/<[^>]+>/g, "").replace(/&[a-z]+;/g, "").trim();
        results.push({ title, url: link });
        if (results.length >= 6) break;
      }

      if (results.length > 0) {
        let output = "*Web results (DuckDuckGo):*\n\n";
        results.forEach(r => { output += `🌐 [${escapeMarkdown(r.title)}](${r.url})\n\n`; });
        return output;
      }
    } catch(e) {
      console.log("DDG HTML POST error:", e);
    }
    return null;
}

// Strategy 2: Bing Scraper (Very lenient towards Workers)
async function tryBingSearch(query: string): Promise<string | null> {
    try {
      const resp = await fetch(`https://www.bing.com/search?q=${encodeURIComponent(query)}`, {
        headers: { "User-Agent": BROWSER_USER_AGENT }
      });
      const html = await resp.text();

      const regex = /<h2><a href="([^"]+)"[^>]*>(.*?)<\/a><\/h2>/gi;
      let match;
      const results: {title: string, url: string}[] = [];

      while ((match = regex.exec(html)) !== null) {
        const link = match[1];
        // Filter out internal Microsoft UI links
        if (link.startsWith("http") && !link.includes("microsoft.com")) {
          const title = match[2].replace(/<[^>]+>/g, "").replace(/&[a-z]+;/g, "").trim();
          results.push({ title, url: link });
          if (results.length >= 6) break;
        }
      }

      if (results.length > 0) {
        let output = "*Web results (Bing):*\n\n";
        results.forEach(r => { output += `🌐 [${escapeMarkdown(r.title)}](${r.url})\n\n`; });
        return output;
      }
    } catch (e) {
      console.log("Bing Scraper error:", e);
    }
    return null;
}

// Strategy 3: SearXNG Array (Updated List)
const SEARX_INSTANCES = [
  "https://searx.be",
  "https://search.sapti.me",
  "https://searx.work",
  "https://paulgo.io",
  "https://search.mdosch.de",
];

async function trySearXNG(query: string): Promise<string | null> {
  for (const base of SEARX_INSTANCES) {
    try {
      const url = `${base}/search?q=${encodeURIComponent(query)}&format=json`;
      const resp = await fetch(url, {
        headers: { "User-Agent": BROWSER_USER_AGENT },
      });
      if (!resp.ok) continue;

      const contentType = resp.headers.get("content-type") || "";
      if (!contentType.includes("application/json")) continue;

      const json: any = await resp.json();
      const results = json.results ?? [];

      if (results.length > 0) {
        let output = "*Web results (SearXNG):*\n\n";
        let count = 0;
        for (const r of results) {
          if (!r.url || !r.title) continue;
          output += `🌐 [${escapeMarkdown(r.title)}](${r.url})\n\n`;
          count++;
          if (count >= 6) break;
        }
        return output;
      }
    } catch (e) {
      // Instance failed, move to next
    }
  }
  return null;
}

// ----------------------------------------------------
// Main Web Search Exporter
// ----------------------------------------------------
export async function searchWeb(query: string): Promise<string> {

  // 1. Try DuckDuckGo Post (High Success Rate)
  const ddgResult = await tryDuckDuckGoHTMLPost(query);
  if (ddgResult) return ddgResult;

  // 2. Try Bing (High Success Rate)
  const bingResult = await tryBingSearch(query);
  if (bingResult) return bingResult;

  // 3. Try SearXNG Public rotation
  const searxResult = await trySearXNG(query);
  if (searxResult) return searxResult;

  return "⚠️ No web results found. The search engines might be temporarily blocking our requests.";
}
