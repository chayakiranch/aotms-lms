"""Copy referenced legacy R2 files into readable paths. Originals are retained.

Run without flags to preview. --apply copies, verifies and updates references.
Requires migration 042_media_keys.sql and the project's backend environment.
"""
import argparse
import hashlib
import json
import os
import re
import sys
from pathlib import Path
from uuid import UUID

from dotenv import load_dotenv

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root / "backend"))
load_dotenv(root / "backend" / ".env")

from courses import course_cursor
from media_names import media_key, lookup_media_key, save_media_key
from media_storage import private_bucket, put_private_file, r2_client, r2_enabled, setting
from lesson_videos import video_directory


def checksum(bucket, key):
    body = r2_client().get_object(Bucket=bucket, Key=key)["Body"]
    digest = hashlib.sha256()
    try:
        for chunk in iter(lambda: body.read(1024 * 1024), b""):
            digest.update(chunk)
    finally:
        body.close()
    return digest.hexdigest()


def exists(bucket, key):
    from botocore.exceptions import ClientError
    try:
        r2_client().head_object(Bucket=bucket, Key=key)
        return True
    except ClientError as error:
        if error.response.get("ResponseMetadata", {}).get("HTTPStatusCode") == 404:
            return False
        raise


def copy_verified(bucket, old, new, apply):
    if not exists(bucket, old):
        raise RuntimeError(f"Source missing: {old}")
    if apply:
        if not exists(bucket, new):
            r2_client().copy_object(Bucket=bucket, Key=new, CopySource={"Bucket": bucket, "Key": old})
        if checksum(bucket, old) != checksum(bucket, new):
            raise RuntimeError(f"Checksum mismatch: {new}")
    print(("Verified " if apply else "Would copy ") + old + " -> " + new)


def walk(value, course, apply, replacements, seen):
    if isinstance(value, list):
        return [walk(item, course, apply, replacements, seen) for item in value]
    if isinstance(value, str):
        base = setting("R2_PUBLIC_BASE_URL").rstrip("/")
        pattern = re.escape(base) + r"/courses/([0-9a-f-]{36})\.jpg"
        def replace(match):
            old = "courses/" + match.group(1) + ".jpg"
            try:
                asset = str(UUID(match.group(1)))
            except ValueError:
                return match.group(0)
            if old not in replacements:
                new = media_key("images", course, "course-image", asset, ".jpg")
                copy_verified(setting("R2_PUBLIC_BUCKET"), old, new, apply)
                replacements[old] = base + "/" + new
            return replacements[old]
        return re.sub(pattern, replace, value)
    if not isinstance(value, dict):
        return value
    title = value.get("title") or value.get("label") or "lesson"
    for field, kind in (("privateVideoId", "videos"), ("privateDocumentId", "documents")):
        raw = value.get(field)
        if not raw or (kind, raw) in seen:
            continue
        try:
            asset = str(UUID(raw))
        except (ValueError, TypeError):
            continue
        seen.add((kind, raw))
        if lookup_media_key(asset):
            continue
        extensions = (".mp4", ".webm") if kind == "videos" else (".pdf",)
        for ext in extensions:
            old = f"{kind}/{asset}{ext}"
            if exists(private_bucket(), old):
                new = media_key(kind, course, title if isinstance(title, str) else "lesson", asset, ext)
                copy_verified(private_bucket(), old, new, apply)
                if apply:
                    save_media_key(asset, new)
                break
            local = video_directory() / (asset + ext)
            if local.is_file() and not local.is_symlink():
                new = media_key(kind, course, title if isinstance(title, str) else "lesson", asset, ext)
                if apply:
                    mime = {".mp4": "video/mp4", ".webm": "video/webm", ".pdf": "application/pdf"}[ext]
                    if not exists(private_bucket(), new):
                        put_private_file(local, new, mime)
                    with local.open("rb") as source:
                        expected = hashlib.file_digest(source, "sha256").hexdigest()
                    if checksum(private_bucket(), new) != expected:
                        raise RuntimeError(f"Checksum mismatch: {new}")
                    save_media_key(asset, new)
                print(("Verified local upload " if apply else "Would upload local ") + local.name + " -> " + new)
                break
        else:
            raise RuntimeError(f"Missing {kind} asset: {asset}")
    return {key: walk(item, course, apply, replacements, seen) for key, item in value.items()}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    if not r2_enabled():
        parser.error("MEDIA_STORAGE must be r2.")
    with course_cursor() as cursor:
        cursor.execute("select id, draft, published from lms.courses order by id")
        rows = cursor.fetchall()
    replacements, seen = {}, set()
    for course, draft, published in rows:
        new_draft = walk(draft, course, args.apply, replacements, seen)
        new_published = walk(published, course, args.apply, replacements, seen)
        if args.apply and (new_draft != draft or new_published != published):
            with course_cursor() as cursor:
                cursor.execute("""update lms.courses set draft=%s::jsonb, published=%s::jsonb,
                    revision=revision+1, updated_at=now()
                    where id=%s and draft=%s::jsonb and published is not distinct from %s::jsonb
                    returning id""", (json.dumps(new_draft), json.dumps(new_published) if published is not None else None,
                    course, json.dumps(draft), json.dumps(published) if published is not None else None))
                if not cursor.fetchone():
                    raise RuntimeError(f"Course changed during migration: {course}. Rerun safely.")
            print("Updated image references:", course)
    print("Finished. Original R2 objects were retained.")


if __name__ == "__main__":
    main()
