# python/bot/messaging.py
# Bale/Telegram messaging helpers used by the bot_action and Telegram transfer jobs.
import json
import logging
import os
import re
import subprocess
import time

import requests

logger = logging.getLogger(__name__)


def send_message(text, reply_markup=None):
    from .config import BASE_URL, CHAT_ID
    url = f"{BASE_URL}/sendMessage"
    payload = {"chat_id": CHAT_ID, "text": text, "parse_mode": "Markdown"}
    if reply_markup:
        payload["reply_markup"] = json.dumps(reply_markup)
    try:
        r = requests.post(url, json=payload, timeout=10)
        if not r.ok:
            logger.error(f"Send message failed: {r.status_code} {r.text}")
    except Exception as e:
        logger.error(f"Send message exception: {e}")


def send_document(file_path):
    from .config import BASE_URL, CHAT_ID
    url = f"{BASE_URL}/sendDocument"
    try:
        with open(file_path, "rb") as f:
            files = {"document": (os.path.basename(file_path), f)}
            data = {"chat_id": CHAT_ID}
            r = requests.post(url, data=data, files=files, timeout=120)
            if r.ok:
                logger.info(f"Document sent: {file_path} ({os.path.getsize(file_path)//1024//1024} MB)")
                return True
            else:
                logger.error(f"sendDocument failed: {r.status_code} {r.text[:300]}")
                return False
    except Exception as e:
        logger.error(f"sendDocument exception: {e}")
        return False


def split_and_send(file_path, base_name):
    from .config import MAX_FILE_SIZE
    file_size = os.path.getsize(file_path)
    if file_size <= MAX_FILE_SIZE:
        if send_document(file_path):
            return
        raise Exception("Failed to send the complete file.")

    logger.info("File exceeds max size, creating multi-part zip archive...")

    file_dir = os.path.dirname(file_path) or "."
    file_name = os.path.basename(file_path)
    zip_base_name = f"{base_name}.zip"

    chunk_size_mb = MAX_FILE_SIZE // (1024 * 1024)

    cmd = [
        "zip", "-s", f"{chunk_size_mb}m",
        zip_base_name,
        file_name
    ]

    logger.info(f"Running command: {' '.join(cmd)}")
    result = subprocess.run(cmd, cwd=file_dir, capture_output=True, text=True)
    if result.returncode != 0:
        logger.error(f"Zip failed: {result.stderr}")
        raise Exception("Failed to create zip archives. Ensure 'zip' is installed.")

    split_files = []
    for f in os.listdir(file_dir):
        if f.startswith(base_name) and (f.endswith('.zip') or re.search(r'\.z\d+$', f)):
            split_files.append(os.path.join(file_dir, f))

    def sort_parts(filepath):
        ext = os.path.splitext(filepath)[1].lower()
        if ext == '.zip':
            return 999999
        try:
            return int(ext.replace('.z', ''))
        except ValueError:
            return 0

    split_files.sort(key=sort_parts)

    for part_num, chunk in enumerate(split_files, 1):
        chunk_size = os.path.getsize(chunk)
        logger.info(f"Sending zip part {part_num}/{len(split_files)}: {os.path.basename(chunk)} ({chunk_size//1024//1024} MB)")
        if not send_document(chunk):
            if not send_document(chunk):
                raise Exception(f"Failed to send zip part {part_num}")
        os.remove(chunk)
        time.sleep(1)


# ---------- Reusable progress bar ----------
def format_progress_bar(filename, downloaded_bytes, total_bytes, bar_length=10):
    """Returns a Markdown‑formatted progress string like:
       📥 file.mp4  [█████░░░░░] 45% · 25/57 MB
    """
    if total_bytes > 0:
        pct = downloaded_bytes / total_bytes
        filled = int(bar_length * pct)
        bar = "█" * filled + "░" * (bar_length - filled)
        pct_str = f"{pct*100:.0f}%"
        size_dl = f"{downloaded_bytes/(1024*1024):.0f}"
        size_total = f"{total_bytes/(1024*1024):.0f}"
        return f"📥 *{filename}*  [{bar}] {pct_str} · {size_dl}/{size_total} MB"
    else:
        return f"📥 *{filename}*  [{'░'*bar_length}] 0% · 0/? MB"


# ---------- Messaging helpers ----------
class BaleMessenger:
    def __init__(self, token, chat_id):
        self.token = token
        self.chat_id = chat_id

    def api(self, method, payload):
        try:
            resp = requests.post(
                f"https://tapi.bale.ai/bot{self.token}/{method}",
                json=payload, timeout=15
            )
            return resp.json()
        except:
            return None

    def send(self, text, parse_mode="Markdown"):
        print(f"[Bale] {text}")
        return self.api("sendMessage", {
            "chat_id": self.chat_id,
            "text": text,
            "parse_mode": parse_mode
        })

    def edit(self, msg_id, text, parse_mode="Markdown"):
        if msg_id:
            self.api("editMessageText", {
                "chat_id": self.chat_id,
                "message_id": msg_id,
                "text": text,
                "parse_mode": parse_mode
            })


class TelegramMessenger:
    def __init__(self, token, chat_id):
        self.token = token
        self.chat_id = chat_id

    def api(self, method, payload):
        try:
            resp = requests.post(
                f"https://api.telegram.org/bot{self.token}/{method}",
                json=payload, timeout=15
            )
            return resp.json()
        except:
            return None

    def send(self, text, parse_mode="Markdown"):
        print(f"[Telegram] {text}")
        return self.api("sendMessage", {
            "chat_id": self.chat_id,
            "text": text,
            "parse_mode": parse_mode
        })

    def edit(self, msg_id, text, parse_mode="Markdown"):
        if msg_id:
            self.api("editMessageText", {
                "chat_id": self.chat_id,
                "message_id": msg_id,
                "text": text,
                "parse_mode": parse_mode
            })


def unlock_queue(worker_url, worker_secret, chat_id):
    if worker_url and worker_secret:
        try:
            requests.post(
                f"{worker_url}/github/done",
                json={"secret": worker_secret, "chat_id": chat_id},
                timeout=5
            )
            print("[Unlock] Queue unlocked")
        except Exception as e:
            print(f"[Unlock] Failed: {e}")
