# python/bot/channels/feed.py
# Parse YouTube channel RSS feeds and determine which uploads are new.
import xml.etree.ElementTree as ET
from datetime import datetime, timezone

ATOM = "{http://www.w3.org/2005/Atom}"
YT = "{http://www.youtube.com/xml/schemas/2015}"
MEDIA = "{http://search.yahoo.com/mrss/}"


def parse_published(value):
    """Parse an ISO-8601 timestamp into an aware UTC datetime (or None)."""
    if not value:
        return None
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def parse_feed(xml_text):
    """Return (channel_title, entries) from a YouTube Atom feed.

    Entries keep the feed order (newest first) and are deduplicated by video ID.
    """
    root = ET.fromstring(xml_text)

    title_el = root.find(f"{ATOM}title")
    channel_title = (title_el.text or "").strip() if title_el is not None else ""

    entries = []
    seen = set()
    for entry in root.findall(f"{ATOM}entry"):
        video_id_el = entry.find(f"{YT}videoId")
        if video_id_el is None or not (video_id_el.text or "").strip():
            continue
        video_id = video_id_el.text.strip()
        if video_id in seen:
            continue
        seen.add(video_id)

        entry_title_el = entry.find(f"{ATOM}title")
        title = (entry_title_el.text or "").strip() if entry_title_el is not None else "Untitled"
        published_el = entry.find(f"{ATOM}published")
        published = (published_el.text or "").strip() if published_el is not None else ""

        thumbnail_el = entry.find(f".//{MEDIA}thumbnail")
        thumbnail_url = None
        if thumbnail_el is not None:
            raw = (thumbnail_el.get("url") or "").strip()
            thumbnail_url = raw or None

        entries.append({
            "video_id": video_id,
            "title": title,
            "published": published,
            "thumbnail_url": thumbnail_url,
        })

    return channel_title, entries


def select_new_entries(entries, last_video_id=None, last_published=None):
    """Return new entries oldest-first.

    - No saved state at all means an initial baseline: return [].
    - If the saved last video is still in the feed, everything before it is new.
    - Otherwise fall back to comparing published timestamps.
    """
    if not last_video_id and not last_published:
        return []

    if last_video_id:
        ids = [entry["video_id"] for entry in entries]
        if last_video_id in ids:
            return list(reversed(entries[:ids.index(last_video_id)]))

    last_dt = parse_published(last_published)
    if last_dt is None:
        return []

    newer = []
    for entry in entries:
        published_dt = parse_published(entry.get("published", ""))
        if published_dt is not None and published_dt > last_dt:
            newer.append(entry)
    return list(reversed(newer))
