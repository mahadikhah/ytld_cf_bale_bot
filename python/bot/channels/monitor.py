# python/bot/channels/monitor.py
# Daily YouTube channel monitor: read channels from Worker KV via HTTP,
# check each channel's RSS feed sequentially, notify only the admin on Bale.
import json
import logging
import os
import random
import subprocess
import sys
import time
from datetime import datetime, timezone

import requests

from ..messaging import BaleMessenger
from .feed import parse_feed, select_new_entries

logger = logging.getLogger(__name__)

BROWSER_USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36"
)
HTTP_TIMEOUT = 20
WORKER_TIMEOUT = 20
FEED_URL = "https://www.youtube.com/feeds/videos.xml"
FEED_FALLBACK_URL = "https://m.youtube.com/feeds/videos.xml"
REQUEST_HEADERS = {
    "User-Agent": BROWSER_USER_AGENT,
    "Accept": "application/atom+xml,application/xml;q=0.9,text/xml;q=0.8,*/*;q=0.5",
    "Accept-Language": "en-US,en;q=0.9",
    "Cache-Control": "no-cache",
    "Referer": "https://www.youtube.com/",
}
FETCH_ATTEMPTS = 4
RETRY_BASE_DELAY = 2.0
MAX_RETRY_DELAY = 30.0
CHANNEL_DELAY_SECONDS = 2.0
RETRYABLE_STATUSES = {403, 408, 429, 500, 502, 503, 504}
YTDLP_FALLBACK_TIMEOUT = 120
YTDLP_MAX_RESULTS = 15


def call_worker(worker_url, secret, path, payload=None):
    """POST to an internal Worker endpoint, authenticated by WORKER_SECRET."""
    body = {"secret": secret}
    if payload:
        body.update(payload)
    resp = requests.post(
        f"{worker_url.rstrip('/')}{path}",
        json=body,
        timeout=WORKER_TIMEOUT,
    )
    resp.raise_for_status()
    return resp.json()


def _retry_delay(attempt, response=None):
    """Exponential backoff with jitter, honoring Retry-After when provided."""
    if response is not None:
        retry_after = response.headers.get("Retry-After")
        if retry_after:
            try:
                return min(float(retry_after), MAX_RETRY_DELAY)
            except ValueError:
                pass
    return min(RETRY_BASE_DELAY * (2 ** attempt) + random.uniform(0, 1.0), MAX_RETRY_DELAY)


def _fetch_feed_from(url, channel_id):
    """Fetch a channel feed from one URL, retrying transient YouTube errors."""
    last_error = None
    for attempt in range(FETCH_ATTEMPTS):
        try:
            resp = requests.get(
                url,
                params={"channel_id": channel_id},
                headers=REQUEST_HEADERS,
                timeout=HTTP_TIMEOUT,
            )
        except requests.exceptions.RequestException as e:
            last_error = e
            if attempt + 1 < FETCH_ATTEMPTS:
                delay = _retry_delay(attempt)
                logger.warning(
                    "Feed request error for %s (attempt %d/%d): %s; retrying in %.1fs",
                    channel_id, attempt + 1, FETCH_ATTEMPTS, e, delay,
                )
                time.sleep(delay)
                continue
            break

        if resp.status_code == 200:
            return resp.text

        if resp.status_code in RETRYABLE_STATUSES:
            last_error = requests.exceptions.HTTPError(
                f"{resp.status_code} Server Error: {resp.reason} for url: {resp.url}",
                response=resp,
            )
            if attempt + 1 < FETCH_ATTEMPTS:
                delay = _retry_delay(attempt, resp)
                logger.warning(
                    "Feed request for %s got HTTP %d (attempt %d/%d); retrying in %.1fs",
                    channel_id, resp.status_code, attempt + 1, FETCH_ATTEMPTS, delay,
                )
                time.sleep(delay)
                continue
            break

        # Non-retryable status (e.g. 404): fail immediately.
        resp.raise_for_status()

    if last_error is not None:
        raise last_error
    raise requests.exceptions.RequestException(f"Failed to fetch feed for {channel_id}")


