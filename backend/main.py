import json
import logging
import os
import re
from concurrent.futures import Future
from threading import Lock
from pathlib import Path
from typing import Annotated
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen
from uuid import UUID
import jwt

from dotenv import load_dotenv
from fastapi import Depends, FastAPI, HTTPException, Request as FastAPIRequest, Response
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from fastapi.staticfiles import StaticFiles
from starlette.middleware.gzip import GZipMiddleware
from starlette.exceptions import HTTPException as StarletteHTTPException

from admin_authoring import register_admin_authoring
from admin_commerce import register_admin_commerce
from admin_review import register_admin_review
from admin_overview import register_admin_overview
from admin_dashboard import clear_dashboard_cache, register_admin_dashboard
from courses import course_cursor, course_read_cursor, learning_version, private_lesson_video, register_course_routes, requires_pass
from fast_auth import verified_claims, warm_signing_keys
from lesson_videos import VIDEO_COOKIE, VIDEO_PREFIX, register_lesson_videos
from accounts import get_profile, register_accounts
from student_dashboard import register_student_dashboard
from learner_activity import register_learner_activity
from payments import register_payments
from platform_settings import register_platform_settings
from audit_log import record_audit_event, register_audit_routes
from course_certificates import register_certificates
from course_community import register_course_community
from compiler import register_compiler
from study_planner import register_study_planner
from support_center import register_support_center
from user_roles import read_user_role, register_user_roles

BACKEND_DIR = Path(__file__).resolve().parent
FRONTEND_DIR = BACKEND_DIR.parent / "frontend"
load_dotenv(BACKEND_DIR / ".env")

app = FastAPI(title="ATOMS LMS")


@app.on_event("startup")
def warm_auth_keys():
    try:
        project_url, _ = supabase_config()
        warm_signing_keys(project_url)
    except HTTPException:
        pass
bearer = HTTPBearer(auto_error=False)
ADMIN_COOKIE = "aotms_admin_session"
_auth_logger = logging.getLogger("lms.auth")
LOGIN_PAGE = "/student/html/login.html"


def supabase_config() -> tuple[str, str]:
    project_url = os.getenv("SUPABASE_URL", "").strip().rstrip("/")
    publishable_key = os.getenv("SUPABASE_PUBLISHABLE_KEY", "").strip()
    if not re.fullmatch(r"https://[a-z0-9]+\.supabase\.co", project_url) or not publishable_key.startswith("sb_publishable_"):
        raise HTTPException(status_code=503, detail="Sign-in is unavailable.")

    return project_url, publishable_key


@app.get("/healthz", include_in_schema=False)
def healthz():
    return {"status": "ok"}


@app.get("/api/v1/auth/config")
def auth_config(response: Response) -> dict[str, str]:
    project_url, publishable_key = supabase_config()
    response.headers["Cache-Control"] = "no-store"
    return {"supabaseUrl": project_url, "supabasePublishableKey": publishable_key}


def current_user(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
    request: FastAPIRequest,
) -> dict[str, str]:
    user = verify_user(credentials.credentials if credentials else None)
    path = request.url.path
    if is_admin(user) and (
        path.startswith("/api/v1/me/") or
        (request.method not in ("GET", "HEAD", "OPTIONS") and
         any(path.startswith(prefix) for prefix in (
             "/api/v1/courses/", "/api/v1/compiler/", "/api/v1/community/",
             "/api/v1/private-video/courses/", "/api/v1/reports"
         )))
    ):
        raise HTTPException(403, "Student records are disabled for administrators.")
    if path.startswith("/api/v1/courses/") and path.endswith("/learning"):
        return {**user, "role": "admin" if is_admin(user) else "student"}
    return user


_verification_lock = Lock()
_verifications: dict[str, Future] = {}


def verify_user(token: str | None) -> dict[str, str]:
    if not token:
        return _verify_user_remote(token)
    # Share only a verification already in flight. Completed results are never cached.
    with _verification_lock:
        pending = _verifications.get(token)
        owner = pending is None
        if owner:
            pending = Future()
            _verifications[token] = pending
    if not owner:
        return dict(pending.result())
    try:
        result = _verify_user_remote(token)
        # FIX: USER-ROLES — resolve authorization from protected storage on every request.
        with course_read_cursor() as cursor:
            result["role"] = read_user_role(cursor, result["id"])
        pending.set_result(result)
        return dict(result)
    except Exception as error:
        pending.set_exception(error)
        raise
    finally:
        with _verification_lock:
            _verifications.pop(token, None)


