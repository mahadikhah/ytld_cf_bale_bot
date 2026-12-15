# python/bot/runner.py
import logging
import os
import shutil
import sys
from pathlib import Path

import requests

from .actions.batch_music import run_batch_music
from .actions.download import run_download
from .actions.formats import run_formats
from .actions.instagram import run_instagram
from .actions.music import run_music_download, run_music_search
from .config import ACTION, CHAT_ID, TEMP_DIR
from .context import ActionContext
from .messaging import send_message

logger = logging.getLogger(__name__)

ACTIONS = {
    "formats": run_formats,
    "download": run_download,
    "music_search": run_music_search,
    "music_download": run_music_download,
    "batch_music": run_batch_music,
    "instagram": run_instagram,
}


def configure_logging():
    logging.basicConfig(
        level=logging.INFO,
        format='%(asctime)s - %(levelname)s - %(message)s',
        handlers=[
            logging.FileHandler("bot.log"),
            logging.StreamHandler(sys.stdout)
        ]
    )


def cleanup():
    if os.path.exists(TEMP_DIR):
        for f in Path(TEMP_DIR).glob("*"):
            f.unlink()
        os.rmdir(TEMP_DIR)


def main():
    configure_logging()
    logger.info(f"Action: {ACTION} for chat {CHAT_ID}")
    ctx = ActionContext()
    error_occurred = False
    try:
        handler = ACTIONS.get(ACTION)
        if handler:
            handler(ctx)
    except Exception as e:
        error_occurred = True
        logger.exception("Action failed")
        send_message(f"⚠️ Error: {str(e)[:200]}")
        if ctx.out_file and os.path.exists(ctx.out_file):
            logger.info(f"Saving failed file as artifact: {ctx.out_file}")
            os.makedirs("artifacts", exist_ok=True)
            os.rename(ctx.out_file, f"artifacts/{os.path.basename(ctx.out_file)}")
    finally:
        if ctx.out_file and os.path.exists(ctx.out_file):
            os.remove(ctx.out_file)
        cleanup()
        if os.path.exists("temp_music_batch"):
            shutil.rmtree("temp_music_batch", ignore_errors=True)
        if os.path.exists("temp_instagram"):
            shutil.rmtree("temp_instagram", ignore_errors=True)
        worker_url = os.environ.get("WORKER_URL")
        worker_secret = os.environ.get("WORKER_SECRET")
        if worker_url and worker_secret and ACTION in ("download", "music_download", "batch_music", "instagram"):
            try:
                requests.post(
                    f"{worker_url}/github/done",
                    json={"secret": worker_secret, "chat_id": str(CHAT_ID)},
                    timeout=5
                )
                logger.info("Successfully unlocked user queue on Cloudflare Worker.")
            except Exception as e:
                logger.error(f"Failed to unlock user queue: {e}")
        if error_occurred:
            sys.exit(1)
