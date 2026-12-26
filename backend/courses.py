import json
import os
from uuid import UUID, uuid4
from final_exams import exam_rules, register_exam_routes
from collections import OrderedDict
from contextlib import contextmanager
from threading import Lock
from time import monotonic
from typing import Annotated, Literal
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, HTTPException, Path, Query, Request, Response
from pg8000 import dbapi
from pydantic import BaseModel, Field, JsonValue, StringConstraints, ValidationError

from database import database_cursor, database_read_cursor
from course_certificates import certificate_requirements, certificate_template, issue_certificate
from lesson_videos import video_file, document_file, prime_video_session
from cloudflare_stream import require_ready_stream
from database import set_admin_actor

CourseId = Annotated[str, Path(pattern=r"^[a-z0-9]+(-[a-z0-9]+)*$", max_length=80)]
LessonId = Annotated[str, StringConstraints(strip_whitespace=True, pattern=r"^[A-Za-z0-9][A-Za-z0-9_-]*$", max_length=80)]
Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=180)]
LessonType = Literal["article", "video", "pdf", "code", "quiz", "exam"]
COURSE_COLUMNS = "id, draft, published, revision, updated_at, published_at, archived_at, ever_published"


class Revision(BaseModel):
    revision: Annotated[int, Field(strict=True, ge=0, le=2_147_483_646)]


class Draft(Revision):
    version: dict[str, JsonValue]


class LecturerPayload(BaseModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
    title: Annotated[str, StringConstraints(strip_whitespace=True, max_length=120)] = ""
    department: Annotated[str, StringConstraints(strip_whitespace=True, max_length=120)] = ""
    bio: Annotated[str, StringConstraints(strip_whitespace=True, max_length=3000)] = ""
    photoUrl: Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)] = ""
    profileUrl: Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)] = ""
    active: bool = True


class PracticeAnswers(BaseModel):
    answers: list[int | None] = Field(max_length=500)
    publishedAt: str


class LessonProgress(BaseModel):
    lessonId: LessonId
    done: bool | None = None


class BrowserProgress(BaseModel):
    completed: list[LessonId] = Field(max_length=10_000)


class CodingCase(BaseModel):
    input: Annotated[str, Field(max_length=4000)]
    expected: Annotated[str, Field(max_length=8000)]


class CodingCases(BaseModel):
    sampleTests: list[CodingCase] = Field(default_factory=list, max_length=5)
    hiddenTests: list[CodingCase] = Field(default_factory=list, max_length=10)


def requires_pass(version, lesson):
    if lesson["type"] == "code":
        code = lesson.get("code") or {}
        has_tests = bool(code.get("sampleTests") or code.get("hiddenTests") or code.get("expected"))
        return has_tests and (version.get("completion") or {}).get("code") is not False
    setting = {"quiz": "quizzes", "exam": "exam"}.get(lesson["type"])
    return setting is not None and (version.get("completion") or {}).get(setting) is not False


def progress_snapshot(version, rows):
    valid_ids = {lesson["id"] for module in version["curriculum"] for lesson in module["lessons"]}
    progress = {lesson_id: {"done": done, "passed": passed}
                for lesson_id, done, passed, _ in rows if lesson_id in valid_ids}
    viewed = [(viewed_at, lesson_id) for lesson_id, _, _, viewed_at in rows
              if viewed_at is not None and lesson_id in valid_ids]
    return {"lessons": progress, "lastLessonId": max(viewed)[1] if viewed else None}


class Lesson(BaseModel):
    id: LessonId
    title: Title
    type: LessonType
    minutes: Annotated[int, Field(ge=0, le=1440)] = 0
    sample: bool = False
    description: str = Field(default="", max_length=1000)
    requiredForCertificate: bool | None = None


class Module(BaseModel):
    id: LessonId
    title: Title
    lessons: list[Lesson] = Field(min_length=1, max_length=100)
    requiredForCertificate: bool | None = None


class Publication(BaseModel):
    title: Title
    intro: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=3000)]
    access: Literal["free", "paid"]
    enrollment: Literal["open", "closed", "coming-soon"]
    price: Annotated[float, Field(ge=0, le=10_000_000, allow_inf_nan=False)] | None = None
    accessPeriod: Literal["lifetime", "limited"] = "lifetime"
    accessDays: int | None = Field(default=None, ge=1, le=3650)
    lecturerIds: list[str] = Field(default_factory=list, max_length=20)
    curriculum: list[Module] = Field(min_length=1, max_length=100)


@contextmanager
def course_cursor():
    url = os.getenv("COURSE_DATABASE_URL") or os.getenv("RECOVERY_DATABASE_URL", "")
    ca_file = os.getenv("COURSE_DB_CA_FILE") or os.getenv("RECOVERY_DB_CA_FILE") or None
    try:
        with database_cursor(url, ca_file, reuse=True) as cursor:
            yield cursor
    except dbapi.Error:
        raise HTTPException(503, "Course storage is temporarily unavailable.") from None


@contextmanager
def course_read_cursor():
    url = os.getenv("COURSE_DATABASE_URL") or os.getenv("RECOVERY_DATABASE_URL", "")
    ca_file = os.getenv("COURSE_DB_CA_FILE") or os.getenv("RECOVERY_DB_CA_FILE") or None
    try:
        with database_read_cursor(url, ca_file) as cursor:
            yield cursor
    except dbapi.Error:
        raise HTTPException(503, "Course storage is temporarily unavailable.") from None


# Cache only published course content. Enrollment and progress are read on every
# request; the database publication timestamp determines whether content is fresh.
_learning_content = OrderedDict()
_learning_content_lock = Lock()


def cached_learning_content(course_id):
    with _learning_content_lock:
        entry = _learning_content.get(course_id)
        if entry:
            _learning_content.move_to_end(course_id)
        return entry


def remember_learning_content(course_id, published_at, version):
    if published_at is None:
        return
    with _learning_content_lock:
        _learning_content[course_id] = (published_at, version)
        _learning_content.move_to_end(course_id)
        while len(_learning_content) > 32:
            _learning_content.popitem(last=False)


def course_record(row):
    course_id, draft, published, revision, updated_at, published_at, archived_at, ever_published = row
    return {
        "id": course_id, "draft": draft, "published": published, "revision": revision,
        "updatedAt": updated_at, "publishedAt": published_at,
        "status": "archived" if archived_at else "published" if published else "draft",
        "canDeleteDraft": not archived_at and not ever_published and published is None,
    }


def require_course(row):
    if row is None:
        raise HTTPException(404, "Course not found.")
    return row


def require_revision(row, revision: int):
    if row[3] != revision:
        raise HTTPException(409, "The course has changed. Refresh it before saving.")