def _verify_user_remote(token: str | None) -> dict[str, str]:
    unauthorized = HTTPException(
        status_code=401, detail="Sign-in required.", headers={"WWW-Authenticate": "Bearer"}
    )
    if not token:
        raise unauthorized

    project_url, publishable_key = supabase_config()
    try:
        claims = verified_claims(token, project_url)
        if claims is not None:
            try:
                user_id = str(UUID(claims["sub"]))
            except (ValueError, TypeError, KeyError):
                raise unauthorized from None
            # Check current account status on every request, including admins.
            with course_read_cursor() as cursor:
                cursor.execute("""select email, email_confirmed_at is not null,
                    coalesce(banned_until > now(), false)
                    from auth.users where id=%s::uuid and deleted_at is null""", (user_id,))
                account = cursor.fetchone()
            if not account or not account[1]:
                # FIX: QA-006 — distinguish account-state failures without logging identity.
                _auth_logger.warning("auth_account_rejected reason=unconfirmed_or_missing")
                raise unauthorized
            if account[2]:
                raise HTTPException(403, "Your account is suspended.")
            return {"id": user_id, "email": account[0] or ""}
    except jwt.InvalidTokenError as error:
        # FIX: QA-006 — log only the exception class, never the token or claims.
        _auth_logger.warning("auth_token_rejected reason=%s", type(error).__name__)
        raise unauthorized from None
    request = Request(
        f"{project_url}/auth/v1/user",
        headers={"apikey": publishable_key, "Authorization": f"Bearer {token}"},
    )
    try:
        with urlopen(request, timeout=5) as result:
            user = json.load(result)
    except HTTPError as error:
        if error.code in (400, 401, 403):
            # FIX: QA-006 — record only the remote status, never request headers.
            _auth_logger.warning("auth_remote_rejected status=%s", error.code)
            raise unauthorized from error
        raise HTTPException(status_code=503, detail="Session check is unavailable.") from error
    except (URLError, TimeoutError, ValueError) as error:
        raise HTTPException(status_code=503, detail="Session check is unavailable.") from error

    if not isinstance(user, dict) or not user.get("id") or not user.get("email_confirmed_at"):
        raise unauthorized
    # Legacy-token verification must enforce the same account checks for
    # administrators and students as the local signature-verification path.
    with course_cursor() as cursor:
        cursor.execute("""select email_confirmed_at is not null,
            coalesce(banned_until > now(), false)
            from auth.users where id=%s::uuid and deleted_at is null""", (user["id"],))
        account = cursor.fetchone()
        if not account or not account[0]:
            raise unauthorized
        if account[1]:
            raise HTTPException(403, "Your account is suspended.")
    return {"id": user["id"], "email": user.get("email") or ""}


def is_admin(user: dict[str, str]) -> bool:
    # FIX: USER-ROLES — roles come from the server, never user metadata or JWT role claims.
    return user.get("role") in ("admin", "owner")


def require_admin(user: Annotated[dict[str, str], Depends(current_user)]) -> dict[str, str]:
    if not is_admin(user):
        raise HTTPException(status_code=403, detail="Admin access required.")
    return user


@app.get("/api/v1/auth/session")
def student_session(
    response: Response, user: Annotated[dict[str, str], Depends(current_user)], profile: bool = False
):
    response.headers["Cache-Control"] = "no-store"
    user = {**user, "role": "admin" if is_admin(user) else "student"}
    if profile:
        with course_cursor() as cursor:
            return {**user, "account": get_profile(cursor, user)}
    return user


@app.post("/api/v1/auth/session")
def create_portal_session(
    request: FastAPIRequest,
    response: Response,
    credentials: Annotated[HTTPAuthorizationCredentials, Depends(bearer)],
    user: Annotated[dict[str, str], Depends(current_user)],
) -> dict[str, str]:
    response.headers["Cache-Control"] = "no-store"
    if is_admin(user):
        set_admin_cookie(request, response, credentials.credentials)
        try:
            with course_cursor() as cursor:
                record_audit_event(
                    cursor, user, "Security", "Successful admin login", "Admin Portal",
                    target_id=user.get("id"), details={"summary": "Authenticated admin session started"},
                    dedup_seconds=60,
                )
        except Exception:
            pass
        return {"portal": "admin"}
    response.delete_cookie(ADMIN_COOKIE, path="/admin")
    try:
        with course_cursor() as cursor:
            record_audit_event(
                cursor, user, "Accounts", "User login", "Student Portal",
                target_id=user.get("id"), entity_type="user", action_key="user.login",
                actor_role="student", details={"summary": "Verified student session started"},
                dedup_seconds=300,
            )
    except Exception:
        pass
    return {"portal": "student"}


