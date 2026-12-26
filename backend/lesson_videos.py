"""Private lesson media stored on a persistent volume outside the web root."""
import os
import hashlib
import subprocess
import tempfile
import zipfile
from collections import OrderedDict
from threading import Lock
from time import monotonic
from contextlib import suppress
from pathlib import Path
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from starlette.concurrency import run_in_threadpool
from starlette.responses import FileResponse
from starlette.responses import RedirectResponse

from media_storage import RemoteAsset, private_exists, put_private_file, r2_enabled, signed_read
from media_names import course_folder, lookup_media_key, media_key, save_media_key
from cloudflare_stream import create_stream_upload, stream_enabled, stream_player_url

VIDEO_PREFIX = "/api/v1/private-video"
VIDEO_COOKIE = "aotms_video_session"
VIDEO_LIMIT = 100 * 1024 * 1024
DOCUMENT_LIMIT = 25 * 1024 * 1024
VIDEO_TYPES = {"video/mp4": ".mp4", "video/webm": ".webm"}
BACKEND = Path(__file__).resolve().parent


def video_directory():
    root = Path(os.getenv("LESSON_VIDEO_DIR") or BACKEND / "private-lesson-videos")
    if not root.is_absolute():
        root = BACKEND / root
    root = root.resolve()
    if root.is_relative_to((BACKEND.parent / "frontend").resolve()):
        raise HTTPException(503, "Lesson video storage must be outside the frontend directory.")
    return root


def video_file(value):
    try:
        asset_id = str(UUID(value))
    except (ValueError, TypeError, AttributeError):
        return None
    if r2_enabled():
        mapped = lookup_media_key(asset_id)
        if mapped:
            for content_type, suffix in VIDEO_TYPES.items():
                if mapped.startswith("videos/") and mapped.endswith(suffix) and private_exists(mapped):
                    return RemoteAsset(mapped), content_type
            return None
    for content_type, suffix in VIDEO_TYPES.items():
        path = video_directory() / (asset_id + suffix)
        if path.is_file() and not path.is_symlink():
            return path, content_type
    if r2_enabled():
        for content_type, suffix in VIDEO_TYPES.items():
            key = f"videos/{asset_id}{suffix}"
            if private_exists(key):
                return RemoteAsset(key), content_type
    return None


def document_file(value):
    try:
        asset_id = str(UUID(value))
    except (ValueError, TypeError, AttributeError):
        return None
    if r2_enabled():
        mapped = lookup_media_key(asset_id)
        if mapped:
            return RemoteAsset(mapped) if mapped.startswith("documents/") and mapped.endswith(".pdf") and private_exists(mapped) else None
    path = video_directory() / (asset_id + ".pdf")
    if path.is_file() and not path.is_symlink():
        return path
    if r2_enabled():
        key = f"documents/{asset_id}.pdf"
        if private_exists(key):
            return RemoteAsset(key)
    return None


def upload_directory():
    return Path(tempfile.gettempdir()) if r2_enabled() else video_directory()


def valid_container(prefix, content_type):
    if content_type == "video/mp4":
        return len(prefix) >= 16 and prefix[4:8] == b"ftyp"
    return prefix.startswith(b"\x1a\x45\xdf\xa3") and b"webm" in prefix[:4096]


def prepare_document(content: bytes, kind: str) -> bytes:
    if kind == "pdf":
        if not content.startswith(b"%PDF-"):
            raise HTTPException(422, "The file is not a valid PDF.")
        return content
    try:
        from io import BytesIO
        with zipfile.ZipFile(BytesIO(content)) as deck:
            entries = deck.infolist()
            if ("[Content_Types].xml" not in deck.namelist() or
                "ppt/presentation.xml" not in deck.namelist() or len(entries) > 10000 or
                sum(entry.file_size for entry in entries) > 150 * 1024 * 1024):
                raise ValueError()
    except (zipfile.BadZipFile, ValueError):
        raise HTTPException(422, "The file is not a supported PowerPoint presentation.") from None
    # A separate LibreOffice profile prevents concurrent conversions from sharing state.
    executable = os.getenv("LIBREOFFICE_PATH", "soffice")
    with tempfile.TemporaryDirectory(prefix="aotms-slides-") as folder:
        root = Path(folder)
        source = root / "slides.pptx"
        source.write_bytes(content)
        try:
            result = subprocess.run(
                [executable, "-env:UserInstallation=" + (root / "profile").as_uri(),
                 "--headless", "--convert-to", "pdf", "--outdir", str(root), str(source)],
                capture_output=True, timeout=90, check=False
            )
        except (OSError, subprocess.TimeoutExpired):
            raise HTTPException(503, "Slide conversion is unavailable. Upload a PDF export instead.") from None
        output = root / "slides.pdf"
        if result.returncode or not output.is_file() or output.stat().st_size > DOCUMENT_LIMIT:
            raise HTTPException(422, "The slides could not be converted. Upload a PDF export instead.")
        pdf = output.read_bytes()
        if not pdf.startswith(b"%PDF-"):
            raise HTTPException(422, "The converted document is invalid.")
        return pdf


