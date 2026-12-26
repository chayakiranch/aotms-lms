"""Cloudflare R2 object storage. Credentials and signing stay on the server."""
import os
from dataclasses import dataclass
from functools import lru_cache
from urllib.parse import urlsplit

from fastapi import HTTPException


def r2_enabled():
    mode = os.getenv("MEDIA_STORAGE", "local").strip().lower()
    if mode not in {"local", "r2"}:
        raise HTTPException(503, "Media storage is not configured.")
    return mode == "r2"


def setting(name):
    value = os.getenv(name, "").strip()
    if not value:
        raise HTTPException(503, "Media storage is not configured.")
    return value


@lru_cache(maxsize=1)
def r2_client():
    import boto3
    from botocore.config import Config

    account = setting("R2_ACCOUNT_ID")
    if not all(c in "0123456789abcdef" for c in account.lower()) or len(account) != 32:
        raise HTTPException(503, "Media storage is not configured.")
    return boto3.client(
        "s3", endpoint_url=f"https://{account}.r2.cloudflarestorage.com",
        region_name="auto", aws_access_key_id=setting("R2_ACCESS_KEY_ID"),
        aws_secret_access_key=setting("R2_SECRET_ACCESS_KEY"),
        config=Config(signature_version="s3v4", retries={"max_attempts": 3}),
    )


def private_bucket():
    bucket = setting("R2_PRIVATE_BUCKET")
    if bucket == os.getenv("R2_PUBLIC_BUCKET", "").strip():
        raise HTTPException(503, "Public and private media buckets must be separate.")
    return bucket


@dataclass(frozen=True)
class RemoteAsset:
    key: str


def private_exists(key):
    from botocore.exceptions import ClientError, BotoCoreError

    try:
        r2_client().head_object(Bucket=private_bucket(), Key=key)
        return True
    except ClientError as error:
        if error.response.get("ResponseMetadata", {}).get("HTTPStatusCode") == 404:
            return False
        raise HTTPException(503, "Private media storage is unavailable.") from None
    except BotoCoreError:
        raise HTTPException(503, "Private media storage is unavailable.") from None


def put_private_file(path, key, content_type):
    from botocore.exceptions import BotoCoreError, ClientError
    from boto3.exceptions import S3UploadFailedError

    try:
        with path.open("rb") as source:
            r2_client().upload_fileobj(source, private_bucket(), key,
                ExtraArgs={"ContentType": content_type, "CacheControl": "private, no-store"})
    except (BotoCoreError, ClientError, S3UploadFailedError, OSError):
        raise HTTPException(503, "Private media storage is unavailable.") from None


def signed_read(asset, method="GET"):
    from botocore.exceptions import BotoCoreError, ClientError

    try:
        return r2_client().generate_presigned_url("head_object" if method == "HEAD" else "get_object",
            Params={"Bucket": private_bucket(), "Key": asset.key,
                    "ResponseCacheControl": "private, no-store"},
            ExpiresIn=3600)
    except (BotoCoreError, ClientError):
        raise HTTPException(503, "Private media storage is unavailable.") from None


def put_public_image(content, course=None, title=None):
    from uuid import uuid4
    from botocore.exceptions import BotoCoreError, ClientError

    base = setting("R2_PUBLIC_BASE_URL").rstrip("/")
    parsed = urlsplit(base)
    if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password or parsed.query or parsed.fragment:
        raise HTTPException(503, "Public media URL is not configured.")
    bucket = setting("R2_PUBLIC_BUCKET")
    if bucket == os.getenv("R2_PRIVATE_BUCKET", "").strip():
        raise HTTPException(503, "Public and private media buckets must be separate.")
    asset_id = uuid4()
    if course:
        from media_names import media_key
        key = media_key("images", course, title, asset_id, ".jpg")
    else:
        key = f"courses/{asset_id}.jpg"
    try:
        r2_client().put_object(Bucket=bucket, Key=key, Body=content,
            ContentType="image/jpeg", CacheControl="public, max-age=31536000, immutable")
    except (BotoCoreError, ClientError):
        raise HTTPException(503, "Public media storage is unavailable.") from None
    return f"{base}/{key}"
