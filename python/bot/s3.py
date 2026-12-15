# python/bot/s3.py
# S3 upload helper for bot_action (only used when ENABLE_S3 is true).
import logging
import os
import subprocess
import time

from .config import STARTING_S3_ACCOUNT_NUMBER

logger = logging.getLogger(__name__)


def upload_to_s3(file_path, file_name):
    accounts = []
    for i in range(STARTING_S3_ACCOUNT_NUMBER, 6):
        prefix = f"S3_ACCOUNT_{i}_"
        endpoint = os.environ.get(f"{prefix}ENDPOINT")
        if not endpoint:
            continue
        access_key = os.environ.get(f"{prefix}ACCESS_KEY")
        secret_key = os.environ.get(f"{prefix}SECRET_KEY")
        region = os.environ.get(f"{prefix}REGION")
        bucket = os.environ.get(f"{prefix}BUCKET_NAME")
        if not all([access_key, secret_key, region, bucket]):
            continue
        accounts.append({
            "endpoint": endpoint,
            "access_key": access_key,
            "secret_key": secret_key,
            "region": region,
            "bucket": bucket,
        })
    if not accounts:
        logger.error("No S3 accounts configured")
        return None
    best = None
    for acc in accounts:
        try:
            env = {
                **os.environ,
                "AWS_ACCESS_KEY_ID": acc["access_key"],
                "AWS_SECRET_ACCESS_KEY": acc["secret_key"],
                "AWS_DEFAULT_REGION": acc["region"],
            }
            cmd = [
                "aws", "s3", "ls", f"s3://{acc['bucket']}/",
                "--recursive", "--endpoint-url", acc["endpoint"],
                "--region", acc["region"], "--summarize"
            ]
            res = subprocess.run(cmd, capture_output=True, text=True, env=env, timeout=30)
            size_line = [l for l in res.stdout.splitlines() if "Total Size" in l]
            used = 0
            if size_line:
                used = int(size_line[0].split(":")[-1].strip())
            free = 5 * 1024 * 1024 * 1024 - used
            if free > 100 * 1024 * 1024:
                best = acc
                logger.info(f"Selected bucket '{acc['bucket']}' with {free//1024//1024} MB free")
                break
        except Exception as e:
            logger.warning(f"Error checking bucket '{acc['bucket']}': {e}")
    if not best:
        logger.error("No bucket with enough free space")
        return None
    acc = best
    s3_key = f"{file_name}_{int(time.time())}.mp4"
    env = {
        **os.environ,
        "AWS_ACCESS_KEY_ID": acc["access_key"],
        "AWS_SECRET_ACCESS_KEY": acc["secret_key"],
        "AWS_DEFAULT_REGION": acc["region"],
    }
    # Determine content type & disposition based on file extension
    ext = os.path.splitext(file_path)[1].lower()
    extra_args = []
    if ext == ".srt":
        extra_args = [
            "--content-type", "application/x-subrip",
            "--content-disposition", f'attachment; filename="{os.path.basename(file_path)}"',
        ]
    elif ext == ".mp4":
        extra_args = ["--content-type", "video/mp4"]
    elif ext == ".mp3":
        extra_args = ["--content-type", "audio/mpeg"]
    elif ext == ".zip":
        extra_args = [
            "--content-type", "application/zip",
            "--content-disposition", f'attachment; filename="{os.path.basename(file_path)}"',
        ]
    elif ext == ".mhtml":
        extra_args = ["--content-type", "multipart/related"]
    elif ext == ".html":
        extra_args = ["--content-type", "text/html"]
    # For anything else, S3 uses the default (binary/octet-stream)

    cmd_upload = [
        "aws", "s3", "cp", file_path, f"s3://{acc['bucket']}/{s3_key}",
        "--endpoint-url", acc["endpoint"],
        "--region", acc["region"],
        "--no-progress",
    ] + extra_args

    try:
        logger.info("Starting S3 upload (timeout 180s)…")
        upload_res = subprocess.run(cmd_upload, capture_output=True, text=True, env=env, timeout=180)
        if upload_res.returncode != 0:
            logger.error(f"Upload failed (rc={upload_res.returncode}): {upload_res.stderr.strip()}")
            return None
    except subprocess.TimeoutExpired:
        logger.error("S3 upload timed out after 3 minutes")
        return None
    cmd_presign = [
        "aws", "s3", "presign", f"s3://{acc['bucket']}/{s3_key}",
        "--endpoint-url", acc["endpoint"], "--region", acc["region"],
        "--expires-in", "7200"
    ]
    try:
        presign_res = subprocess.run(cmd_presign, capture_output=True, text=True, env=env, timeout=15)
        if presign_res.returncode != 0:
            logger.error(f"Presign failed: {presign_res.stderr.strip()}")
            return None
    except subprocess.TimeoutExpired:
        logger.error("Presign timed out")
        return None
    presigned = presign_res.stdout.strip()
    expire_epoch = int(time.time()) + 7200
    marker_key = f"{s3_key}.txt"
    with open("/tmp/marker.txt", "w") as f:
        f.write(str(expire_epoch))
    cmd_marker = [
        "aws", "s3", "cp", "/tmp/marker.txt", f"s3://{acc['bucket']}/{marker_key}",
        "--endpoint-url", acc["endpoint"], "--region", acc["region"]
    ]
    subprocess.run(cmd_marker, capture_output=True, text=True, env=env, timeout=15)
    logger.info("S3 upload successful")
    return presigned
