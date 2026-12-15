# python/bot/media.py
# yt-dlp / ffmpeg helpers for YouTube videos and music.
import json
import logging
import os
import re
import subprocess

logger = logging.getLogger(__name__)


def ensure_mp4(file_path):
    if file_path.lower().endswith('.mp4'):
        cmd = ["ffprobe", "-v", "error", "-show_entries", "format=format_name", "-of", "default=noprint_wrappers=1:nokey=1", file_path]
        result = subprocess.run(cmd, capture_output=True, text=True)
        if 'mp4' in result.stdout.lower():
            return file_path
    logger.info(f"Converting {file_path} to MP4 container...")
    new_path = file_path.rsplit('.', 1)[0] + "_remux.mp4"
    cmd = ["ffmpeg", "-i", file_path, "-c", "copy", "-movflags", "+faststart", new_path]
    subprocess.run(cmd, check=True, capture_output=True)
    os.remove(file_path)
    os.rename(new_path, file_path)
    return file_path


def get_clean_title(url):
    """Fetches the video title and removes illegal filename characters."""
    cmd = [
        "yt-dlp", "--cookies", "cookies.txt",
        "--remote-components", "ejs:github",
        "--no-check-certificates",
        "--print", "title", url
    ]
    result = subprocess.run(cmd, capture_output=True, text=True)
    if result.returncode == 0 and result.stdout.strip():
        title = result.stdout.strip()
        clean = re.sub(r'[\\/*?:"<>|]', "", title)
        return clean[:45].strip()
    return "Video"


def parse_formats(data):
    """Build the format list shown to the user from yt-dlp's JSON output."""
    title = data.get("title", "Unknown")
    duration = data.get("duration", 0)
    formats = []

    resolution_map = {
        2160: "4K",
        1440: "QHD",
        1080: "FHD",
        720: "HD",
        480: "SD",
        360: "LD",
        240: "240p",
    }

    for f in data.get("formats", []):
        if f.get("vcodec") == "none":
            continue
        height = f.get("height") or 0
        if height == 0:
            continue

        size = f.get("filesize") or f.get("filesize_approx") or 0
        vcodec = f.get("vcodec", "").split(".")[0]
        format_note = f.get("format_note", "")
        tbr = f.get("tbr")

        res_label = resolution_map.get(height, f"{height}p")
        stripped_note = ""
        if format_note:
            stripped_note = re.sub(
                rf'^{re.escape(f"{height}p")}\s*', '', format_note, count=1
            ).strip()

        if tbr and duration > 0:
            total_bytes = tbr * 1000 * duration / 8
            size_mb = total_bytes / (1024 * 1024)
        elif size > 0:
            size_mb = size / (1024 * 1024)
        else:
            size_mb = 0

        if size_mb >= 1024:
            size_label = f"{size_mb/1024:.1f} GB"
        elif size_mb > 0:
            size_label = f"{size_mb:.0f} MB"
        else:
            size_label = "? MB"

        label = res_label
        if stripped_note:
            label += f" {stripped_note}"
        if vcodec and vcodec not in label:
            label += f" ({vcodec})"
        label += f" - {size_label}"

        formats.append({
            "format_id": f["format_id"],
            "label": label,
            "height": height,
            "size": size
        })

    seen_keys = set()
    unique = []
    for f in formats:
        size_mb = f["size"] // 1024 // 1024
        unique_key = f"{f['height']}_{size_mb}"
        if unique_key not in seen_keys:
            seen_keys.add(unique_key)
            unique.append(f)

    unique.sort(key=lambda x: -x["height"])
    logger.info(f"Found {len(unique)} formats")
    return title, duration, unique


def get_video_formats(url):
    cmd = [
        "yt-dlp", "--cookies", "cookies.txt",
        "--remote-components", "ejs:github",
        "--extractor-args", "youtube:skip=webpage",
        "--no-check-certificates",
        "--dump-json", url
    ]
    result = subprocess.run(cmd, capture_output=True, text=True)
    if result.returncode != 0:
        logger.error(f"yt-dlp stderr:\n{result.stderr}")
        with open("yt-dlp-error.log", "w") as f:
            f.write(f"STDERR:\n{result.stderr}\n\nSTDOUT:\n{result.stdout}")
        raise Exception("Failed to get video info. Check yt-dlp-error.log artifact.")

    data = json.loads(result.stdout)
    return parse_formats(data)


def download_video(url, format_id, output_path):
    cmd = [
        "yt-dlp", "--cookies", "cookies.txt",
        "--remote-components", "ejs:github",
        "--extractor-args", "youtube:skip=webpage",
        "--no-check-certificates",
        "-f", f"{format_id}+bestaudio[ext=m4a]/bestaudio",
        "--merge-output-format", "mp4",
        # Subtitle options
        "--write-subs",
        "--write-auto-subs",
        "--sub-langs", "en,fa",
        "--convert-subs", "srt",
        "--sub-format", "srt",

        "-o", output_path, url
    ]
    result = subprocess.run(cmd, capture_output=True, text=True)
    if result.returncode != 0:
        logger.error(f"Download stderr: {result.stderr}")
        raise Exception("Download failed")
    if not os.path.exists(output_path) or os.path.getsize(output_path) == 0:
        raise Exception("Downloaded file empty")
    ensure_mp4(output_path)
    return output_path


def search_first_song(query):
    """Return the webpage URL of the first YouTube Music search result, or None."""
    cmd = [
        "yt-dlp",
        "--cookies", "cookies.txt",
        "--remote-components", "ejs:github",
        "--no-check-certificates",
        "--dump-json",
        f"ytsearch1:{query}"
    ]
    result = subprocess.run(cmd, capture_output=True, text=True)
    if result.returncode != 0:
        logger.error(f"Search failed for '{query}': {result.stderr}")
        return None
    try:
        data = json.loads(result.stdout.strip().split('\n')[0])
        return data.get("webpage_url") or data.get("url")
    except:
        return None
