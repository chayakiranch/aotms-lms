"""Permanently delete the six explicitly approved retired courses and their media.

Preview by default. --apply performs the database deletion and R2 cleanup.
Only objects unreferenced by any remaining course are eligible.
"""
import argparse
import json
import re
import sys
from pathlib import Path
from uuid import UUID

from dotenv import load_dotenv
root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root / "backend"))
load_dotenv(root / "backend" / ".env")
from courses import course_cursor, course_read_cursor
from lesson_videos import video_directory
from media_storage import private_bucket, r2_client, setting

IDS = (
    "basic-html-course", "digital-learning-content-design", "python-for-beginners",
    "test-course-web-development-basics", "the-complete-python-bootcamp-from-zero-to-hero-in-python",
    "web-development-essentials-complete-demo",
)
MANIFEST = root / "backend" / ".venv" / "retired-course-cleanup.json"
UUID_RE = r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"

def references(value, base):
    assets, images = set(), set()
    if isinstance(value, dict):
        for field in ("privateVideoId", "privateDocumentId"):
            if value.get(field):
                try:
                    assets.add(str(UUID(value[field])))
                except (ValueError, TypeError):
                    pass
        children = value.values()
    elif isinstance(value, list):
        children = value
    else:
        if isinstance(value, str):
            images.update(re.findall(re.escape(base) + r"/(courses/[A-Za-z0-9/_%.~-]+\.jpg)", value))
        return assets, images
    for child in children:
        a, i = references(child, base)
        assets.update(a)
        images.update(i)
    return assets, images

def list_prefix(bucket, prefix):
    client = r2_client()
    for page in client.get_paginator("list_objects_v2").paginate(Bucket=bucket, Prefix=prefix):
        yield from (item["Key"] for item in page.get("Contents", []))

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    base = setting("R2_PUBLIC_BASE_URL").rstrip("/")
    public, private = setting("R2_PUBLIC_BUCKET"), private_bucket()
    with course_read_cursor() as c:
        c.execute("select id, draft, published, revision, archived_at from lms.courses")
        courses = c.fetchall()
        c.execute("select asset_id::text, object_key from lms.media_keys")
        mappings = dict(c.fetchall())
    target = {row[0]: row for row in courses if row[0] in IDS}
    if len(target) != len(IDS) or any(row[4] is None for row in target.values()):
        raise RuntimeError("Expected exactly the six archived courses. No changes made.")
    old_assets, old_images, keep_assets, keep_images = set(), set(), set(), set()
    for course, draft, published, *_ in courses:
        a, i = references([draft, published], base)
        (old_assets if course in target else keep_assets).update(a)
        (old_images if course in target else keep_images).update(i)
    old_assets -= keep_assets
    keep_keys = {mappings[a] for a in keep_assets if a in mappings}
    private_keys, public_keys = set(), old_images - keep_images
    for asset in old_assets:
        if asset in mappings:
            private_keys.add(mappings[asset])
        private_keys.update((f"videos/{asset}.mp4", f"videos/{asset}.webm", f"documents/{asset}.pdf"))
    for course in IDS:
        for kind in ("videos", "documents"):
            private_keys.update(list_prefix(private, f"{kind}/{course}/"))
        public_keys.update(list_prefix(public, f"courses/{course}/"))
    for key in list(public_keys):
        match = re.search(r"(" + UUID_RE + r")\.jpg$", key)
        if match:
            public_keys.add(f"courses/{match.group(1)}.jpg")
    private_keys -= keep_keys
    public_keys -= keep_images
    # Never remove a legacy key if its ID occurs in a remaining course.
    private_keys = {key for key in private_keys if not any(a in key for a in keep_assets)}
    with course_read_cursor() as c:
        c.execute("""select count(*) from lms.enrollments e join lms.test_orders o on o.id=e.test_order_id
                     where o.course_id=any(%s) and not (e.course_id=any(%s))""", (list(IDS), list(IDS)))
        if c.fetchone()[0]:
            raise RuntimeError("A retained enrollment refers to a targeted order. No changes made.")
        counts = {}
        for table in ("enrollments", "test_orders", "course_questions", "course_reviews",
                      "course_announcements", "issued_certificates"):
            c.execute(f"select count(*) from lms.{table} where course_id=any(%s)", (list(IDS),))
            counts[table] = c.fetchone()[0]
    print("Linked records:", counts)
    print("Candidate R2 keys:", len(private_keys), "private,", len(public_keys), "public")
    if not args.apply:
        print("Preview only. Use --apply to permanently delete.")
        return
    if counts["enrollments"] != 12 or counts["test_orders"] != 3:
        raise RuntimeError("Linked counts changed since approval. No changes made.")
    local_root = video_directory()
    local_files = [str(local_root / (asset + ext)) for asset in old_assets for ext in (".mp4", ".webm", ".pdf")
                   if (local_root / (asset + ext)).is_file() and not (local_root / (asset + ext)).is_symlink()]
    manifest = {"private_bucket": private, "public_bucket": public, "private_keys": sorted(private_keys),
                "public_keys": sorted(public_keys), "local_files": local_files, "asset_ids": sorted(old_assets),
                "database_deleted": False}
    MANIFEST.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    with course_cursor() as c:
        c.execute("select id,revision,archived_at from lms.courses where id=any(%s) for update", (list(IDS),))
        locked = {row[0]: (row[1], row[2]) for row in c.fetchall()}
        if len(locked) != len(IDS) or any(locked[k] != (target[k][3], target[k][4]) for k in IDS):
            raise RuntimeError("Course state changed. No deletion committed.")
        c.execute("select set_config('aotms.admin_actor', 'Approved permanent course cleanup', true)")
        c.execute("delete from lms.enrollments where course_id=any(%s)", (list(IDS),))
        c.execute("delete from lms.test_orders where course_id=any(%s)", (list(IDS),))
        c.execute("delete from lms.courses where id=any(%s) and archived_at is not null", (list(IDS),))
        if c.rowcount != len(IDS):
            raise RuntimeError("Unexpected course count. Transaction rolled back.")
        c.execute("delete from lms.media_keys where asset_id::text=any(%s)", (sorted(old_assets),))
    manifest["database_deleted"] = True
    MANIFEST.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    client = r2_client()
    for bucket, keys in ((private, private_keys), (public, public_keys)):
        for key in keys:
            client.delete_object(Bucket=bucket, Key=key)
    for name in local_files:
        path = Path(name)
        if path.parent.resolve() == local_root and not path.is_symlink():
            path.unlink(missing_ok=True)
    print("Deleted six courses, linked records and exclusive media. Cleanup manifest:", MANIFEST)

if __name__ == "__main__":
    main()
