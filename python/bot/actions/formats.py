# python/bot/actions/formats.py
from urllib.parse import quote

from ..config import VIDEO_URL
from ..context import ActionContext
from ..media import get_video_formats
from ..messaging import send_message


def run_formats(ctx: ActionContext):
    title, duration, formats = get_video_formats(VIDEO_URL)
    if not formats:
        send_message("❌ No downloadable formats found.")
        return
    buttons, row = [], []
    for f in formats:
        cb = f"format|{quote(VIDEO_URL, safe='')}|{quote(f['format_id'], safe='')}"
        row.append({"text": f["label"], "callback_data": cb})
        if len(row) == 2:
            buttons.append(row)
            row = []
    if row:
        buttons.append(row)
    dur_str = f"{duration//60}:{duration%60:02d}" if duration else "unknown"
    send_message(f"🎥 *{title}*\n⏱️ {dur_str}\n\nSelect quality:", {"inline_keyboard": buttons})
