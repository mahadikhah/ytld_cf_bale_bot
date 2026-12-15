# python/bot/actions/music.py
import json
import logging
import os
import subprocess
from pathlib import Path
from urllib.parse import quote

from ..config import DELIVERY_METHOD, ENABLE_S3, MUSIC_QUERY, TEMP_DIR, VIDEO_URL
from ..context import ActionContext
from ..messaging import send_message, split_and_send
from ..s3 import upload_to_s3

logger = logging.getLogger(__name__)


def run_music_search(ctx: ActionContext):
    if not MUSIC_QUERY:
        send_message("❌ No search query provided.")
        return
    send_message(f"🔎 Searching YouTube Music for: *{MUSIC_QUERY}*")
    cmd = [
        "yt-dlp",
        "--cookies", "cookies.txt",
        "--remote-components", "ejs:github",
        "--no-check-certificates",
        "--dump-json",
        f"ytsearch5:{MUSIC_QUERY}"
    ]
    result = subprocess.run(cmd, capture_output=True, text=True)
    if result.returncode != 0:
        logger.error(f"Music search failed: {result.stderr}")
        send_message("❌ Search failed. Please try again.")
        return
    songs = []
    for line in result.stdout.strip().split('\n'):
        if not line:
            continue
        try:
            data = json.loads(line)
        except:
            continue
        title = data.get("title", "Unknown")
        uploader = data.get("uploader", "Unknown artist")
        duration = data.get("duration", 0) or 0
        url = data.get("webpage_url") or data.get("url")
        if not url:
            continue
        songs.append({
            "title": title,
            "uploader": uploader,
            "duration": duration,
            "url": url,
        })
    if not songs:
        send_message("❌ No songs found.")
        return
    buttons, row = [], []
    for s in songs:
        dur_str = f"{s['duration']//60}:{s['duration']%60:02d}" if s['duration'] else "?"
        cb = f"music|{quote(s['url'], safe='')}"
        label = f"{s['title'][:30]} – {s['uploader'][:15]} ({dur_str})"
        row.append({"text": label, "callback_data": cb})
        if len(row) == 1:
            buttons.append(row)
            row = []
    if row:
        buttons.append(row)
    send_message("🎵 *Search results:*", {"inline_keyboard": buttons})


def run_music_download(ctx: ActionContext):
    if not VIDEO_URL:
        raise ValueError("Missing video_url (song URL)")
    send_message("⏳ Downloading and converting to MP3 (with album art & metadata)…")
    # Download with full metadata and embedded thumbnail
    cmd = [
        "yt-dlp",
        "--cookies", "cookies.txt",
        "--remote-components", "ejs:github",
        "--no-check-certificates",
        "-f", "bestaudio",
        "--extract-audio",
        "--audio-format", "mp3",
        "--embed-thumbnail",
        "--embed-metadata",
        "--embed-subs",
        "--convert-subs", "lrc",
        "-o", os.path.join(TEMP_DIR, "%(title).45s.%(ext)s"),  # clean name, no number
        VIDEO_URL
    ]
    subprocess.run(cmd, check=True, capture_output=True, text=True)
    # Find the downloaded file (name based on title)
    files = list(Path(TEMP_DIR).glob("*.mp3"))
    if not files:
        raise Exception("No MP3 file was created")
    out_file = str(files[0])
    ctx.out_file = out_file
    file_size = os.path.getsize(out_file)

    delivery_method = DELIVERY_METHOD
    if delivery_method == "s3" and not ENABLE_S3:
        logger.info("S3 disabled – falling back to Bale")
        delivery_method = "bale"

    # Send a message about the song (we can extract title from path)
    song_name = Path(out_file).stem
    send_message(f"🎵 {song_name}")

    if delivery_method == "s3":
        url = upload_to_s3(out_file, song_name)
        if url:
            send_message(f"✅ *Download link (valid 2 h):*\n{url}")
        else:
            send_message("❌ Cloud upload failed.")
    else:
        try:
            split_and_send(out_file, song_name)
            send_message("✅ Downloaded!")
        except Exception as e:
            logger.exception("Bale upload failed")
            if ENABLE_S3:
                send_message("⚠️ Bale upload failed. Trying cloud…")
                url = upload_to_s3(out_file, song_name)
                if url:
                    send_message(f"✅ *Download link:*\n{url}")
                else:
                    send_message("❌ All upload methods failed.")
            else:
                send_message("❌ Bale upload failed and S3 is not enabled.")
