# python/bot/actions/download.py
import logging
import os
from pathlib import Path

from ..config import DELIVERY_METHOD, ENABLE_S3, FORMAT_ID, TEMP_DIR, VIDEO_URL
from ..context import ActionContext
from ..media import download_video, get_clean_title
from ..messaging import send_document, send_message, split_and_send
from ..s3 import upload_to_s3

logger = logging.getLogger(__name__)


def run_download(ctx: ActionContext):
    if not FORMAT_ID:
        raise ValueError("Missing format_id")
    send_message("⏳ Fetching video details and starting download...")
    clean_title = get_clean_title(VIDEO_URL)
    base_name = f"{clean_title}_{FORMAT_ID}"
    out_file = os.path.join(TEMP_DIR, f"{base_name}.mp4")
    ctx.out_file = out_file
    os.makedirs(TEMP_DIR, exist_ok=True)
    download_video(VIDEO_URL, FORMAT_ID, out_file)
    file_size = os.path.getsize(out_file)

    # Find subtitle files (downloaded alongside the video)
    srt_files = list(Path(TEMP_DIR).glob("*.srt"))

    delivery_method = DELIVERY_METHOD
    if delivery_method == "s3" and not ENABLE_S3:
        logger.info("S3 disabled – falling back to Bale")
        delivery_method = "bale"

    if delivery_method == "s3":
        send_message("☁️ Uploading video to cloud and generating download link...")
        video_url_s3 = upload_to_s3(out_file, base_name)

        # Upload subtitles too
        srt_links = []
        for srt in srt_files:
            srt_name = srt.stem  # e.g. "video.en"
            srt_url = upload_to_s3(str(srt), srt_name)
            if srt_url:
                srt_links.append((srt.name, srt_url))

        if video_url_s3:
            msg = f"✅ *Video download link (valid 2 hours):*\n{video_url_s3}\n"
            if srt_links:
                msg += "\n📝 *Subtitle links (valid 2 hours):*\n"
                for name, url in srt_links:
                    msg += f"• {name}: {url}\n"
            send_message(msg)
        else:
            send_message("❌ Cloud upload failed. Please try again later.")
    else:
        try:
            send_message(f"📤 Uploading **{clean_title}** ({file_size//1024//1024} MB) as a multi-part zip...")
            split_and_send(out_file, base_name)
            send_message(
                "✅ Download complete!\n\n"
                "**How to open your video:**\n"
                "1. Download all the parts (`.z01`, `.z02`... and `.zip`) into the *same folder*.\n"
                "2. Open/Extract ONLY the final `.zip` file.\n"
                "3. Your system will automatically pull the pieces together to rebuild the full `.mp4` video."
            )

            # Send subtitle files as Bale documents
            if srt_files:
                send_message(f"📝 Found {len(srt_files)} subtitle file(s). Sending…")
                for srt in srt_files:
                    logger.info(f"Sending subtitle: {srt.name}")
                    send_document(str(srt))
                send_message("✅ Subtitles sent!")
        except Exception as e:
            logger.exception("Bale upload failed")
            if ENABLE_S3:
                send_message("⚠️ Bale upload failed. Trying cloud upload instead...")
                video_url_s3 = upload_to_s3(out_file, base_name)
                srt_links = []
                for srt in srt_files:
                    srt_url = upload_to_s3(str(srt), srt.stem)
                    if srt_url:
                        srt_links.append((srt.name, srt_url))

                if video_url_s3:
                    msg = f"✅ *Video download link (valid 2 hours):*\n{video_url_s3}\n"
                    if srt_links:
                        msg += "\n📝 *Subtitle links (valid 2 hours):*\n"
                        for name, url in srt_links:
                            msg += f"• {name}: {url}\n"
                    send_message(msg)
                else:
                    send_message("❌ All upload methods failed. Sorry!")
            else:
                send_message("❌ Bale upload failed and S3 is not enabled. Sorry!")
