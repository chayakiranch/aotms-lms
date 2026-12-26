"""Copy local lesson media to R2. Dry-run by default. Never deletes local files."""
import argparse
import hashlib
import sys
from pathlib import Path
from uuid import UUID

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
from lesson_videos import video_directory
from media_storage import private_bucket, private_exists, put_private_file, r2_client, r2_enabled


def digest(stream):
    value = hashlib.sha256()
    for chunk in iter(lambda: stream.read(1024 * 1024), b""):
        value.update(chunk)
    return value.hexdigest()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--apply", action="store_true", help="Copy and verify objects in R2")
    args = parser.parse_args()
    if args.apply and not r2_enabled():
        parser.error("Set MEDIA_STORAGE=r2 before applying.")
    root = video_directory()
    if not root.is_dir():
        parser.error("Local media directory does not exist.")
    types = {".mp4": ("videos", "video/mp4"), ".webm": ("videos", "video/webm"),
             ".pdf": ("documents", "application/pdf")}
    for path in sorted(root.iterdir()):
        if path.is_symlink() or not path.is_file() or path.suffix.lower() not in types:
            continue
        try:
            asset_id = str(UUID(path.stem))
        except ValueError:
            continue
        if path.stem != asset_id:
            continue
        folder, mime = types[path.suffix.lower()]
        key = f"{folder}/{asset_id}{path.suffix.lower()}"
        if not args.apply:
            print(f"Would copy {path.name} to {key}")
            continue
        if not private_exists(key):
            put_private_file(path, key, mime)
        with path.open("rb") as local:
            expected = digest(local)
        body = r2_client().get_object(Bucket=private_bucket(), Key=key)["Body"]
        try:
            actual = digest(body)
        finally:
            body.close()
        if actual != expected:
            raise RuntimeError(f"Checksum mismatch for {key}; local file retained.")
        print(f"Verified {key}")


if __name__ == "__main__":
    main()