def publication_data(version: dict) -> dict:
    cleaned = dict(version)
    cleaned["accessPeriod"] = cleaned.get("accessPeriod") or "lifetime"
    if cleaned["accessPeriod"] == "lifetime":
        cleaned["accessDays"] = None
    try:
        publication = Publication.model_validate(cleaned)
    except ValidationError:
        raise HTTPException(422, "Provide a title, introduction, access settings and a titled curriculum with stable lesson IDs.") from None
    if publication.access == "paid" and not publication.price:
        raise HTTPException(422, "Set a positive price for a paid course.")
    if publication.accessPeriod == "limited" and publication.accessDays is None:
        raise HTTPException(422, "Set an access period from 1 to 3650 days.")
    module_ids = [module.id for module in publication.curriculum]
    lesson_ids = [lesson.id for module in publication.curriculum for lesson in module.lessons]
    if len(module_ids) != len(set(module_ids)) or len(lesson_ids) != len(set(lesson_ids)):
        raise HTTPException(422, "Modules and lessons must have unique IDs within the course.")
    for module in version["curriculum"]:
        for lesson in module["lessons"]:
            if lesson.get("sample") and lesson.get("type") != "video":
                raise HTTPException(422, "Only video lessons can be selected for free preview.")
            resources = lesson.get("resources")
            if lesson.get("type") == "pdf" and (
                not isinstance(resources, list) or not resources or any(
                    not isinstance(r, dict) or not r.get("privateDocumentId") for r in resources
                )
            ):
                raise HTTPException(422, "Upload a PDF or PowerPoint document for each document lesson.")
            if isinstance(lesson.get("code"), dict):
                try:
                    CodingCases.model_validate(lesson["code"])
                except ValidationError:
                    raise HTTPException(422, "Use up to five sample and ten hidden coding tests with valid inputs and outputs.") from None
            if lesson.get("videoAsset") or (isinstance(resources, list) and any(
                isinstance(resource, dict) and resource.get("asset") for resource in resources
            )):
                raise HTTPException(422, "Replace browser-only lesson uploads with hosted media before publishing.")
            if lesson.get("privateVideoId") and not video_file(lesson["privateVideoId"]):
                raise HTTPException(422, "Reupload the missing private lesson video before publishing.")
            if lesson.get("streamVideoId"):
                if lesson.get("privateVideoId") or lesson.get("video"):
                    raise HTTPException(422, "Choose one video source per lesson.")
                require_ready_stream(lesson["streamVideoId"])
            if isinstance(resources, list) and any(
                isinstance(r, dict) and r.get("privateDocumentId") and not document_file(r["privateDocumentId"])
                for r in resources
            ):
                raise HTTPException(422, "A private lesson document is missing.")
    meta = publication.model_dump(exclude={"curriculum"})
    if publication.access == "free":
        meta["price"] = 0
    elif not (isinstance(publication.price, (int, float)) and publication.price > 0):
        raise HTTPException(422, "Set a positive selling price before publishing a paid course.")
    snapshots = []
    for model, raw_module in zip(publication.curriculum, version["curriculum"]):
        snapshots.append({
            "id": model.id, "title": model.title,
            "requiredForCertificate": model.requiredForCertificate,
            "lessons": [
                {**raw, **lesson.model_dump()}
                for lesson, raw in zip(model.lessons, raw_module["lessons"])
            ],
        })
    snapshot = {**version, **meta, "curriculum": snapshots}
    if snapshot.get("certificateTemplate") is not None:
        try:
            snapshot["certificateTemplate"] = certificate_template(snapshot["certificateTemplate"])
        except ValueError as error:
            raise HTTPException(422, str(error)) from None
    if (snapshot.get("completion") or {}).get("certificate") is True:
        requirements = certificate_requirements(snapshot, requires_pass)
        if not requirements:
            raise HTTPException(422, "Select at least one certificate requirement.")
    for module in snapshot["curriculum"]:
        for lesson in module["lessons"]:
            assessment = lesson.get("assessment")
            if lesson["type"] == "exam" and isinstance(assessment, dict) and assessment.get("bankMode") == "course":
                bank = snapshot.get("questionBank")
                if not isinstance(bank, list) or not 1 <= len(bank) <= 500:
                    raise HTTPException(422, "Add questions to the course question bank before publishing the exam.")
                questions = practice_questions({"assessment": {"questions": bank}})
                if len(questions) != len(bank) or any(
                    not isinstance(q.get("id"), str) or not q["id"] for q in questions
                ) or len({q["id"] for q in questions}) != len(questions):
                    raise HTTPException(422, "The course question bank contains invalid or duplicate questions.")
                if type(assessment.get("count")) is not int or not 1 <= assessment["count"] <= len(questions):
                    raise HTTPException(422, "Set the random exam question count within the course bank size.")
                # Publish a consistent snapshot of the entire course bank. Each
                # exam attempt samples this snapshot on the server.
                lesson["assessment"] = {**assessment, "questions": [dict(q) for q in questions]}
            if lesson["type"] == "exam" and exam_rules(lesson, practice_questions) is None:
                raise HTTPException(422, "Provide a valid final exam question bank and settings.")
    return snapshot


def course_summary(course_id: str, version: dict, published_at) -> dict:
    return {
        "id": course_id, "title": version["title"], "intro": version["intro"],
        "access": version["access"], "enrollment": version["enrollment"],
        "price": version["price"], "compareAtPrice": version.get("compareAtPrice"), "publishedAt": published_at,
        "featured": version.get("featured") is True,
        "duration": version.get("duration") or "",
        "certificateAvailable": (version.get("completion") or {}).get("certificate") is True,
        "lessonCount": sum(len(module["lessons"]) for module in version["curriculum"]),
        "facts": version.get("facts") or [],
        "level": version.get("level") or next(iter(version.get("facts") or []), ""),
        "categoryIds": version.get("categoryIds") or [],
        "catalogueImage": version.get("catalogueImage") or version.get("featuredImage") or "",
    }


def catalogue_category_fields(version, categories):
    """Resolve published category assignments against the current catalogue taxonomy."""
    assigned = [categories[id] for id in version.get("categoryIds", []) if id in categories]
    facts = list(version.get("facts") or [])
    if "categoryIds" in version:
        facts += [""] * max(0, 3 - len(facts))
        facts[2] = ", ".join(item["name"] for item in assigned)
    return {"categoryIds": [item["id"] for item in assigned], "categories": assigned, "facts": facts}


def catalogue_category_directory(cursor):
    cursor.execute("select id::text,name,slug from lms.course_categories order by position,id")
    return {r[0]: {"id": r[0], "name": r[1], "slug": r[2]} for r in cursor.fetchall()}