@app.get("/api/v1/admin/session")
def admin_session(
    response: Response, user: Annotated[dict[str, str], Depends(require_admin)]
) -> dict[str, str]:
    response.headers["Cache-Control"] = "no-store"
    return user


@app.post("/api/v1/admin/session", status_code=204)
def start_admin_session(
    request: FastAPIRequest,
    response: Response,
    credentials: Annotated[HTTPAuthorizationCredentials, Depends(bearer)],
    user: Annotated[dict[str, str], Depends(require_admin)],
) -> None:
    set_admin_cookie(request, response, credentials.credentials)
    try:
        with course_cursor() as cursor:
            record_audit_event(
                cursor, user, "Security", "Successful admin login", "Admin Portal",
                target_id=user.get("id"), details={"summary": "Admin session cookie issued"},
                dedup_seconds=60,
            )
    except Exception:
        pass
    response.headers["Cache-Control"] = "no-store"


def set_admin_cookie(request: FastAPIRequest, response: Response, token: str) -> None:
    response.set_cookie(
        ADMIN_COOKIE, token, max_age=3600, httponly=True,
        secure=request.url.scheme == "https" or os.getenv("APP_ENV") == "production",
        samesite="strict", path="/admin",
    )


@app.delete("/api/v1/admin/session", status_code=204)
def end_admin_session(request: FastAPIRequest, response: Response) -> None:
    try:
        token = request.cookies.get(ADMIN_COOKIE)
        if token:
            user = verify_user(token)
            if is_admin(user):
                with course_cursor() as cursor:
                    record_audit_event(
                        cursor, user, "Security", "Admin logged out", "Admin Portal",
                        target_id=user.get("id"), details={"summary": "Administrator signed out"},
                        dedup_seconds=10,
                    )
    except Exception:
        pass
    clear_dashboard_cache()
    response.delete_cookie(ADMIN_COOKIE, path="/admin")
    response.delete_cookie(VIDEO_COOKIE, path=VIDEO_PREFIX)
    response.headers["Cache-Control"] = "no-store"


@app.middleware("http")
async def protect_admin_pages(request: FastAPIRequest, call_next):
    if request.url.path == "/admin" or request.url.path.startswith("/admin/"):
        try:
            await run_in_threadpool(
                lambda: require_admin(verify_user(request.cookies.get(ADMIN_COOKIE)))
            )
        except HTTPException as error:
            if error.status_code == 503:
                return JSONResponse({"detail": error.detail}, status_code=503)
            if request.url.path == "/admin" or request.url.path.startswith("/admin/html/"):
                # Restore the verified cookie at the requested URL without a visible redirect page.
                return FileResponse(
                    FRONTEND_DIR / "student" / "html" / "session-recovery.html",
                    media_type="text/html", headers={"Cache-Control": "no-store", "Vary": "Cookie"},
                )
            return JSONResponse({"detail": "Admin sign-in required."}, status_code=401,
                                headers={"Cache-Control": "no-store"})
        response = await call_next(request)
        response.headers["Cache-Control"] = "no-store"
        return response
    return await call_next(request)