def fetch_feed(channel_id, worker_url=None, worker_secret=None):
    """Fetch the channel RSS feed, retrying 503/429/5xx and connection errors.

    If direct YouTube requests keep failing (for example, the GitHub Actions
    runner IP is being rate-limited), fall back to fetching the feed through
    the Worker's /channels/feed proxy.
    """
    try:
        return _fetch_feed_from(FEED_URL, channel_id)
    except requests.exceptions.RequestException as primary_error:
        response = getattr(primary_error, "response", None)
        if response is not None and response.status_code not in RETRYABLE_STATUSES:
            raise
        logger.warning(
            "Primary feed URL failed for %s (%s); trying fallback URL",
            channel_id, primary_error,
        )
        try:
            return _fetch_feed_from(FEED_FALLBACK_URL, channel_id)
        except requests.exceptions.RequestException:
            if worker_url and worker_secret:
                logger.warning(
                    "Direct feed fetch failed for %s; trying Worker proxy", channel_id
                )
                try:
                    data = call_worker(
                        worker_url,
                        worker_secret,
                        "/channels/feed",
                        {"channel_id": channel_id},
                    )
                    if isinstance(data, dict) and isinstance(data.get("xml"), str):
                        return data["xml"]
                except Exception as e:
                    logger.warning("Worker feed proxy failed for %s: %s", channel_id, e)
            raise primary_error


def _entry_from_ytdlp(data):
    video_id = data.get("id")
    if not isinstance(video_id, str) or not video_id:
        return None

    title = data.get("title") or "Untitled"
    thumbnail_url = None
    thumbnails = data.get("thumbnails")
    if isinstance(thumbnails, list):
        for thumb in reversed(thumbnails):
            if isinstance(thumb, dict) and thumb.get("url"):
                thumbnail_url = thumb["url"]
                break
    if not thumbnail_url and isinstance(data.get("thumbnail"), str):
        thumbnail_url = data["thumbnail"]

    published = ""
    timestamp = data.get("timestamp") or data.get("release_timestamp")
    if isinstance(timestamp, (int, float)):
        try:
            published = datetime.fromtimestamp(timestamp, tz=timezone.utc).isoformat()
        except (OverflowError, OSError, ValueError):
            published = ""
    elif isinstance(data.get("upload_date"), str) and len(data["upload_date"]) == 8:
        upload_date = data["upload_date"]
        published = (
            f"{upload_date[0:4]}-{upload_date[4:6]}-{upload_date[6:8]}T00:00:00+00:00"
        )

    return {
        "video_id": video_id,
        "title": title,
        "published": published,
        "thumbnail_url": thumbnail_url,
    }


def fetch_entries_via_ytdlp(channel_id, max_results=YTDLP_MAX_RESULTS):
    """Last-resort fallback: list recent channel videos with yt-dlp."""
    url = f"https://www.youtube.com/channel/{channel_id}/videos"
    cmd = [
        "yt-dlp",
        "--no-check-certificates",
        "--flat-playlist",
        "--playlist-end",
        str(max_results),
        "--dump-json",
        url,
    ]
    if os.path.exists("cookies.txt"):
        cmd[1:1] = ["--cookies", "cookies.txt"]

    try:
        result = subprocess.run(
            cmd, capture_output=True, text=True, timeout=YTDLP_FALLBACK_TIMEOUT
        )
    except FileNotFoundError:
        logger.warning("yt-dlp is not installed; skipping yt-dlp fallback")
        return None
    except subprocess.TimeoutExpired:
        logger.warning("yt-dlp fallback timed out for %s", channel_id)
        return None

    if result.returncode != 0:
        logger.warning(
            "yt-dlp fallback failed for %s: %s",
            channel_id,
            (result.stderr or "").strip()[:300],
        )
        return None

    entries = []
    seen = set()
    for line in result.stdout.splitlines():
        line = line.strip()
        if not line:
            continue
        try:
            data = json.loads(line)
        except json.JSONDecodeError:
            continue
        entry = _entry_from_ytdlp(data)
        if not entry or entry["video_id"] in seen:
            continue
        seen.add(entry["video_id"])
        entries.append(entry)

    if not entries:
        logger.warning("yt-dlp fallback returned no videos for %s", channel_id)
        return None
    return entries


def _bale_ok(response):
    return isinstance(response, dict) and bool(response.get("ok"))


def send_alert(bale, admin_chat_id, channel_title, entry):
    """Send one new-video alert to the admin; return True on success."""
    title = entry.get("title") or "Untitled"
    link = f"https://www.youtube.com/watch?v={entry['video_id']}"
    caption = f"📺 New video from {channel_title}\n{title}\nDownload: {link}"

    thumbnail = entry.get("thumbnail_url")
    if thumbnail:
        try:
            response = bale.api("sendPhoto", {
                "chat_id": admin_chat_id,
                "photo": thumbnail,
                "caption": caption,
            })
        except Exception as e:
            logger.warning("sendPhoto exception for %s: %s", entry["video_id"], e)
            response = None
        if _bale_ok(response):
            logger.info("Sent photo alert for %s", entry["video_id"])
            return True
        logger.warning("sendPhoto failed for %s; trying text fallback", entry["video_id"])

    try:
        response = bale.api("sendMessage", {
            "chat_id": admin_chat_id,
            "text": caption,
        })
    except Exception as e:
        logger.error("sendMessage exception for %s: %s", entry["video_id"], e)
        return False
    if _bale_ok(response):
        logger.info("Sent text alert for %s", entry["video_id"])
        return True
    logger.error("sendMessage failed for %s", entry["video_id"])
    return False