# Browsers make several range requests for one video. Reuse a recently
# verified identity briefly; enrollment is checked on every request below.
verified_users = OrderedDict()
verification_lock = Lock()
verification_ttl = 10

def remember_video_user(token, user, verify_user):
    if not token:
        return user
    if user is None:
        user = verify_user(token)
    key = hashlib.sha256(token.encode()).digest()
    with verification_lock:
        verified_users[key] = (monotonic() + verification_ttl, dict(user))
        verified_users.move_to_end(key)
        while len(verified_users) > 256:
            verified_users.popitem(last=False)
    return user

def verified_video_user(token, verify_user):
    if not token:
        return verify_user(token)
    key = hashlib.sha256(token.encode()).digest()
    with verification_lock:
        entry = verified_users.get(key)
        if entry and entry[0] > monotonic():
            verified_users.move_to_end(key)
            return dict(entry[1])
        verified_users.pop(key, None)
    return remember_video_user(token, verify_user(token), verify_user)


def prime_video_session(request, response, user):
    token = request.headers.get("Authorization", "").partition(" ")[2]
    if not token:
        return False
    remember_video_user(token, user, None)
    response.set_cookie(VIDEO_COOKIE, token, path=VIDEO_PREFIX, max_age=3600, httponly=True,
                        samesite="strict", secure=request.url.scheme == "https" or os.getenv("APP_ENV") == "production")
    return True

