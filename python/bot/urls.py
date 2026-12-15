# python/bot/urls.py
import re
from urllib.parse import parse_qs, urlparse


def normalize_youtube_url(url):
    """Return a canonical watch URL for YouTube video links (watch, Shorts, Live,
    embed, youtu.be). Anything unrecognized is returned unchanged.
    """
    if not url:
        return url

    try:
        parsed = urlparse(url if "://" in url else f"https://{url}")
    except ValueError:
        return url

    host = re.sub(r"^(?:www|m|music)\.", "", (parsed.hostname or "").lower())
    if host not in ("youtube.com", "youtu.be", "youtube-nocookie.com"):
        return url

    video_id = None
    if host == "youtu.be":
        m = re.match(r"^/([A-Za-z0-9_-]{11})(?:/|$)", parsed.path)
        if m:
            video_id = m.group(1)
    else:
        m = re.match(r"^/(?:shorts|embed|live|v)/([A-Za-z0-9_-]{11})(?:/|$)", parsed.path, re.IGNORECASE)
        if m:
            video_id = m.group(1)
        elif parsed.path.lower() in ("/watch", "/watch/"):
            candidate = (parse_qs(parsed.query).get("v") or [""])[0]
            if re.fullmatch(r"[A-Za-z0-9_-]{11}", candidate):
                video_id = candidate

    if video_id:
        return f"https://www.youtube.com/watch?v={video_id}"
    return url
