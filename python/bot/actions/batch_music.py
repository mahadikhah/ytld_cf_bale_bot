# python/bot/actions/batch_music.py
import logging
import os
import shutil
import subprocess
import time
from pathlib import Path

import requests

from ..config import CHAT_ID, ENABLE_S3, MUSIC_QUERY
from ..context import ActionContext
from ..media import search_first_song
from ..messaging import send_message, split_and_send
from ..s3 import upload_to_s3

logger = logging.getLogger(__name__)


def run_batch_music(ctx: ActionContext):
    if not MUSIC_QUERY:
        raise ValueError("No song list provided")
    lines = [l.strip() for l in MUSIC_QUERY.split('\n') if l.strip()]
    if not lines:
        send_message("❌ Empty list.")
        return
    if len(lines) > 10:
        send_message("⚠️ Maximum 10 songs at a time.")
        return
    send_message(f"📦 Processing {len(lines)} song(s):\n" + "\n".join(f"• {l}" for l in lines))
    temp_dir = "temp_music_batch"
    os.makedirs(temp_dir, exist_ok=True)
    success_count = 0
    fail_count = 0
    consecutive_fails = 0
    batch_aborted = False
    for idx, query in enumerate(lines, 1):
        url = search_first_song(query)
        if not url:
            logger.warning(f"Skipping '{query}' – no result found")
            fail_count += 1
            continue
        # Download with clean name (no leading number)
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
            "-o", os.path.join(temp_dir, "%(title).45s.%(ext)s"),
            url
        ]
        try:
            subprocess.run(cmd, check=True, capture_output=True, text=True)
            # Find the newly downloaded file
            mp3_files = list(Path(temp_dir).glob("*.mp3"))
            if not mp3_files:
                fail_count += 1
                consecutive_fails += 1
                if consecutive_fails >= 2:
                    batch_aborted = True
                    break
                continue
            # Get the last created file (just in case there are leftovers)
            out_file = str(max(mp3_files, key=os.path.getctime))
            ctx.out_file = out_file
            if os.path.getsize(out_file) == 0:
                fail_count += 1
                consecutive_fails += 1
                if consecutive_fails >= 2:
                    batch_aborted = True
                    break
                continue
            # Send a descriptive message before the file
            song_title = Path(out_file).stem
            send_message(f"🎵 {idx}/{len(lines)}: {song_title}")
            file_size = os.path.getsize(out_file)
            logger.info(f"Uploading {song_title} ({file_size//1024//1024} MB)")
            try:
                split_and_send(out_file, song_title)
                success_count += 1
                consecutive_fails = 0   # reset on success
            except Exception as e:
                logger.error(f"Upload failed for '{song_title}': {e}")
                fail_count += 1
                consecutive_fails += 1
                # Try S3 fallback if enabled
                if ENABLE_S3:
                    url_s3 = upload_to_s3(out_file, song_title)
                    if url_s3:
                        send_message(f"☁️ *{song_title}* → [Download]({url_s3})")
                        success_count += 1
                        consecutive_fails = 0   # S3 success counts as success
                    else:
                        # S3 also failed
                        if consecutive_fails >= 2:
                            batch_aborted = True
                            break
                else:
                    if consecutive_fails >= 2:
                        batch_aborted = True
                        break
            # Clean up this file before next download
            if os.path.exists(out_file):
                os.remove(out_file)
        except Exception as e:
            logger.error(f"Download failed for '{query}': {e}")
            fail_count += 1
            consecutive_fails += 1
            if consecutive_fails >= 2:
                batch_aborted = True
                break
        time.sleep(1)

    if batch_aborted:
        send_message("⚠️ Bale seems unstable. Two songs failed to upload. Stopping batch.")
        # Unlock queue immediately
        worker_url = os.environ.get("WORKER_URL")
        worker_secret = os.environ.get("WORKER_SECRET")
        if worker_url and worker_secret:
            try:
                requests.post(
                    f"{worker_url}/github/done",
                    json={"secret": worker_secret, "chat_id": str(CHAT_ID)},
                    timeout=5
                )
                logger.info("Queue unlocked early due to batch abort.")
            except Exception as unlock_err:
                logger.error(f"Failed to unlock queue: {unlock_err}")
    else:
        result_msg = f"✅ Batch complete! Downloaded: {success_count}"
        if fail_count > 0:
            result_msg += f", Failed: {fail_count}"
        send_message(result_msg)
    shutil.rmtree(temp_dir, ignore_errors=True)