def register_lesson_videos(app, current_user, require_admin, verify_user, check_admin, learning_version, private_video_lookup=None):
    router = APIRouter(prefix=VIDEO_PREFIX, tags=["Private lesson videos"])

    @router.get("/stream/config", dependencies=[Depends(require_admin)])
    def stream_upload_config():
        return {"enabled": stream_enabled()}

    @router.post("/stream/uploads", status_code=201, dependencies=[Depends(require_admin)])
    def stream_upload():
        return create_stream_upload()

    @router.post("/stream/preview/{uid}", dependencies=[Depends(require_admin)])
    def stream_preview(uid: str, response: Response):
        response.headers["Cache-Control"] = "no-store"
        return {"url": stream_player_url(uid)}

    @router.post("/courses/{course_id}/lessons/{lesson_id}/stream")
    def stream_lesson(course_id: str, lesson_id: str, response: Response, user=Depends(current_user)):
        version, enrolled, _ = learning_version(course_id, user["id"])
        if not enrolled:
            raise HTTPException(403, "An active enrollment is required to watch this video.")
        for module in version["curriculum"]:
            for lesson in module["lessons"]:
                if lesson["id"] == lesson_id and lesson.get("streamVideoId"):
                    response.headers["Cache-Control"] = "no-store"
                    return {"url": stream_player_url(lesson["streamVideoId"])}
        raise HTTPException(404, "Lesson video not found.")

    @router.get("/samples/{course_id}/{lesson_id}/stream")
    def stream_sample(course_id: str, lesson_id: str):
        version, _, _ = learning_version(course_id, None)
        for module in version["curriculum"]:
            for lesson in module["lessons"]:
                if lesson["id"] == lesson_id and lesson.get("sample") and lesson.get("type") == "video" and lesson.get("streamVideoId"):
                    return RedirectResponse(stream_player_url(lesson["streamVideoId"]), status_code=307,
                        headers={"Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer"})
        raise HTTPException(404, "Preview lesson not found.")

    def student_asset(course_id, lesson_id, user):
        if private_video_lookup:
            return find_asset(private_video_lookup(course_id, lesson_id, user["id"]))
        version, enrolled, _ = learning_version(course_id, user["id"])
        if not enrolled:
            raise HTTPException(403, "An active enrollment is required to watch this video.")
        for module in version["curriculum"]:
            for lesson in module["lessons"]:
                if lesson["id"] == lesson_id:
                    return find_asset(lesson.get("privateVideoId"))
        raise HTTPException(404, "Lesson video not found.")

    def find_asset(asset_id):
        if not (asset := video_file(asset_id)):
            raise HTTPException(404, "Lesson video not found.")
        return asset

    def authorize_player(request, response, path):
        token = request.headers["Authorization"].split(maxsplit=1)[1]
        response.set_cookie(VIDEO_COOKIE, token, path=VIDEO_PREFIX, max_age=3600, httponly=True,
                            samesite="strict", secure=request.url.scheme == "https" or os.getenv("APP_ENV") == "production")
        response.headers["Cache-Control"] = "no-store"
        return {"url": path}

    def play(asset, method="GET"):
        file, content_type = asset
        if isinstance(file, RemoteAsset):
            return RedirectResponse(signed_read(file, method), status_code=307,
                                    headers={"Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer"})
        return FileResponse(file, media_type=content_type, headers={
            "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
            "Cross-Origin-Resource-Policy": "same-origin",
        })

    def document(asset_id):
        path = document_file(str(asset_id))
        if not path:
            raise HTTPException(404, "Document not found.")
        if isinstance(path, RemoteAsset):
            return RedirectResponse(signed_read(path), status_code=307,
                                    headers={"Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer"})
        return FileResponse(path, media_type="application/pdf", headers={
            "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
            "Cross-Origin-Resource-Policy": "same-origin",
        })

    def student_document(course_id, lesson_id, index, user):
        version, enrolled, _ = learning_version(course_id, user["id"])
        if not enrolled:
            raise HTTPException(403, "An active enrollment is required.")
        for module in version["curriculum"]:
            for lesson in module["lessons"]:
                if lesson["id"] == lesson_id:
                    resources = lesson.get("resources") or []
                    if 0 <= index < len(resources) and resources[index].get("privateDocumentId"):
                        return resources[index]["privateDocumentId"]
        raise HTTPException(404, "Document not found.")

    @router.post("/documents/preview/{asset_id}", dependencies=[Depends(require_admin)])
    def document_ticket(asset_id: UUID, request: Request, response: Response):
        if not document_file(str(asset_id)):
            raise HTTPException(404, "Document not found.")
        return authorize_player(request, response, VIDEO_PREFIX + "/documents/preview/" + str(asset_id))

    @router.get("/documents/preview/{asset_id}")
    def document_preview(asset_id: UUID, request: Request):
        user = verify_user(request.cookies.get(VIDEO_COOKIE))
        if not check_admin(user):
            raise HTTPException(403, "Admin access required.")
        return document(asset_id)

    @router.post("/courses/{course_id}/lessons/{lesson_id}/documents/{index}")
    def student_document_ticket(course_id: str, lesson_id: str, index: int, request: Request,
                                response: Response, user=Depends(current_user)):
        student_document(course_id, lesson_id, index, user)
        return authorize_player(request, response, request.url.path)

    @router.get("/courses/{course_id}/lessons/{lesson_id}/documents/{index}")
    def student_document_read(course_id: str, lesson_id: str, index: int, request: Request):
        user = verify_user(request.cookies.get(VIDEO_COOKIE))
        return document(student_document(course_id, lesson_id, index, user))

    def sample_lesson(course_id, lesson_id):
        version, _, _ = learning_version(course_id, None)
        for module in version["curriculum"]:
            for lesson in module["lessons"]:
                if lesson["id"] == lesson_id and lesson.get("sample") and lesson.get("type") == "video":
                    return lesson
        raise HTTPException(404, "Preview lesson not found.")

    @router.api_route("/samples/{course_id}/{lesson_id}/video", methods=["GET", "HEAD"])
    def public_sample_video(course_id: str, lesson_id: str):
        return play(find_asset(sample_lesson(course_id, lesson_id).get("privateVideoId")))

    @router.get("/samples/{course_id}/{lesson_id}/documents/{index}")
    def public_sample_document(course_id: str, lesson_id: str, index: int):
        resources = sample_lesson(course_id, lesson_id).get("resources") or []
        if index < 0 or index >= len(resources) or not resources[index].get("privateDocumentId"):
            raise HTTPException(404, "Preview document not found.")
        return document(resources[index]["privateDocumentId"])

    @router.post("/uploads", status_code=201, dependencies=[Depends(require_admin)])
    async def upload(request: Request):
        content_type = request.headers.get("content-type", "").split(";", 1)[0].lower()
        if content_type not in VIDEO_TYPES:
            raise HTTPException(415, "Choose an MP4 or WebM video.")
        length = request.headers.get("content-length", "0")
        if not length.isascii() or not length.isdecimal():
            raise HTTPException(400, "Invalid video upload length.")
        if int(length) > VIDEO_LIMIT:
            raise HTTPException(413, "The video exceeds the 100 MB limit.")
        course = request.query_params.get("course")
        if course:
            course_folder(course)
        asset_id = str(uuid4())
        key = (media_key("videos", course, request.query_params.get("name"), asset_id, VIDEO_TYPES[content_type])
               if course else f"videos/{asset_id}{VIDEO_TYPES[content_type]}")
        storage = upload_directory()
        target = storage / (asset_id + VIDEO_TYPES[content_type])
        temporary = storage / (asset_id + ".upload")
        prefix = bytearray()
        size = 0
        try:
            await run_in_threadpool(storage.mkdir, parents=True, exist_ok=True)
            output = await run_in_threadpool(temporary.open, "xb")
            try:
                async for chunk in request.stream():
                    size += len(chunk)
                    if size > VIDEO_LIMIT:
                        raise HTTPException(413, "The video exceeds the 100 MB limit.")
                    prefix.extend(chunk[:max(0, 4096 - len(prefix))])
                    await run_in_threadpool(output.write, chunk)
            finally:
                await run_in_threadpool(output.close)
            if not valid_container(prefix, content_type):
                raise HTTPException(422, "The file does not match the selected video format.")
            await run_in_threadpool(temporary.replace, target)
            if r2_enabled():
                await run_in_threadpool(put_private_file, target, key, content_type)
                if course:
                    await run_in_threadpool(save_media_key, asset_id, key)
        except OSError:
            raise HTTPException(503, "Private lesson video storage is unavailable.") from None
        finally:
            with suppress(OSError):
                await run_in_threadpool(temporary.unlink, missing_ok=True)
            if r2_enabled():
                with suppress(OSError):
                    await run_in_threadpool(target.unlink, missing_ok=True)
        return {"id": asset_id}

    @router.post("/documents/uploads", status_code=201, dependencies=[Depends(require_admin)])
    async def upload_document(request: Request):
        types = {
            "application/pdf": "pdf",
            "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
        }
        kind = types.get(request.headers.get("content-type", "").split(";", 1)[0].lower())
        if not kind:
            raise HTTPException(415, "Choose a PDF or PowerPoint PPTX file.")
        length = request.headers.get("content-length", "0")
        if not length.isascii() or not length.isdecimal():
            raise HTTPException(400, "Invalid document upload length.")
        if int(length) > DOCUMENT_LIMIT:
            raise HTTPException(413, "Documents must be 25 MB or smaller.")
        content = bytearray()
        async for chunk in request.stream():
            if len(content) + len(chunk) > DOCUMENT_LIMIT:
                raise HTTPException(413, "Documents must be 25 MB or smaller.")
            content.extend(chunk)
        pdf = await run_in_threadpool(prepare_document, bytes(content), kind)
        course = request.query_params.get("course")
        if course:
            course_folder(course)
        asset_id = str(uuid4())
        key = (media_key("documents", course, request.query_params.get("name"), asset_id, ".pdf")
               if course else f"documents/{asset_id}.pdf")
        storage = upload_directory()
        temporary = storage / (asset_id + ".upload")
        target = storage / (asset_id + ".pdf")
        try:
            await run_in_threadpool(storage.mkdir, parents=True, exist_ok=True)
            await run_in_threadpool(temporary.write_bytes, pdf)
            await run_in_threadpool(temporary.replace, target)
            if r2_enabled():
                await run_in_threadpool(put_private_file, target, key, "application/pdf")
                if course:
                    await run_in_threadpool(save_media_key, asset_id, key)
        except OSError:
            raise HTTPException(503, "Private document storage is unavailable.") from None
        finally:
            with suppress(OSError):
                await run_in_threadpool(temporary.unlink, missing_ok=True)
            if r2_enabled():
                with suppress(OSError):
                    await run_in_threadpool(target.unlink, missing_ok=True)
        return {"id": asset_id}

    @router.post("/preview/{asset_id}")
    def admin_ticket(asset_id: UUID, request: Request, response: Response, user=Depends(require_admin)):
        find_asset(str(asset_id))
        remember_video_user(request.headers.get("Authorization", "").split()[-1], user, verify_user)
        return authorize_player(request, response, VIDEO_PREFIX + "/preview/" + str(asset_id))

    @router.api_route("/preview/{asset_id}", methods=["GET", "HEAD"])
    def admin_play(asset_id: UUID, request: Request):
        user = verified_video_user(request.cookies.get(VIDEO_COOKIE), verify_user)
        if not check_admin(user):
            raise HTTPException(403, "Admin access required.")
        return play(find_asset(str(asset_id)), request.method)

    @router.post("/courses/{course_id}/lessons/{lesson_id}")
    def student_ticket(course_id: str, lesson_id: str, request: Request, response: Response,
                       user=Depends(current_user)):
        student_asset(course_id, lesson_id, user)
        remember_video_user(request.headers.get("Authorization", "").split()[-1], user, verify_user)
        return authorize_player(request, response, request.url.path)

    @router.api_route("/courses/{course_id}/lessons/{lesson_id}", methods=["GET", "HEAD"])
    def student_play(course_id: str, lesson_id: str, request: Request):
        user = verified_video_user(request.cookies.get(VIDEO_COOKIE), verify_user)
        return play(student_asset(course_id, lesson_id, user), request.method)

    app.include_router(router)