def check_channel(bale, admin_chat_id, worker_url, worker_secret, channel):
    """Check one channel and persist its state. Returns number of alerts sent."""
    channel_id = channel.get("id")
    if not isinstance(channel_id, str) or not channel_id:
        raise ValueError("channel has no valid id")

    try:
        feed_xml = fetch_feed(channel_id, worker_url, worker_secret)
        feed_title, entries = parse_feed(feed_xml)
    except Exception as feed_error:
        logger.warning(
            "All feed sources failed for %s (%s); trying yt-dlp fallback",
            channel_id, feed_error,
        )
        entries = fetch_entries_via_ytdlp(channel_id)
        if entries is None:
            raise feed_error
        feed_title = ""
    channel_title = channel.get("title") or feed_title or channel_id

    last_video_id = channel.get("lastVideoId")
    last_published = channel.get("lastPublished")
    if not last_video_id and not last_published:
        new_entries = []
        logger.info("Baseline for %s (%s): %d entry(ies), no alerts", channel_title, channel_id, len(entries))
    else:
        new_entries = select_new_entries(entries, last_video_id, last_published)

    for entry in new_entries:
        if not send_alert(bale, admin_chat_id, channel_title, entry):
            raise RuntimeError(f"Failed to send alert for video {entry['video_id']}")

    update = {"id": channel_id}
    if entries:
        newest = entries[0]
        update["lastVideoId"] = newest["video_id"]
        if newest.get("published"):
            update["lastPublished"] = newest["published"]

    call_worker(worker_url, worker_secret, "/channels/state", {"updates": [update]})
    logger.info(
        "Checked %s (%s): %d new video(s) sent",
        channel_title,
        channel_id,
        len(new_entries),
    )
    return len(new_entries)


def main():
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s - %(levelname)s - %(message)s",
    )

    worker_url = os.environ.get("WORKER_URL", "").strip()
    worker_secret = os.environ.get("WORKER_SECRET", "").strip()
    bale_token = os.environ.get("BALE_BOT_TOKEN", "").strip()
    admin_chat_raw = os.environ.get("ADMIN_CHAT_ID", "").strip()

    if not all([worker_url, worker_secret, bale_token, admin_chat_raw]):
        logger.error(
            "Missing required env vars: WORKER_URL, WORKER_SECRET, BALE_BOT_TOKEN, ADMIN_CHAT_ID"
        )
        sys.exit(1)

    try:
        admin_chat_id = int(admin_chat_raw)
    except ValueError:
        logger.error("ADMIN_CHAT_ID must be a numeric Bale chat ID")
        sys.exit(1)

    try:
        snapshot = call_worker(worker_url, worker_secret, "/channels/snapshot")
    except Exception as e:
        logger.exception("Failed to load channels from Worker: %s", e)
        sys.exit(1)

    channels = snapshot.get("channels") if isinstance(snapshot, dict) else None
    if not isinstance(channels, list):
        logger.error("Worker snapshot did not contain a channels list")
        sys.exit(1)

    if not channels:
        logger.info("No channels configured; nothing to check.")
        return

    bale = BaleMessenger(bale_token, admin_chat_id)
    notified = 0
    failures = 0

    for index, channel in enumerate(channels):
        if index > 0:
            # Space out feed requests so YouTube does not rate-limit the runner.
            time.sleep(CHANNEL_DELAY_SECONDS + random.uniform(0, 1.0))
        if not isinstance(channel, dict):
            failures += 1
            logger.error("Skipping invalid channel record: %r", channel)
            continue
        try:
            notified += check_channel(
                bale, admin_chat_id, worker_url, worker_secret, channel
            )
        except Exception as e:
            failures += 1
            logger.exception("Channel check failed for %s: %s", channel.get("id"), e)

    logger.info(
        "Done: checked %d channel(s), sent %d new video(s), failed %d channel(s).",
        len(channels),
        notified,
        failures,
    )
    if failures:
        sys.exit(1)


if __name__ == "__main__":
    main()
