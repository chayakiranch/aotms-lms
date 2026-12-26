"""Publish the ten original courses and retire the previous catalogue.

Requires generated and verified media. Preview by default. --apply performs live
uploads and publication. --retire-old archives protected courses and deletes
unused courses through the application's normal routes.
"""
import argparse
import importlib.util
import json
import sys
from html import escape
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request as URLRequest, urlopen

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Request
from fastapi.testclient import TestClient

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root / "backend"))
load_dotenv(root / "backend" / ".env")
from admin_authoring import register_admin_authoring
from courses import course_cursor, learning_version, register_course_routes
from lesson_videos import register_lesson_videos
from media_names import lookup_media_key
from media_storage import RemoteAsset, r2_enabled, signed_read

def module(name):
    spec = importlib.util.spec_from_file_location(name, Path(__file__).with_name(name + ".py"))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod

data = module("catalogue-curriculum")
examples = module("catalogue-examples")
assets = root / "backend" / ".venv" / "catalogue-build"
state_path = assets / "upload-state.json"
actor = {"system": True, "email": "Catalogue content migration"}

def admin():
    return actor

def verify(token):
    if token != "admin":
        raise HTTPException(401)
    return actor

def current(request: Request):
    return verify(request.headers.get("authorization", "").removeprefix("Bearer "))

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--retire-old", action="store_true")
    args = parser.parse_args()
    if not args.apply:
        for c in data.COURSES:
            print(c[1], "·", data.CATEGORIES[c[2]][0])
        print("Use --apply to publish; add --retire-old to retire the previous catalogue.")
        return
    if not r2_enabled():
        raise RuntimeError("MEDIA_STORAGE must be r2.")
    for slug, *_ in data.COURSES:
        for path in [assets / slug / "cover.png", assets / slug / "workbook.pdf",
                     *(assets / slug / f"lesson-{i}" / "lesson.mp4" for i in range(1, 4))]:
            if not path.is_file():
                raise RuntimeError(f"Missing asset: {path}")
    with course_cursor() as cursor:
        cursor.execute("select id, revision, archived_at is not null from lms.courses order by id")
        original = cursor.fetchall()
    new_ids = {c[0] for c in data.COURSES}
    state = json.loads(state_path.read_text()) if state_path.exists() else {}
    app = FastAPI()
    invalidate = register_course_routes(app, current, admin)
    register_admin_authoring(app, admin, course_cursor, invalidate)
    register_lesson_videos(app, current, admin, verify, lambda u: True, learning_version)
    http = TestClient(app)
    headers = {"authorization": "Bearer admin"}

    def call(method, path, **kwargs):
        response = http.request(method, path, headers={**headers, **kwargs.pop("headers", {})}, **kwargs)
        if not response.is_success:
            raise RuntimeError(f"{method} {path.split('?')[0]}: HTTP {response.status_code} {response.text[:400]}")
        return response.json() if response.content else None

    def upload(slug, label, path, endpoint, mime):
        cache_key = slug + "/" + label
        if cache_key in state:
            return state[cache_key]
        result = call("POST", endpoint + "?" + urlencode({"course": slug, "name": label}),
                      content=path.read_bytes(), headers={"content-type": mime})
        value = result.get("id") or result.get("featuredImage")
        if not value:
            raise RuntimeError("Upload returned no reference")
        state[cache_key] = value
        state_path.write_text(json.dumps(state, indent=2), encoding="utf-8")
        return value

    categories = {c["slug"]: c["id"] for c in call("GET", "/api/v1/admin/authoring/categories")}
    for slug, (name, description) in data.CATEGORIES.items():
        if slug not in categories:
            categories[slug] = call("POST", "/api/v1/admin/authoring/categories",
                json={"slug": slug, "name": name, "description": description})["id"]
    existing = {r[0]: r for r in original}
    for slug in new_ids & existing.keys():
        record = call("GET", f"/api/v1/admin/courses/{slug}")
        if record["draft"].get("catalogueBuild") != "learning-studio-v1":
            raise RuntimeError(f"An unrelated course already uses {slug}.")

    for slug, title, category, level, prereq, source, lessons in data.COURSES:
        if slug in existing:
            record = call("GET", f"/api/v1/admin/courses/{slug}")
        else:
            folder = assets / slug
            cover = upload(slug, "course-cover", folder / "cover.png",
                           "/api/v1/admin/authoring/course-cover", "image/png")
            info = {"revision": 0, "title": title, "slug": slug, "intro": f"Learn the essentials of {title.lower()} through short demonstrations and practice.",
                "description": f"<p>Three guided lessons, worked examples, a practice workbook and a knowledge check.</p><p>Further reading: <a href=\"{escape(source)}\">Official reference</a>.</p>",
                "featuredImage": cover, "coverChanged": True, "imageAlt": title + " course cover",
                "categoryIds": [categories[category]], "access": "free", "enrollment": "open",
                "accessPeriod": "lifetime", "level": level, "language": "en",
                "outcomes": ["Explain " + l[0].lower() for l in lessons], "requirements": prereq,
                "audience": [level + " learners"], "topics": [title, data.CATEGORIES[category][0]]}
            record = call("POST", "/api/v1/admin/authoring/courses", json=info)
            record["draft"]["catalogueBuild"] = "learning-studio-v1"
            record["draft"]["curriculum"] = []
            for i, (name, points, exercise, answer, question, choices, correct) in enumerate(lessons, 1):
                vid = upload(slug, "video-" + str(i) + "-" + name,
                    folder / f"lesson-{i}" / "lesson.mp4", "/api/v1/private-video/uploads", "video/mp4")
                record["draft"]["curriculum"].append({"id": f"module-{i}", "title": name, "lessons": [
                    {"id": f"video-{i}", "title": name, "type": "video", "minutes": 1,
                     "privateVideoId": vid, "sample": i == 1, "description": "Narrated concepts and a worked example."},
                    {"id": f"reading-{i}", "title": name + " practice notes", "type": "article", "minutes": 3,
                     "text": "\n\n".join([*points, "Worked example: " + examples.EXAMPLES[slug][i-1],
                                          "Practice: " + exercise, "Answer: " + answer])}]})
            pdf = upload(slug, "practice-workbook", folder / "workbook.pdf",
                         "/api/v1/private-video/documents/uploads", "application/pdf")
            questions = [{"id": f"q{i}", "text": lesson[4], "choices": lesson[5], "correct": lesson[6]}
                         for i, lesson in enumerate(lessons, 1)]
            record["draft"]["curriculum"].append({"id": "assessment", "title": "Practice and review", "lessons": [
                {"id": "workbook", "title": "Practice workbook", "type": "pdf", "minutes": 10,
                 "resources": [{"label": title + " workbook", "privateDocumentId": pdf, "mode": "read"}]},
                {"id": "quiz", "title": "Knowledge check", "type": "quiz", "minutes": 3,
                 "assessment": {"questions": questions}}]})
            record = call("PUT", f"/api/v1/admin/courses/{slug}/draft",
                          json={"revision": record["revision"], "version": record["draft"]})
        if record["status"] != "published":
            record = call("POST", f"/api/v1/admin/courses/{slug}/publish", json={"revision": record["revision"]})
        for section in record["published"]["curriculum"]:
            for lesson in section["lessons"]:
                ids = [lesson["privateVideoId"]] if lesson.get("privateVideoId") else []
                ids += [r["privateDocumentId"] for r in lesson.get("resources", []) if r.get("privateDocumentId")]
                for asset in ids:
                    key = lookup_media_key(asset)
                    if not key or f"/{slug}/" not in key:
                        raise RuntimeError(f"Incorrect R2 mapping for {slug}")
                    with urlopen(URLRequest(signed_read(RemoteAsset(key)), headers={"Range": "bytes=0-1023",
                            "User-Agent": "Mozilla/5.0"}), timeout=30) as response:
                        if response.status != 206 or not response.read():
                            raise RuntimeError("Private range read failed")
        print("Published and verified", title, flush=True)

    if args.retire_old:
        for slug, revision, archived in original:
            if slug in new_ids:
                continue
            record = call("GET", f"/api/v1/admin/courses/{slug}")
            if record["revision"] != revision:
                raise RuntimeError(f"Old course changed during build: {slug}; review before retiring.")
            if record["canDeleteDraft"]:
                call("DELETE", f"/api/v1/admin/courses/{slug}", json={"revision": revision})
                print("Deleted unused draft", slug, flush=True)
                continue
            if not archived:
                record = call("POST", f"/api/v1/admin/courses/{slug}/archive", json={"revision": revision})
            record = call("GET", f"/api/v1/admin/courses/{slug}")
            if record.get("canDeleteArchived"):
                call("DELETE", f"/api/v1/admin/courses/{slug}/archived", json={"revision": record["revision"]})
                print("Deleted unused course", slug, flush=True)
            else:
                print("Archived course with learner records", slug, flush=True)

if __name__ == "__main__":
    main()