def course_outline(course_id: str, version: dict, published_at, enrolled: bool = False) -> dict:
    public_fields = (
        "subtitle", "language", "duration", "description", "descriptionBlocks", "requirements",
        "prerequisiteMode", "outcomes", "audience", "includes", "includeItems", "instructor", "lecturers",
        "instructorBio", "instructorLink", "instructorPhoto", "cover", "coverLabel", "featuredImage",
        "coverPosition", "imageAlt", "sampleVideo", "sampleCaptions", "accessPeriod", "accessDays", "accessTerms",
        "hidden", "hiddenFacts", "extraFacts", "sectionOrder", "sectionVisibility", "completion", "sections", "resources",
        "support", "supportLabel", "topics", "topicLinks", "jumpLinks", "relatedCourses", "relatedMode", "faqs",
        "projectOverview", "projectImages", "projects", "primaryPreviewId", "previewOrder",
    )
    result = {field: version[field] for field in public_fields if field in version}
    result.update(course_summary(course_id, version, published_at))
    result["curriculum"] = [
        {"id": module["id"], "title": module["title"], "lessons": [
            lesson_content(lesson, enrolled) if enrolled or (lesson["sample"] and lesson["type"] == "video") else lesson_summary(lesson)
            for lesson in module["lessons"]
        ]}
        for module in version["curriculum"]
    ]
    return result


def lesson_summary(lesson: dict) -> dict:
    return {**{field: lesson[field] for field in ("id", "title", "type", "minutes")},
            "sample": bool(lesson.get("sample") and lesson["type"] == "video"),
            "description": lesson.get("description", "")}


def safe_url(value) -> str:
    if not isinstance(value, str) or any(character.isspace() for character in value):
        return ""
    try:
        url = urlsplit(value)
        if url.scheme == "https" and url.hostname and not url.username and not url.password:
            return value
    except ValueError:
        pass
    return ""


def lesson_content(lesson: dict, enrolled: bool = False) -> dict:
    result = lesson_summary(lesson)
    if lesson["type"] == "quiz":
        questions = practice_questions(lesson)
        result["assessment"] = {"questions": [
            {"text": question["text"], "choices": question["choices"]} for question in questions
        ]}
        return result
    if lesson["type"] == "exam":
        if enrolled:
            result["assessment"] = exam_rules(lesson, practice_questions)
        return result
    result["text"] = lesson.get("text") if isinstance(lesson.get("text"), str) else ""
    for field in ("video", "poster", "captions"):
        result[field] = safe_url(lesson.get(field))
    if enrolled and lesson.get("privateVideoId"):
        result["privateVideoId"] = lesson["privateVideoId"]
    if enrolled and lesson.get("streamVideoId"):
        result["streamVideoId"] = lesson["streamVideoId"]
    blocks = lesson.get("blocks")
    result["blocks"] = [
        {**{field: block[field] for field in (
            "type", "text", "label", "alt", "icon", "alignment", "spacing", "tone"
        ) if isinstance(block.get(field), str)}, "url": safe_url(block.get("url"))}
        for block in blocks if isinstance(block, dict) and isinstance(block.get("type"), str)
    ] if isinstance(blocks, list) else []
    resources = lesson.get("resources")
    result["resources"] = [
        {"label": item.get("label") if isinstance(item.get("label"), str) else "", "url": url}
        for item in resources if isinstance(item, dict) and (url := safe_url(item.get("url")))
    ] if isinstance(resources, list) else []
    if enrolled and isinstance(resources, list):
        result["resources"] = [
            {"label": item.get("label", ""), "privateDocumentId": item["privateDocumentId"]}
            if item.get("privateDocumentId") and document_file(item["privateDocumentId"])
            else {"label": item.get("label", ""), "url": safe_url(item.get("url"))}
            for item in resources if isinstance(item, dict)
            and (safe_url(item.get("url")) or (item.get("privateDocumentId") and document_file(item["privateDocumentId"])))
        ]
    code = lesson.get("code")
    if isinstance(code, dict):
        result["code"] = {field: code[field] for field in ("language", "instructions", "starter", "input",
                                                            "description", "inputFormat", "outputFormat", "constraints")
                          if isinstance(code.get(field), str)}
        result["code"]["sampleTests"] = [case.model_dump() for case in CodingCases.model_validate(code).sampleTests]
    if not enrolled and lesson.get("sample"):
        result["samplePrivateVideo"] = bool(lesson.get("privateVideoId"))
        result["sampleStreamVideo"] = bool(lesson.get("streamVideoId"))
        result["samplePrivateDocuments"] = [
            {"index": index, "label": resource.get("label", "Document")}
            for index, resource in enumerate(resources or [])
            if isinstance(resource, dict) and resource.get("privateDocumentId")
        ]
    result["supportingTypes"] = lesson.get("supportingTypes", [])
    return result


def practice_questions(lesson):
    assessment = lesson.get("assessment")
    questions = assessment.get("questions", []) if isinstance(assessment, dict) else []
    if not isinstance(questions, list):
        return []
    return [
        question for question in questions[:500]
        if isinstance(question, dict) and isinstance(question.get("text"), str)
        and isinstance(question.get("choices"), list) and len(question["choices"]) >= 2
        and all(isinstance(choice, str) for choice in question["choices"])
        and type(question.get("correct")) is int and 0 <= question["correct"] < len(question["choices"])
    ]


