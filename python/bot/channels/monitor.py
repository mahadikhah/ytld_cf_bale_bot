# python/bot/channels/monitor.py
# Daily YouTube channel monitor: read channels from Worker KV via HTTP,
# check each channel's RSS feed sequentially, notify only the admin on Bale.
import logging
import os
import sys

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


def fetch_feed(channel_id):
    resp = requests.get(
        FEED_URL,
        params={"channel_id": channel_id},
        headers={"User-Agent": BROWSER_USER_AGENT},
        timeout=HTTP_TIMEOUT,
    )
    resp.raise_for_status()
    return resp.text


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

    feed_xml = fetch_feed(channel_id)
    feed_title, entries = parse_feed(feed_xml)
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

    for channel in channels:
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
