// worker/src/features/instagram.ts

export function extractInstagramUrl(text: string): string | null {
  const patterns = [
    /https?:\/\/(www\.)?instagram\.com\/(p|reel|tv|stories)\/[a-zA-Z0-9_\-]+/i,
    /https?:\/\/instagram\.com\/[a-zA-Z0-9_\-]+\/(p|reel|tv|stories)\/[a-zA-Z0-9_\-]+/i
  ];
  for (const p of patterns) {
    const m = text.match(p);
    if (m) return m[0];
  }
  return null;
}
