# python/bot/config.py
import os

from .urls import normalize_youtube_url

TOKEN = os.environ.get("BALE_BOT_TOKEN", "YOUR_TOKEN_HERE")
BASE_URL = f"https://tapi.bale.ai/bot{TOKEN}"
ACTION = os.environ.get("ACTION", "formats")
CHAT_ID = int(os.environ.get("CHAT_ID", "0"))
VIDEO_URL = normalize_youtube_url(os.environ.get("VIDEO_URL", ""))
FORMAT_ID = os.environ.get("FORMAT_ID", "")
DELIVERY_METHOD = os.environ.get("DELIVERY_METHOD", "bale")
ENABLE_S3 = os.environ.get("ENABLE_S3", "false").lower() == "true"
MUSIC_QUERY = os.environ.get("QUERY", "")   # for music search & batch
STARTING_S3_ACCOUNT_NUMBER = int(os.environ.get("STARTING_S3_ACCOUNT_NUMBER", 1))

TEMP_DIR = "temp_videos"
MAX_FILE_SIZE = 15 * 1024 * 1024   # 15 MB chunks (safe under Bale's 20 MB limit)
