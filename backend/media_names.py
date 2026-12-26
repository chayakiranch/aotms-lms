"""Readable, immutable R2 keys. UUID suffixes prevent collisions."""
import re
import unicodedata
from collections import OrderedDict
from threading import Lock
from uuid import UUID

from fastapi import HTTPException

_keys = OrderedDict()
_lock = Lock()


def course_folder(value):
    if not value or not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", value) or len(value) > 80:
        raise HTTPException(422, "A valid course identifier is required.")
    return value


def name_part(value, fallback):
    value = unicodedata.normalize("NFKD", (value or "")[:200]).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", value).strip("-")[:70].rstrip("-") or fallback


def media_key(kind, course, title, asset_id, extension):
    course = course_folder(course)
    suffix = str(UUID(str(asset_id)))
    name = name_part(title, kind.rstrip("s"))
    if kind == "images":
        return f"courses/{course}/images/{name}-{suffix}{extension}"
    if kind not in {"videos", "documents"}:
        raise ValueError("Unknown media kind")
    return f"{kind}/{course}/{name}-{suffix}{extension}"


def save_media_key(asset_id, key):
    from courses import course_cursor
    with course_cursor() as cursor:
        cursor.execute("insert into lms.media_keys (asset_id, object_key) values (%s, %s) "
                       "on conflict (asset_id) do update set object_key=excluded.object_key", (str(asset_id), key))
    with _lock:
        _keys[str(asset_id)] = key
        _keys.move_to_end(str(asset_id))
        if len(_keys) > 4096:
            _keys.popitem(last=False)


def lookup_media_key(asset_id):
    asset_id = str(asset_id)
    with _lock:
        if asset_id in _keys:
            _keys.move_to_end(asset_id)
            return _keys[asset_id]
    from courses import course_read_cursor
    with course_read_cursor() as cursor:
        cursor.execute("select object_key from lms.media_keys where asset_id=%s", (str(asset_id),))
        row = cursor.fetchone()
    if row:
        with _lock:
            _keys[asset_id] = row[0]
            _keys.move_to_end(asset_id)
            if len(_keys) > 4096:
                _keys.popitem(last=False)
        return row[0]
    return None