@app.middleware("http")
async def security_headers(request: FastAPIRequest, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
    response.headers.setdefault("Content-Security-Policy", "object-src 'none'; base-uri 'self'; frame-ancestors 'self'")
    response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
    return response


@app.get("/", include_in_schema=False)
def open_landing() -> RedirectResponse:
    return RedirectResponse("/student/html/index.html")


@app.get("/student/html/admin-login.html", include_in_schema=False)
def open_login() -> RedirectResponse:
    return RedirectResponse(LOGIN_PAGE)


@app.get("/admin", include_in_schema=False)
def open_admin() -> RedirectResponse:
    return RedirectResponse("/admin/html/index.html")


@app.get("/favicon.ico", include_in_schema=False)
def open_favicon() -> RedirectResponse:
    return RedirectResponse("/shared/assets/logo-icon.png")


# Keep existing bookmarks and open tabs working through the admin migration.
@app.get("/admin/rebuild/{filename}", include_in_schema=False)
def redirect_rebuilt_admin(filename: str, request: FastAPIRequest):
    suffix = filename.rsplit(".", 1)[-1]
    folders = {"html": "html", "js": "js", "css": "css"}
    if suffix not in folders or not (FRONTEND_DIR / "admin" / folders[suffix] / filename).is_file():
        raise HTTPException(404, "Admin page not found.")
    query = "?" + request.url.query if request.url.query else ""
    return RedirectResponse(f"/admin/{folders[suffix]}/{filename}{query}")


@app.get("/admin/html/{filename}", include_in_schema=False)
def redirect_legacy_admin(filename: str, request: FastAPIRequest):
    legacy = {"admin.html": "index.html", "students.html": "learners.html",
              "payments.html": "orders.html", "activity.html": "learner-log.html",
              "course-editor.html": "course.html"}
    if filename in legacy:
        query = "?" + request.url.query if request.url.query else ""
        return RedirectResponse(f"/admin/html/{legacy[filename]}{query}")
    # Canonical admin documents remain protected by the admin middleware.
    target = FRONTEND_DIR / "admin" / "html" / filename
    if not target.is_file() or target.suffix != ".html":
        raise HTTPException(404, "Admin page not found.")
    return FileResponse(target)


invalidate_public_courses = register_course_routes(app, current_user, require_admin)
register_certificates(app, current_user, course_cursor, requires_pass, require_admin)
register_course_community(app, current_user, require_admin, is_admin, invalidate_public_courses)
register_compiler(app, current_user)
register_study_planner(app, current_user)
register_lesson_videos(app, current_user, require_admin, verify_user, is_admin, learning_version, private_lesson_video)
register_accounts(app, current_user, require_admin, course_cursor)
register_user_roles(app, require_admin, course_cursor)
register_student_dashboard(app, current_user, course_cursor)
register_learner_activity(app, current_user, require_admin, course_cursor)
register_admin_overview(app, require_admin, course_cursor)
register_admin_dashboard(app, require_admin, course_cursor)
register_admin_authoring(app, require_admin, course_cursor, invalidate_public_courses)
register_admin_commerce(app, require_admin, course_cursor)
register_admin_review(app, current_user, require_admin, course_cursor, invalidate_public_courses)
register_payments(app, current_user, require_admin, course_cursor)
register_platform_settings(app, require_admin, course_cursor, clear_dashboard_cache)
register_audit_routes(app, require_admin, course_cursor)
register_support_center(app, current_user, is_admin, course_cursor)


class PublicFiles(StaticFiles):
    """Compress static source files only. Keep media byte ranges and API routes independent."""

    compressible = (".html", ".css", ".js", ".svg", ".glb")

    async def get_response(self, path, scope):
        normalized = os.path.normpath(path).replace("\\", "/").casefold()
        if normalized == "assets/certificates" or normalized.startswith("assets/certificates/"):
            raise HTTPException(404, "Not found.")
        try:
            response = await super().get_response(path, scope)
        except StarletteHTTPException as error:
            url = scope["path"]
            # FIX: QA-002 — serve the branded document for missing student pages.
            # Missing assets and API routes retain their normal error responses.
            if (error.status_code == 404 and scope["method"] in ("GET", "HEAD")
                    and url.startswith("/student/") and
                    (url.endswith(".html") or "." not in url.rsplit("/", 1)[-1]
                     or any(key == b"accept" and b"text/html" in value.lower()
                            for key, value in scope["headers"]))):
                return FileResponse(FRONTEND_DIR / "student" / "html" / "404.html",
                                    status_code=404, headers={"Cache-Control": "no-cache"})
            raise
        url = scope["path"]
        if response.status_code in (200, 206, 304):
            if url.endswith(".html"):
                # Revalidate HTML entry points before reusing versioned asset links.
                response.headers["Cache-Control"] = "no-cache"
            elif url.startswith("/student/assets/landing/"):
                response.headers["Cache-Control"] = "public, max-age=86400"
            elif url.startswith(("/student/vendor/three-r180/", "/student/vendor/gsap-3.13.0/", "/student/vendor/supabase-js-2.120.1/")):
                response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
        if url.endswith(self.compressible) and response.status_code != 206:
            # GZipMiddleware adds Vary to encoded responses. Cover revalidation too.
            if response.status_code == 304 or scope["method"] == "HEAD":
                response.headers.add_vary_header("Accept-Encoding")
            if "etag" in response.headers and not response.headers["etag"].startswith("W/"):
                response.headers["etag"] = "W/" + response.headers["etag"]
        return response

    async def __call__(self, scope, receive, send):
        serve = super().__call__
        if (scope["method"] == "GET" and scope["path"].endswith(self.compressible)
                and not any(key == b"range" for key, _ in scope["headers"])):
            serve = GZipMiddleware(serve, minimum_size=1024, compresslevel=4)
        await serve(scope, receive, send)


app.mount("/admin", StaticFiles(directory=FRONTEND_DIR / "admin"), name="admin")
app.mount("/student", PublicFiles(directory=FRONTEND_DIR / "student"), name="student")
app.mount("/shared", PublicFiles(directory=FRONTEND_DIR / "shared"), name="shared")