def register_course_routes(app, current_user, require_admin):
    router = APIRouter(prefix="/api/v1", tags=["Courses"])
    admin = Depends(require_admin)
    student = Depends(current_user)
    public_cache = OrderedDict()
    cache_lock = Lock()
    generation = 0

    def invalidate_public_courses():
        nonlocal generation
        with cache_lock:
            generation += 1
            public_cache.clear()

    def cached_public_course(key, load):
        with cache_lock:
            cached = public_cache.get(key)
            if cached and cached[0] > monotonic():
                public_cache.move_to_end(key)
                return cached[1]
            version = generation
        result = load()
        with cache_lock:
            if version == generation:
                public_cache[key] = (monotonic() + 30, result)
                public_cache.move_to_end(key)
                if len(public_cache) > 128:
                    public_cache.popitem(last=False)
        return result

    @router.get("/admin/courses", dependencies=[admin])
    def admin_courses(response: Response, limit: Annotated[int, Query(ge=1, le=100)] = 25,
                      offset: Annotated[int, Query(ge=0, le=100000)] = 0):
        response.headers["Cache-Control"] = "no-store"
        with course_cursor() as cursor:
            cursor.execute(
                """select id, draft->>'title', published_at, revision, updated_at
                   from lms.courses order by updated_at desc, id limit %s offset %s""",
                (limit, offset),
            )
            return [
                {"id": row[0], "title": row[1], "publishedAt": row[2], "revision": row[3], "updatedAt": row[4]}
                for row in cursor.fetchall()
            ]

    def lecturer_record(row):
        return {
            "id": str(row[0]), "name": row[1], "title": row[2], "department": row[3],
            "bio": row[4], "photoUrl": row[5], "profileUrl": row[6],
            "active": row[7], "updatedAt": row[8],
        }

    def validate_lecturer_urls(payload: LecturerPayload):
        if payload.photoUrl and not safe_url(payload.photoUrl):
            raise HTTPException(422, "Enter a valid HTTPS lecturer photo URL.")
        if payload.profileUrl and not safe_url(payload.profileUrl):
            raise HTTPException(422, "Enter a valid HTTPS lecturer profile URL.")

    @router.get("/admin/lecturers", dependencies=[admin])
    def admin_lecturers(response: Response):
        response.headers["Cache-Control"] = "no-store"
        with course_cursor() as cursor:
            cursor.execute(
                """select id, name, title, department, bio, photo_url, profile_url, active, updated_at
                   from lms.lecturers order by active desc, lower(name), id"""
            )
            return [lecturer_record(row) for row in cursor.fetchall()]

    @router.post("/admin/lecturers", dependencies=[admin])
    def create_lecturer(body: LecturerPayload, response: Response, user=admin):
        response.headers["Cache-Control"] = "no-store"
        validate_lecturer_urls(body)
        lecturer_id = uuid4()
        with course_cursor() as cursor:
            set_admin_actor(cursor, user)
            cursor.execute(
                """insert into lms.lecturers
                   (id, name, title, department, bio, photo_url, profile_url, active)
                   values (%s, %s, %s, %s, %s, %s, %s, %s)
                   returning id, name, title, department, bio, photo_url, profile_url, active, updated_at""",
                (lecturer_id, body.name, body.title, body.department, body.bio,
                 body.photoUrl, body.profileUrl, body.active),
            )
            return lecturer_record(cursor.fetchone())

    @router.put("/admin/lecturers/{lecturer_id}", dependencies=[admin])
    def update_lecturer(lecturer_id: UUID, body: LecturerPayload, response: Response, user=admin):
        response.headers["Cache-Control"] = "no-store"
        validate_lecturer_urls(body)
        with course_cursor() as cursor:
            set_admin_actor(cursor, user)
            cursor.execute(
                """update lms.lecturers set name=%s, title=%s, department=%s, bio=%s,
                   photo_url=%s, profile_url=%s, active=%s, updated_at=now()
                   where id=%s
                   returning id, name, title, department, bio, photo_url, profile_url, active, updated_at""",
                (body.name, body.title, body.department, body.bio, body.photoUrl,
                 body.profileUrl, body.active, lecturer_id),
            )
            row = cursor.fetchone()
            if row is None:
                raise HTTPException(404, "Lecturer not found.")
            return lecturer_record(row)

    def resolve_course_lecturers(cursor, lecturer_ids):
        if not isinstance(lecturer_ids, list) or len(lecturer_ids) > 20:
            raise HTTPException(422, "Assign up to 20 lecturers to a course.")
        if not all(isinstance(lecturer_id, str) for lecturer_id in lecturer_ids):
            raise HTTPException(422, "Choose lecturers from the directory.")
        if len(lecturer_ids) != len(set(lecturer_ids)):
            raise HTTPException(422, "A lecturer can only be assigned to a course once.")
        selected = []
        for lecturer_id in lecturer_ids:
            try:
                parsed_id = UUID(lecturer_id)
            except (ValueError, TypeError, AttributeError):
                raise HTTPException(422, "Choose lecturers from the directory.") from None
            cursor.execute(
                """select id, name, title, department, bio, photo_url, profile_url
                   from lms.lecturers where id=%s and active""", (parsed_id,),
            )
            row = cursor.fetchone()
            if row is None:
                raise HTTPException(422, "An assigned lecturer is unavailable. Remove or reactivate that lecturer.")
            selected.append({
                "id": str(row[0]), "name": row[1], "title": row[2], "department": row[3],
                "bio": row[4], "photoUrl": row[5], "profileUrl": row[6],
            })
        return selected

    @router.get("/admin/courses/{course_id}", dependencies=[admin])
    def admin_course(course_id: CourseId, response: Response):
        response.headers["Cache-Control"] = "no-store"
        with course_cursor() as cursor:
            cursor.execute(f"select {COURSE_COLUMNS} from lms.courses where id = %s", (course_id,))
            record = course_record(require_course(cursor.fetchone()))
            record["canDeleteArchived"] = record["status"] == "archived" and not has_course_records(cursor, course_id)
            return record

    @router.put("/admin/courses/{course_id}/draft", dependencies=[admin])
    def save_draft(course_id: CourseId, body: Draft, response: Response, user=admin):
        response.headers["Cache-Control"] = "no-store"
        try:
            content = json.dumps(body.version, ensure_ascii=True, allow_nan=False)
        except ValueError:
            raise HTTPException(422, "Use finite numbers in the course draft.") from None
        if len(content) > 1_000_000:
            raise HTTPException(413, "The draft exceeds the 1 MB limit.")
        with course_cursor() as cursor:
            set_admin_actor(cursor, user)
            if body.revision == 0:
                cursor.execute(
                    f"""insert into lms.courses (id, draft) values (%s, %s::jsonb)
                        on conflict (id) do nothing returning {COURSE_COLUMNS}""",
                    (course_id, content),
                )
            else:
                cursor.execute(
                    f"""update lms.courses set draft = %s::jsonb, revision = revision + 1, updated_at = now()
                        where id = %s and revision = %s and archived_at is null returning {COURSE_COLUMNS}""",
                    (content, course_id, body.revision),
                )
            row = cursor.fetchone()
            if row is None:
                raise HTTPException(409, "The course has changed. Refresh it before saving.")
            return course_record(row)

    @router.post("/admin/courses/{course_id}/publish", dependencies=[admin])
    def publish_course(course_id: CourseId, body: Revision, response: Response, user=admin):
        response.headers["Cache-Control"] = "no-store"
        with course_cursor() as cursor:
            cursor.execute("select pg_advisory_xact_lock(%s)",(810024,))
            cursor.execute(f"select {COURSE_COLUMNS} from lms.courses where id = %s for update", (course_id,))
            row = require_course(cursor.fetchone())
            require_revision(row, body.revision)
            if row[6] is not None:
                raise HTTPException(409, "Restore the archived course before publishing.")
            snapshot = publication_data(row[1])
            cursor.execute("select id::text from lms.course_categories")
            category_ids={r[0] for r in cursor.fetchall()}
            snapshot["categoryIds"]=[id for id in snapshot.get("categoryIds",[]) if id in category_ids]
            lecturer_ids = snapshot.pop("lecturerIds", [])
            lecturers = resolve_course_lecturers(cursor, lecturer_ids)
            unlisted = snapshot.pop("unlistedLecturerIds", [])
            snapshot["lecturers"] = [lecturer for lecturer in lecturers if lecturer["id"] not in unlisted]
            snapshot["lecturerIds"] = lecturer_ids
            snapshot["unlistedLecturerIds"] = unlisted
            set_admin_actor(cursor, user)
            cursor.execute(
                f"""update lms.courses set published = %s::jsonb, published_at = now(),
                    updated_at = now(), revision = revision + 1, archived_at = null, ever_published = true
                    where id = %s returning {COURSE_COLUMNS}""",
                (json.dumps(snapshot, ensure_ascii=True), course_id),
            )
            result = course_record(cursor.fetchone())
        invalidate_public_courses()
        return result

    @router.post("/admin/courses/{course_id}/unpublish", dependencies=[admin])
    def unpublish_course(course_id: CourseId, body: Revision, response: Response, user=admin):
        response.headers["Cache-Control"] = "no-store"
        with course_cursor() as cursor:
            set_admin_actor(cursor, user)
            cursor.execute(
                f"""update lms.courses set published = null, published_at = null,
                    updated_at = now(), revision = revision + 1 where id = %s and revision = %s
                    returning {COURSE_COLUMNS}""", (course_id, body.revision),
            )
            row = cursor.fetchone()
            if row is None:
                raise HTTPException(409, "The course has changed. Refresh it before editing.")
            result = course_record(row)
        invalidate_public_courses()
        return result

    @router.post("/admin/courses/{course_id}/archive", dependencies=[admin])
    def archive_course(course_id: CourseId, body: Revision, response: Response, user=admin):
        response.headers["Cache-Control"] = "no-store"
        with course_cursor() as cursor:
            set_admin_actor(cursor, user)
            cursor.execute(
                f"""update lms.courses set archived_at = now(),
                    updated_at = now(), revision = revision + 1
                    where id = %s and revision = %s and archived_at is null returning {COURSE_COLUMNS}""",
                (course_id, body.revision),
            )
            row = cursor.fetchone()
            if row is None:
                raise HTTPException(409, "The course has changed. Refresh it before archiving.")
            record = course_record(row)
            record["canDeleteArchived"] = not has_course_records(cursor, course_id)
        invalidate_public_courses()
        return record

    @router.post("/admin/courses/{course_id}/restore", dependencies=[admin])
    def restore_course(course_id: CourseId, body: Revision, response: Response, user=admin):
        response.headers["Cache-Control"] = "no-store"
        with course_cursor() as cursor:
            set_admin_actor(cursor, user)
            cursor.execute(
                f"""update lms.courses set archived_at=null, updated_at=now(), revision=revision+1
                    where id=%s and revision=%s and archived_at is not null returning {COURSE_COLUMNS}""",
                (course_id, body.revision))
            row = cursor.fetchone()
            if row is None:
                raise HTTPException(409, "The course changed or is not archived.")
            cursor.execute("""insert into lms.admin_events(actor,category,action,target)
                values (%s,'Course','Restored course',%s)""",
                (user.get("email") or user["id"], course_id))
            result = course_record(row)
        invalidate_public_courses()
        return result

    def has_course_records(cursor, course_id):
        cursor.execute(
            """select exists(select 1 from lms.enrollments where course_id = %s)
                   or exists(select 1 from lms.issued_certificates where course_id = %s)
                   or exists(select 1 from lms.course_questions where course_id = %s)
                   or exists(select 1 from lms.course_reviews where course_id = %s)
                   or exists(select 1 from lms.course_announcements where course_id = %s)""",
            (course_id,) * 5,
        )
        if cursor.fetchone()[0]:
            return True
        cursor.execute("select to_regclass('lms.test_orders') is not null")
        if not cursor.fetchone()[0]:
            return False
        cursor.execute("select exists(select 1 from lms.test_orders where course_id = %s)", (course_id,))
        return cursor.fetchone()[0]

    @router.delete("/admin/courses/{course_id}/archived", dependencies=[admin])
    def delete_archived_course(course_id: CourseId, body: Revision, response: Response, user=admin):
        response.headers["Cache-Control"] = "no-store"
        with course_cursor() as cursor:
            cursor.execute(f"select {COURSE_COLUMNS} from lms.courses where id = %s for update", (course_id,))
            row = require_course(cursor.fetchone())
            require_revision(row, body.revision)
            if course_record(row)["status"] != "archived":
                raise HTTPException(409, "Only archived courses can be deleted here.")
            if has_course_records(cursor, course_id):
                raise HTTPException(409, "This archived course has saved records and cannot be deleted.")
            set_admin_actor(cursor, user)
            cursor.execute("delete from lms.courses where id = %s", (course_id,))
        invalidate_public_courses()
        return {"deleted": True}

    @router.delete("/admin/courses/{course_id}", dependencies=[admin])
    def delete_course_draft(course_id: CourseId, body: Revision, response: Response, user=admin):
        response.headers["Cache-Control"] = "no-store"
        with course_cursor() as cursor:
            cursor.execute(f"select {COURSE_COLUMNS} from lms.courses where id = %s for update", (course_id,))
            row = require_course(cursor.fetchone())
            require_revision(row, body.revision)
            if not course_record(row)["canDeleteDraft"]:
                raise HTTPException(409, "Only an unused draft can be deleted. Archive this course instead.")
            cursor.execute(
                """select exists(select 1 from lms.enrollments where course_id = %s)
                       or exists(select 1 from lms.issued_certificates where course_id = %s)
                       or exists(select 1 from lms.course_questions where course_id = %s)
                       or exists(select 1 from lms.course_reviews where course_id = %s)
                       or exists(select 1 from lms.course_announcements where course_id = %s)""",
                (course_id,) * 5,
            )
            if cursor.fetchone()[0]:
                raise HTTPException(409, "This course has saved activity. Archive it to retain the records.")
            set_admin_actor(cursor, user)
            cursor.execute("delete from lms.courses where id = %s", (course_id,))
        return {"deleted": True}

    @router.post("/admin/courses/{course_id}/discard", dependencies=[admin])
    def discard_draft(course_id: CourseId, body: Revision, response: Response, user=admin):
        response.headers["Cache-Control"] = "no-store"
        with course_cursor() as cursor:
            cursor.execute(f"select {COURSE_COLUMNS} from lms.courses where id=%s for update", (course_id,))
            row = require_course(cursor.fetchone())
            require_revision(row, body.revision)
            if row[2] is None or row[6] is not None:
                raise HTTPException(409, "Only a published, active course can discard draft changes.")
            draft = dict(row[2])
            if "lecturerIds" not in draft:
                draft["lecturerIds"] = [item["id"] for item in draft.get("lecturers", []) if item.get("id")]
            set_admin_actor(cursor, user)
            cursor.execute(
                f"""update lms.courses set draft = %s::jsonb, updated_at = now(), revision = revision + 1
                    where id = %s and revision = %s returning {COURSE_COLUMNS}""",
                (json.dumps(draft), course_id, body.revision),
            )
            row = cursor.fetchone()
            if row is None:
                raise HTTPException(409, "Only a current draft with a published version can be discarded.")
            return course_record(row)

    @router.get("/categories")
    def public_categories(response: Response):
        response.headers["Cache-Control"] = "public, no-cache"
        def load():
            with course_cursor() as cursor:
                cursor.execute("select id,name,slug,description from lms.course_categories order by position,id")
                return [{"id":str(r[0]),"name":r[1],"slug":r[2],"description":r[3]} for r in cursor.fetchall()]
        return cached_public_course(("categories",),load)

    @router.get("/courses")
    def catalogue(response: Response, limit: Annotated[int, Query(ge=1, le=100)] = 25,
                  offset: Annotated[int, Query(ge=0, le=100000)] = 0):
        def load():
            with course_cursor() as cursor:
                cursor.execute(
                    """select c.id, c.published, c.published_at, ratings.total, ratings.average
                       from (
                           select id, published, published_at from lms.courses where published is not null and archived_at is null
                           order by case when published->>'featured' = 'true' then 0 else 1 end,
                                    published_at desc, id limit %s offset %s
                       ) c cross join lateral (
                           select count(*) as total, round(avg(r.rating), 1) as average
                           from lms.course_reviews r where r.course_id = c.id
                           and not exists(select 1 from lms.community_hidden h where h.course_id=r.course_id
                               and h.kind='review' and h.target=r.user_id::text)
                       ) ratings
                       order by case when c.published->>'featured' = 'true' then 0 else 1 end,
                                c.published_at desc, c.id""",
                    (limit, offset),
                )
                rows=cursor.fetchall()
                categories=catalogue_category_directory(cursor)
                return [
                    {**course_summary(course_id, version, published_at),
                     **catalogue_category_fields(version,categories),
                     "reviewCount": count, "averageRating": average}
                    for course_id, version, published_at, count, average in rows
                ]
        response.headers["Cache-Control"] = "public, no-cache"
        return cached_public_course(("catalogue", limit, offset), load)

    @router.get("/courses/{course_id}/reviews")
    def public_reviews(course_id: CourseId, response: Response,
                       search: str = Query("", max_length=120), rating: int = Query(0, ge=0, le=5),
                       sort: Literal["recent", "high", "low", "helpful"] = "recent",
                       offset: int = Query(0, ge=0, le=100000), limit: int = Query(20, ge=1, le=100)):
        response.headers["Cache-Control"] = "no-cache"
        with course_cursor() as cursor:
            cursor.execute("select id from lms.courses where id=%s and published is not null and archived_at is null", (course_id,))
            require_course(cursor.fetchone())
            visible = """r.course_id=%s and not exists (select 1 from lms.community_hidden h
                where h.course_id=r.course_id and h.kind='review' and h.target=r.user_id::text)"""
            filtered = visible + " and (%s=0 or r.rating=%s) and strpos(lower(r.body),lower(%s))>0"
            args = (course_id, rating, rating, search.strip())
            order = {"recent":"r.updated_at desc", "high":"r.rating desc, r.updated_at desc",
                     "low":"r.rating asc, r.updated_at desc", "helpful":"helpful desc, r.updated_at desc"}[sort]
            cursor.execute("""select r.rating, r.body, r.updated_at, r.user_id::text,
                (select count(*) from lms.course_review_votes v where v.course_id=r.course_id and v.reviewer_id=r.user_id and v.helpful) as helpful,
                (select count(*) from lms.course_review_votes v where v.course_id=r.course_id and v.reviewer_id=r.user_id and not v.helpful),
                coalesce(nullif(trim(p.name),''), nullif(trim(u.raw_user_meta_data->>'full_name'),''), 'Learner')
                from lms.course_reviews r join auth.users u on u.id=r.user_id
                left join lms.account_profiles p on p.user_id=r.user_id
                where """ + filtered + " order by " + order + ", r.user_id limit %s offset %s", (*args, limit, offset))
            reviews = [{"rating": row[0], "body": row[1], "updatedAt": row[2], "id": row[3],
                        "helpful": row[4], "unhelpful": row[5], "name": row[6]} for row in cursor.fetchall()]
            cursor.execute("select count(*) from lms.course_reviews r where " + filtered, args)
            total = cursor.fetchone()[0]
            cursor.execute("select r.rating,count(*) from lms.course_reviews r where " + visible + " group by r.rating", (course_id,))
            return {"reviews": reviews, "breakdown": dict(cursor.fetchall()), "total": total, "hasMore": offset+len(reviews)<total}

    @router.get("/courses/{course_id}/reviews/my-votes")
    def my_review_votes(course_id: CourseId, response: Response, user=student):
        response.headers["Cache-Control"] = "no-store"
        with course_cursor() as cursor:
            cursor.execute("select reviewer_id::text, helpful from lms.course_review_votes where course_id=%s and voter_id=%s::uuid", (course_id,user["id"]))
            return dict(cursor.fetchall())

    @router.put("/courses/{course_id}/reviews/{reviewer_id}/vote")
    def vote_review(course_id: CourseId, reviewer_id: UUID, helpful: bool, user=student):
        if str(reviewer_id) == str(user["id"]):
            raise HTTPException(422, "You cannot vote on your own review.")
        with course_cursor() as cursor:
            cursor.execute("""select 1 from lms.course_reviews r join lms.courses c on c.id=r.course_id
                where r.course_id=%s and r.user_id=%s::uuid and c.published is not null and c.archived_at is null
                and not exists(select 1 from lms.community_hidden h where h.course_id=r.course_id and h.kind='review' and h.target=r.user_id::text)""",
                (course_id, str(reviewer_id)))
            if not cursor.fetchone():
                raise HTTPException(404, "Review not found.")
            cursor.execute("""insert into lms.course_review_votes(course_id,reviewer_id,voter_id,helpful)
                values(%s,%s::uuid,%s::uuid,%s) on conflict(course_id,reviewer_id,voter_id)
                do update set helpful=excluded.helpful""", (course_id, str(reviewer_id), user["id"], helpful))
            cursor.execute("""select count(*) filter(where helpful),count(*) filter(where not helpful)
                from lms.course_review_votes where course_id=%s and reviewer_id=%s::uuid""", (course_id,str(reviewer_id)))
            positive, negative = cursor.fetchone()
        return {"helpful": positive, "unhelpful": negative}

    @router.get("/courses/{course_id}")
    def course_details(course_id: CourseId, response: Response):
        def load():
            with course_cursor() as cursor:
                cursor.execute(
                    """select c.id, c.published, c.published_at, ratings.total, ratings.average,
                              (select count(*) from lms.enrollments e where e.course_id = c.id)
                       from lms.courses c cross join lateral (
                            select count(*) as total, round(avg(r.rating), 1) as average
                            from lms.course_reviews r where r.course_id = c.id
                            and not exists(select 1 from lms.community_hidden h where h.course_id=r.course_id
                                and h.kind='review' and h.target=r.user_id::text)
                       ) ratings
                       where c.id = %s and c.published is not null and c.archived_at is null""", (course_id,),
                )
                found_id, version, published_at, review_count, rating, learner_count = require_course(cursor.fetchone())
                return {**course_outline(found_id, version, published_at),
                        **catalogue_category_fields(version,catalogue_category_directory(cursor)),
                        "reviewCount": review_count, "averageRating": rating, "learnerCount": learner_count}
        response.headers["Cache-Control"] = "public, no-cache"
        return cached_public_course(("course", course_id), load)

    @router.get("/courses/{course_id}/learning")
    def learning(course_id: CourseId, request: Request, response: Response, user=student):
        response.headers["Cache-Control"] = "no-store"
        cached = cached_learning_content(course_id)
        with course_read_cursor() as cursor:
            cursor.execute("""select case when c.published_at = %s::timestamptz then null
                                      else c.published end, c.published_at, c.archived_at,
                exists(select 1 from lms.enrollments e where e.course_id=c.id and e.user_id=%s::uuid
                    and (e.expires_at is null or e.expires_at>now())),
                (select jsonb_agg(jsonb_build_array(p.lesson_id,p.done,p.passed,p.viewed_at))
                    from lms.lesson_progress p where p.course_id=c.id and p.user_id=%s::uuid)
                from lms.courses c where c.id=%s and c.published is not null""",
                (cached[0] if cached else None, user["id"], user["id"], course_id))
            version, published_at, archived, enrolled, progress = require_course(cursor.fetchone())
            if version is None and cached and cached[0] == published_at:
                version = cached[1]
            elif version is not None:
                remember_learning_content(course_id, published_at, version)
            if archived is not None and not enrolled:
                raise HTTPException(404, "Course not found.")
            rows = progress or [] if enrolled else []
        video_ready = prime_video_session(request, response, user) if enrolled else False
        return {**course_outline(course_id, version, published_at, enrolled), "enrolled": enrolled,
                "viewer": user, "videoSessionReady": video_ready,
                "courseCompletionRequirements": [{"id": lesson["id"], "passRequired": requires_pass(version, lesson)}
                    for module in version["curriculum"] for lesson in module["lessons"]] if enrolled else [],
                "certificateRequirements": certificate_requirements(version, requires_pass)
                if enrolled and (version.get("completion") or {}).get("certificate") is True else [],
                "progress": progress_snapshot(version, rows)}

    @router.put("/me/courses/{course_id}/progress")
    def save_progress(course_id: CourseId, body: LessonProgress, response: Response, user=student):
        response.headers["Cache-Control"] = "no-store"
        version, enrolled, _ = learning_version(course_id, user["id"])
        if not enrolled:
            raise HTTPException(403, "An active enrollment is required to save progress.")
        lesson = next((lesson for module in version["curriculum"] for lesson in module["lessons"]
                       if lesson["id"] == body.lessonId), None)
        if lesson is None:
            raise HTTPException(404, "Lesson not found.")
        with course_cursor() as cursor:
            if body.done is None:
                cursor.execute(
                    """insert into lms.lesson_progress (user_id, course_id, lesson_id, viewed_at)
                       values (%s::uuid, %s, %s, now())
                       on conflict (user_id, course_id, lesson_id) do update set viewed_at = excluded.viewed_at""",
                    (user["id"], course_id, body.lessonId),
                )
            else:
                needs_pass = body.done and requires_pass(version, lesson)
                cursor.execute(
                    """insert into lms.lesson_progress (user_id, course_id, lesson_id, done)
                       values (%s::uuid, %s, %s, %s and not %s)
                       on conflict (user_id, course_id, lesson_id)
                       do update set done = %s where not %s or lesson_progress.passed
                       returning done""",
                    (user["id"], course_id, body.lessonId, body.done, needs_pass, body.done, needs_pass),
                )
                result = cursor.fetchone()
                if result is None or result[0] != body.done:
                    raise HTTPException(422, "Pass this assessment before marking it complete.")
                if body.done and (version.get("completion") or {}).get("certificate") is True:
                    issue_certificate(cursor, user["id"], course_id, requires_pass)
        return {"saved": True}

    @router.post("/me/courses/{course_id}/progress/import")
    def import_progress(course_id: CourseId, body: BrowserProgress, response: Response, user=student):
        response.headers["Cache-Control"] = "no-store"
        version, enrolled, _ = learning_version(course_id, user["id"])
        if not enrolled:
            raise HTTPException(403, "An active enrollment is required to import progress.")
        requested = set(body.completed)
        completed = [lesson["id"] for module in version["curriculum"] for lesson in module["lessons"]
                     if lesson["id"] in requested and not requires_pass(version, lesson)]
        with course_cursor() as cursor:
            cursor.execute(
                """insert into lms.lesson_progress (user_id, course_id, lesson_id, done)
                   select %s::uuid, %s, lesson_id, true from jsonb_array_elements_text(%s::jsonb) as ids(lesson_id)
                   on conflict (user_id, course_id, lesson_id) do nothing returning lesson_id""",
                (user["id"], course_id, json.dumps(completed)),
            )
            imported = [row[0] for row in cursor.fetchall()]
            if imported and (version.get("completion") or {}).get("certificate") is True:
                issue_certificate(cursor, user["id"], course_id, requires_pass)
            return {"imported": imported}

    @router.post("/courses/{course_id}/lessons/{lesson_id}/practice")
    def grade_practice(course_id: CourseId, lesson_id: LessonId, body: PracticeAnswers, response: Response, user=student):
        response.headers["Cache-Control"] = "no-store"
        version, enrolled, published_at = learning_version(course_id, user["id"])
        if not enrolled:
            raise HTTPException(403, "An active enrollment is required for this quiz.")
        if published_at.isoformat() != body.publishedAt:
            raise HTTPException(409, "This course changed. Reload it before trying again.")
        lesson = next((item for module in version["curriculum"] for item in module["lessons"]
                       if item["id"] == lesson_id and item["type"] == "quiz"), None)
        questions = practice_questions(lesson) if lesson else []
        if not questions or len(body.answers) != len(questions):
            raise HTTPException(422, "This quiz is unavailable or the submitted answers do not match it.")
        feedback = [
            {"correct": answer == question["correct"], "answer": question["choices"][question["correct"]],
             "explanation": question.get("explanation") or ""}
            for question, answer in zip(questions, body.answers)
        ]
        correct = sum(result["correct"] for result in feedback)
        score = correct * 100 / len(questions)
        threshold = lesson["assessment"].get("pass", 70)
        passed = score >= (threshold if isinstance(threshold, (int, float)) else 70)
        with course_cursor() as cursor:
            cursor.execute("""insert into lms.assessment_attempts
                (id,user_id,course_id,lesson_id,course_title,lesson_title,kind,questions,answers,pass_mark,
                 state,correct,percent,finished_at)
                values (%s::uuid,%s::uuid,%s,%s,%s,%s,'quiz',%s::jsonb,%s::jsonb,%s,%s,%s,%s,clock_timestamp())""",
                (str(uuid4()), user["id"], course_id, lesson_id, version["title"], lesson["title"],
                 json.dumps(questions), json.dumps(body.answers), int(threshold) if isinstance(threshold, (int, float)) else 70, "Passed" if passed else "Failed", correct, int(score + .5)))
            if passed:
                cursor.execute(
                    """insert into lms.lesson_progress (user_id, course_id, lesson_id, done, passed)
                       values (%s::uuid, %s, %s, true, true)
                       on conflict (user_id, course_id, lesson_id) do update set done = true, passed = true""",
                    (user["id"], course_id, lesson_id),
                )
                if (version.get("completion") or {}).get("certificate") is True:
                    issue_certificate(cursor, user["id"], course_id, requires_pass)
        return {"correct": correct, "total": len(questions), "percent": int(score + .5),
                "passed": passed, "feedback": feedback}

    @router.post("/courses/{course_id}/enroll")
    def enroll(course_id: CourseId, response: Response, user=student):
        response.headers["Cache-Control"] = "no-store"
        with course_cursor() as cursor:
            cursor.execute("select published from lms.courses where id = %s and published is not null and archived_at is null for share", (course_id,))
            version = require_course(cursor.fetchone())[0]
            cursor.execute(
                "select enrolled_at, expires_at from lms.enrollments where user_id = %s::uuid and course_id = %s",
                (user["id"], course_id),
            )
            enrollment = cursor.fetchone()
            if enrollment is None:
                if version["enrollment"] != "open":
                    raise HTTPException(409, "This course is not open for enrollment.")
                if version["access"] != "free":
                    raise HTTPException(403, "Self-enrollment is only available for free courses.")
                cursor.execute(
                    """insert into lms.enrollments (user_id, course_id, expires_at)
                       values (%s::uuid, %s, now() + make_interval(days => %s::integer))
                       on conflict (user_id, course_id) do nothing returning enrolled_at, expires_at""",
                    (user["id"], course_id, version.get("accessDays")),
                )
                enrollment = cursor.fetchone()
                if enrollment is None:
                    cursor.execute(
                        "select enrolled_at, expires_at from lms.enrollments where user_id = %s::uuid and course_id = %s",
                        (user["id"], course_id),
                    )
                    enrollment = cursor.fetchone()
            return {"courseId": course_id, "enrolledAt": enrollment[0], "expiresAt": enrollment[1]}

    @router.get("/me/courses")
    def my_courses(response: Response, limit: Annotated[int, Query(ge=1, le=100)] = 25,
                   offset: Annotated[int, Query(ge=0, le=100000)] = 0, user=student):
        response.headers["Cache-Control"] = "no-store"
        with course_cursor() as cursor:
            cursor.execute(
                """select c.id, c.published, c.published_at, e.enrolled_at, e.expires_at,
                          e.expires_at is null or e.expires_at > now(),
                          (select jsonb_agg(jsonb_build_array(p.lesson_id, p.done, p.passed, p.viewed_at))
                           from lms.lesson_progress p where p.user_id = e.user_id and p.course_id = e.course_id)
                   from lms.enrollments e join lms.courses c on c.id = e.course_id
                   where e.user_id = %s::uuid and c.published is not null
                   order by e.enrolled_at desc, c.id limit %s offset %s""",
                (user["id"], limit, offset),
            )
            return [
                {**course_summary(course_id, version, published_at), "enrolledAt": enrolled_at,
                 "expiresAt": expires_at, "active": active,
                 "progress": progress_snapshot(version, progress or []),
                 "lessonIds": [lesson["id"] for module in version["curriculum"] for lesson in module["lessons"]]}
                for course_id, version, published_at, enrolled_at, expires_at, active, progress in cursor.fetchall()
            ]

    @router.get("/courses/{course_id}/lessons/{lesson_id}/preview")
    def preview(course_id: CourseId, lesson_id: LessonId):
        return load_lesson(course_id, lesson_id)

    @router.get("/courses/{course_id}/lessons/{lesson_id}")
    def enrolled_lesson(course_id: CourseId, lesson_id: LessonId, response: Response, user=student):
        response.headers["Cache-Control"] = "no-store"
        return load_lesson(course_id, lesson_id, user["id"])

    def record_exam_pass(cursor, version, user_id, course_id, lesson_id):
        cursor.execute("""insert into lms.lesson_progress (user_id, course_id, lesson_id, done, passed)
                          values (%s::uuid,%s,%s,true,true)
                          on conflict (user_id, course_id, lesson_id) do update set done=true, passed=true""",
                       (user_id, course_id, lesson_id))
        if (version.get("completion") or {}).get("certificate") is True:
            issue_certificate(cursor, user_id, course_id, requires_pass)

    register_exam_routes(router, student, lambda: course_cursor(), practice_questions, record_exam_pass)
    app.include_router(router)
    return invalidate_public_courses


def learning_version(course_id: str, user_id: str | None):
    with course_cursor() as cursor:
        cursor.execute(
            """select c.published, exists (
                   select 1 from lms.enrollments e where e.course_id = c.id and e.user_id = %s::uuid
                       and (e.expires_at is null or e.expires_at > now())
               ), c.published_at, c.archived_at
               from lms.courses c where c.id = %s and c.published is not null""",
            (user_id, course_id),
        )
        row = require_course(cursor.fetchone())
        if row[3] is not None and not row[1]:
            raise HTTPException(404, "Course not found.")
        return row[:3]


def load_lesson(course_id: str, lesson_id: str, user_id: str | None = None):
    version, enrolled, _ = learning_version(course_id, user_id)
    for module in version["curriculum"]:
        for lesson in module["lessons"]:
            if lesson["id"] != lesson_id:
                continue
            if (lesson["sample"] and lesson["type"] == "video") or enrolled:
                return lesson_content(lesson, enrolled)
            if user_id is None:
                break
            raise HTTPException(403, "An active enrollment is required for this lesson.")
    raise HTTPException(404, "Lesson not found.")


def private_lesson_video(course_id: str, lesson_id: str, user_id: str):
    """Return only the authorized media ID, avoiding full course downloads per range."""
    with course_read_cursor() as cursor:
        cursor.execute(
            """select exists (
                   select 1 from lms.enrollments e
                   where e.course_id = c.id and e.user_id = %s::uuid
                     and (e.expires_at is null or e.expires_at > now())
               ),
               (select lesson->>'privateVideoId'
                from jsonb_array_elements(coalesce(c.published->'curriculum', '[]'::jsonb)) as module
                cross join lateral jsonb_array_elements(coalesce(module->'lessons', '[]'::jsonb)) as lesson
                where lesson->>'id' = %s limit 1)
               from lms.courses c where c.id = %s and c.published is not null""",
            (user_id, lesson_id, course_id),
        )
        row = cursor.fetchone()
        if row is None:
            raise HTTPException(404, "Course not found.")
        if not row[0]:
            raise HTTPException(403, "An active enrollment is required to watch this video.")
        if not row[1]:
            raise HTTPException(404, "Lesson video not found.")
        return row[1]

