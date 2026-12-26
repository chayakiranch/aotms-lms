"""Admin course information and category workflows."""

import base64
import binascii
from html import escape as html_escape
from html.parser import HTMLParser
import io
import json
import re
from typing import Annotated, Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from fastapi.concurrency import run_in_threadpool
from PIL import Image, ImageOps
from pydantic import BaseModel, Field, StringConstraints, field_validator, model_validator

from audit_log import record_audit_event
from courses import COURSE_COLUMNS, CourseId, course_record, safe_url
from database import set_admin_actor
from media_storage import put_public_image, r2_enabled

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
Slug = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80,
                                     pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$")]
STATUS = "case when archived_at is not null then 'archived' when published is not null then 'published' else 'draft' end"
CATEGORY_LOCK = 810024


MAX_COVER_UPLOAD = 8 * 1024 * 1024
MAX_INLINE_COVER = 350_000
COVER_PREFIX = "data:image/jpeg;base64,"


def normalize_cover(content: bytes) -> str:
    try:
        with Image.open(io.BytesIO(content), formats=["PNG", "JPEG", "WEBP"]) as image:
            if image.width * image.height > 20_000_000:
                raise ValueError("Image too large")
            rgba = ImageOps.exif_transpose(image).convert("RGBA")
            background = Image.new("RGB", rgba.size, "white")
            background.paste(rgba, mask=rgba.getchannel("A"))
            fitted = ImageOps.fit(background, (960, 540), Image.Resampling.LANCZOS)
            for quality in (86, 74, 62, 50, 38, 26):
                out = io.BytesIO()
                fitted.save(out, format="JPEG", quality=quality, optimize=True)
                result = COVER_PREFIX + base64.b64encode(out.getvalue()).decode("ascii")
                if len(result) <= MAX_INLINE_COVER:
                    return result
    except (ValueError, OSError, Image.DecompressionBombError):
        pass
    raise HTTPException(422, "Choose a valid PNG, JPEG, or WebP up to 20 megapixels.")


def store_cover(content: bytes, course=None, title=None) -> str:
    normalized = normalize_cover(content)
    if r2_enabled():
        return put_public_image(base64.b64decode(normalized[len(COVER_PREFIX):]), course, title)
    return normalized


def inline_cover_valid(value: str) -> bool:
    if not value.startswith(COVER_PREFIX):
        return False
    try:
        payload = base64.b64decode(value[len(COVER_PREFIX):], validate=True)
        with Image.open(io.BytesIO(payload), formats=["JPEG"]) as image:
            if image.size != (960, 540):
                return False
            image.verify()
        return True
    except (ValueError, OSError, binascii.Error, Image.DecompressionBombError):
        return False


class CategoryInput(BaseModel):
    name: Name
    slug: Slug
    description: str = Field(default="", max_length=300)


class CategoryOrder(BaseModel):
    ids: list[UUID] = Field(max_length=10000)
    expectedIds: list[UUID] | None = Field(default=None, max_length=10000)


class CategoryMove(BaseModel):
    direction: Annotated[int, Field(strict=True, ge=-1, le=1)]


class LearnerGrant(BaseModel):
    userId: UUID


class CompletionOptions(BaseModel):
    quizzes: bool = True
    exam: bool = True
    certificate: bool = False


class ProjectItem(BaseModel):
    id: str = Field(min_length=1, max_length=80)
    title: str = Field(min_length=1, max_length=140)
    description: str = Field(default="", max_length=2000)
    image: str = Field(default="", max_length=MAX_INLINE_COVER)

    @model_validator(mode="after")
    def clean_project(self):
        self.title = self.title.strip()
        self.description = self.description.strip()
        if not self.title:
            raise ValueError("Each project needs a title.")
        if self.image and not (safe_url(self.image) or inline_cover_valid(self.image)):
            self.image = ""
        return self


_ALLOWED_HTML_TAGS = {
    "p", "br", "h2", "h3", "h4", "strong", "b", "em", "i", "u",
    "ul", "ol", "li", "code", "pre", "blockquote", "a", "img",
}
_VOID_HTML_TAGS = {"br", "img"}
_SKIP_CONTENT_TAGS = {"script", "style", "svg", "iframe", "object", "embed"}


class _SafeHtmlSanitizer(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.out = []
        self.skip_depth = 0
        self.stack = []

    def handle_starttag(self, tag, attrs):
        t = tag.lower()
        if t in _SKIP_CONTENT_TAGS:
            self.skip_depth += 1
            return
        if self.skip_depth or t not in _ALLOWED_HTML_TAGS:
            return
        attr_map = {k.lower(): (v or "") for k, v in attrs}
        clean_attrs = []
        if t == "a":
            href = attr_map.get("href", "").strip()
            if href.startswith(("https://", "http://", "/", "#")):
                clean_attrs.append(f'href="{html_escape(href, quote=True)}"')
                if href.startswith(("https://", "http://")):
                    clean_attrs.append('target="_blank" rel="noopener noreferrer"')
            else:
                return
        elif t == "img":
            src = attr_map.get("src", "").strip()
            if not (safe_url(src) or src.startswith("/") or inline_cover_valid(src)):
                return
            alt = attr_map.get("alt", "").strip()[:200]
            clean_attrs.append(f'src="{html_escape(src, quote=True)}"')
            clean_attrs.append(f'alt="{html_escape(alt, quote=True)}"')
        attr_str = (" " + " ".join(clean_attrs)) if clean_attrs else ""
        self.out.append(f"<{t}{attr_str}>")
        if t not in _VOID_HTML_TAGS:
            self.stack.append(t)

    def handle_endtag(self, tag):
        t = tag.lower()
        if t in _SKIP_CONTENT_TAGS:
            if self.skip_depth > 0:
                self.skip_depth -= 1
            return
        if self.skip_depth or t not in _ALLOWED_HTML_TAGS or t in _VOID_HTML_TAGS:
            return
        if t in self.stack:
            while self.stack:
                top = self.stack.pop()
                self.out.append(f"</{top}>")
                if top == t:
                    break

    def handle_data(self, data):
        if not self.skip_depth:
            self.out.append(html_escape(data))

    def finish(self):
        while self.stack:
            self.out.append(f"</{self.stack.pop()}>")
        return "".join(self.out)


def sanitize_rich_html(raw: str) -> str:
    text = (raw or "").strip()
    if not text:
        return ""
    if not re.search(r"<[a-zA-Z][^>]*>", text):
        return text
    parser = _SafeHtmlSanitizer()
    parser.feed(text)
    parser.close()
    return parser.finish()


class Information(BaseModel):
    revision: Annotated[int, Field(strict=True, ge=0, le=2_147_483_646)]
    title: Name
    slug: Slug
    intro: str = Field(max_length=500)
    description: str = Field(max_length=15000)
    featuredImage: str = Field(max_length=MAX_INLINE_COVER)
    coverChanged: bool = False
    imageAlt: str = Field(max_length=250)
    categoryIds: list[UUID] = Field(max_length=10)
    access: Annotated[str, StringConstraints(pattern=r"^(free|paid)$")]
    enrollment: Annotated[str, StringConstraints(pattern=r"^(open|closed|coming-soon)$")]
    accessPeriod: Annotated[str, StringConstraints(pattern=r"^(lifetime|limited)$")]
    accessDays: Annotated[int, Field(ge=1, le=3650)] | None = None
    subtitle: str = Field(default="", max_length=180)
    level: str = Field(default="", max_length=40)
    language: str = Field(default="en", max_length=35)
    outcomes: list[str] = Field(default_factory=list, max_length=30)
    audience: list[str] = Field(default_factory=list, max_length=30)
    requirements: str = Field(default="", max_length=7500)
    completion: CompletionOptions = Field(default_factory=CompletionOptions)
    featured: bool = False
    faqs: list[dict[str, str]] = Field(default_factory=list, max_length=20)
    relatedMode: Literal["automatic", "manual", "disabled"] = "automatic"
    relatedCourses: list[str] = Field(default_factory=list, max_length=20)
    projectOverview: str = Field(default="", max_length=4000)
    projects: list[ProjectItem] = Field(default_factory=list, max_length=20)
    topics: list[str] = Field(default_factory=list, max_length=25)
    sectionVisibility: dict[str, bool] = Field(default_factory=dict)
    coverPosition: str = Field(default="50% 50%", max_length=40)
    projectImages: list[str] = Field(default_factory=list, max_length=12)
    primaryPreviewId: str | None = Field(default=None, max_length=100)
    previewOrder: list[str] = Field(default_factory=list, max_length=50)

    @field_validator("requirements", mode="before")
    @classmethod
    def normalize_requirements(cls, value):
        return "\n".join(value) if isinstance(value, list) and all(isinstance(item, str) for item in value) else value

    @model_validator(mode="after")
    def validate_information(self):
        if self.accessPeriod == "limited" and self.accessDays is None:
            raise ValueError("Enter the number of days for limited access.")
        if len(self.categoryIds) != len(set(self.categoryIds)):
            raise ValueError("Choose each category once.")
        lines = self.outcomes + self.audience + self.requirements.splitlines()
        if any(len(item.strip()) > 240 for item in lines):
            raise ValueError("Outcome and prerequisite lines must be 240 characters or fewer.")
        if any(not item.strip() for item in self.outcomes):
            raise ValueError("Outcome and prerequisite lines cannot be empty.")
        self.outcomes = [item.strip() for item in self.outcomes]
        self.audience = [item.strip() for item in self.audience if item.strip()]
        for faq in self.faqs:
            if set(faq) != {"question", "answer"} or not faq["question"].strip() or not faq["answer"].strip() or len(faq["question"]) > 200 or len(faq["answer"]) > 2000:
                raise ValueError("Each FAQ needs a question and an answer.")
        if len(set(self.relatedCourses)) != len(self.relatedCourses):
            raise ValueError("Choose each related course once.")
        self.topics = [item.strip() for item in self.topics if isinstance(item, str) and item.strip()][:25]
        if any(len(item) > 60 for item in self.topics):
            raise ValueError("Each topic must be 60 characters or fewer.")
        if not re.fullmatch(r"\d{1,3}%\s+\d{1,3}%", (self.coverPosition or "").strip()):
            self.coverPosition = "50% 50%"
        else:
            self.coverPosition = " ".join(self.coverPosition.split())
        self.projectImages = [
            img for img in self.projectImages
            if isinstance(img, str) and (safe_url(img) or inline_cover_valid(img))
        ][:12]
        self.description = sanitize_rich_html(self.description)
        self.requirements = "\n".join(item.strip() for item in self.requirements.splitlines() if item.strip())
        return self


class ReviewVisibility(BaseModel):
    action: Literal["hide", "restore"]


def register_admin_authoring(app, require_admin, course_cursor, invalidate_public_courses=lambda: None):
    router = APIRouter(prefix="/api/v1/admin/authoring", dependencies=[Depends(require_admin)])

    @router.post("/course-cover")
    async def upload_cover(request: Request, response: Response):
        response.headers["Cache-Control"] = "no-store"
        content = bytearray()
        async for chunk in request.stream():
            if len(content) + len(chunk) > MAX_COVER_UPLOAD:
                raise HTTPException(413, "Choose an image under 8 MB.")
            content.extend(chunk)
        return {"featuredImage": await run_in_threadpool(store_cover, bytes(content),
            request.query_params.get("course"), "course-cover")}

    @router.post("/course-image")
    async def upload_section_image(request: Request, response: Response):
        response.headers["Cache-Control"] = "no-store"
        content = bytearray()
        async for chunk in request.stream():
            if len(content) + len(chunk) > MAX_COVER_UPLOAD:
                raise HTTPException(413, "Choose an image under 8 MB.")
            content.extend(chunk)
        return {"url": await run_in_threadpool(store_cover, bytes(content),
            request.query_params.get("course"), request.query_params.get("name") or "section-image")}

    @router.get("/courses")
    def list_courses(response: Response, q: str = Query("", max_length=100),
                     status: str = Query("", pattern=r"^(|draft|published|archived)$"),
                     category: str = Query("", max_length=80),
                     page: int = Query(1, ge=1, le=100000),
                     sort: str = Query("updated", pattern=r"^(course|status|access|lessons|learners|rating|price|updated)$"),
                     direction: str = Query("desc", pattern=r"^(asc|desc)$")):
        response.headers["Cache-Control"] = "no-store"
        filters = f"""where (%s = '' or {STATUS} = %s)
                       and (%s = '' or (case when %s = 'published' then coalesce(published->'categoryIds','[]'::jsonb) ? %s else coalesce(draft->'categoryIds','[]'::jsonb) ? %s or coalesce(published->'categoryIds','[]'::jsonb) ? %s end))
                       and (%s = '' or strpos(lower(coalesce(draft->>'title','')),lower(%s)) > 0
                                    or strpos(lower(coalesce(draft->>'slug',id)),lower(%s)) > 0)"""
        args = (status, status, category, status, category, category, category, q, q, q)
        with course_cursor() as cursor:
            order = {"course": "title", "status": "state", "access": "access",
                     "lessons": "lessons", "learners": "learners", "rating": "rating",
                     "price": "price", "updated": "updated_at"}[sort]
            cursor.execute(f"""select c.id, coalesce(nullif(draft->>'title',''), 'Untitled course') as title,
                coalesce(draft->>'slug',id), {STATUS} as state, updated_at,
                coalesce(draft->>'access','free') as access,
                case when jsonb_typeof(draft->'price')='number' then (draft->>'price')::numeric end as price,
                (select count(*) from jsonb_array_elements(coalesce(draft->'curriculum','[]'::jsonb)) m
                  cross join lateral jsonb_array_elements(coalesce(m->'lessons','[]'::jsonb)) l) as lessons,
                (select count(*) from lms.enrollments e where e.course_id=c.id
                  and (e.expires_at is null or e.expires_at>now())) as learners,
                (select round(avg(r.rating),1) from lms.course_reviews r where r.course_id=c.id
                  and not exists(select 1 from lms.community_hidden h where h.course_id=r.course_id
                    and h.kind='review' and h.target=r.user_id::text)) as rating,
                (select count(*) from lms.course_reviews r where r.course_id=c.id
                  and not exists(select 1 from lms.community_hidden h where h.course_id=r.course_id
                    and h.kind='review' and h.target=r.user_id::text)),
                coalesce(draft->>'featuredImage',''),
                coalesce((select jsonb_agg(jsonb_build_object('id',l.id,'name',l.name) order by x.ord)
                  from jsonb_array_elements_text(coalesce(draft->'lecturerIds','[]'::jsonb)) with ordinality x(id,ord)
                  join lms.lecturers l on l.id::text=x.id), '[]'::jsonb),
                count(*) over() as total
                from lms.courses c {filters}
                order by {order} {direction} nulls last, c.id limit 25 offset %s""",
                           (*args, (page - 1) * 25))
            records = cursor.fetchall()
            if records:
                total = records[0][13]
            elif page == 1:
                total = 0
            else:
                cursor.execute(f"select count(*) from lms.courses {filters}", args)
                total = cursor.fetchone()[0]
            rows = [{"id": r[0], "title": r[1], "slug": r[2], "status": r[3], "updatedAt": r[4],
                     "access": r[5], "price": r[6], "lessonCount": r[7], "learnerCount": r[8],
                     "averageRating": r[9], "reviewCount": r[10], "cover": r[11], "staff": r[12]}
                    for r in records]
        return {"courses": rows, "total": total}

    def save_information(cursor, course_id, body, actor):
        cursor.execute("select pg_advisory_xact_lock(%s)", (CATEGORY_LOCK,))
        cursor.execute("select id::text from lms.course_categories")
        known = {row[0] for row in cursor.fetchall()}
        if any(str(category) not in known for category in body.categoryIds):
            raise HTTPException(422, "A selected category no longer exists. Reload the editor.")
        cursor.execute("""select 1 from lms.courses where id <> %s
                          and (coalesce(draft->>'slug',id) = %s or id = %s
                               or coalesce(published->>'slug',id) = %s)""",
                       (course_id, body.slug, body.slug, body.slug))
        if cursor.fetchone():
            raise HTTPException(409, "That course address is already in use.")
        values = body.model_dump(mode="json", exclude={"revision", "coverChanged"})
        if body.coverChanged or body.revision == 0:
            if body.featuredImage and (
                not (safe_url(body.featuredImage) or inline_cover_valid(body.featuredImage))
                or not body.imageAlt.strip()
            ):
                raise HTTPException(422, "Use a valid course cover with alternative text.")
        else:
            values.pop("featuredImage")
            values.pop("imageAlt")
        if body.coverChanged:
            values["catalogueImage"] = body.featuredImage
        if body.accessPeriod == "lifetime":
            values["accessDays"] = None
        set_admin_actor(cursor, actor)
        if body.revision == 0:
            values["curriculum"] = []
            cursor.execute(f"""insert into lms.courses (id,draft) values (%s,%s::jsonb)
                              on conflict (id) do nothing returning {COURSE_COLUMNS}""",
                           (course_id, json.dumps(values)))
        else:
            cursor.execute(f"""update lms.courses set draft = draft || %s::jsonb,
                              revision = revision + 1, updated_at = now()
                              where id = %s and revision = %s and archived_at is null
                              returning {COURSE_COLUMNS}""",
                           (json.dumps(values), course_id, body.revision))
        row = cursor.fetchone()
        if row is None:
            raise HTTPException(409, "The course changed or is archived. Reload before saving.")
        return course_record(row)

    @router.post("/courses", status_code=201)
    def create_course(body: Information, response: Response, actor=Depends(require_admin)):
        response.headers["Cache-Control"] = "no-store"
        if body.revision != 0:
            raise HTTPException(422, "A new course must start at revision zero.")
        with course_cursor() as cursor:
            return save_information(cursor, body.slug, body, actor)

    @router.put("/courses/{course_id}/information")
    def update_information(course_id: CourseId, body: Information, response: Response,
                           actor=Depends(require_admin)):
        response.headers["Cache-Control"] = "no-store"
        if body.revision == 0:
            raise HTTPException(422, "Open the course before editing it.")
        with course_cursor() as cursor:
            return save_information(cursor, course_id, body, actor)

    @router.get("/courses/{course_id}/learners")
    def course_learners(course_id: CourseId, response: Response):
        response.headers["Cache-Control"] = "no-store"
        with course_cursor() as cursor:
            cursor.execute("select published, archived_at from lms.courses where id=%s", (course_id,))
            course = cursor.fetchone()
            if not course:
                raise HTTPException(404, "Course not found.")
            cursor.execute("""select e.user_id, coalesce(p.name, u.raw_user_meta_data->>'full_name', u.email),
                u.email, e.enrolled_at, e.expires_at, e.expires_at is null or e.expires_at>statement_timestamp(),
                (select count(*) from lms.lesson_progress lp where lp.user_id=e.user_id
                    and lp.course_id=e.course_id and lp.done and lp.lesson_id in (
                        select lesson->>'id' from jsonb_array_elements(c.published->'curriculum') m
                        cross join lateral jsonb_array_elements(m->'lessons') lesson))
                from lms.enrollments e join auth.users u on u.id=e.user_id
                join lms.courses c on c.id=e.course_id left join lms.account_profiles p on p.user_id=u.id
                where e.course_id=%s order by e.enrolled_at desc, e.user_id""", (course_id,))
            rows = [{"id": str(r[0]), "name": r[1] or "Student", "email": r[2] or "",
                     "enrolledAt": r[3], "expiresAt": r[4], "active": r[5], "done": r[6]}
                    for r in cursor.fetchall()]
        total = sum(len(module.get("lessons", [])) for module in (course[0] or {}).get("curriculum", []))
        return {"learners": rows, "lessonCount": total, "canGrant": bool(course[0] and not course[1])}

    @router.get("/courses/{course_id}/learner-search")
    def search_course_learners(course_id: CourseId, q: str = Query(min_length=2, max_length=100)):
        with course_cursor() as cursor:
            cursor.execute("""select u.id, coalesce(p.name,u.raw_user_meta_data->>'full_name',u.email),u.email
                from auth.users u left join lms.account_profiles p on p.user_id=u.id
                where u.deleted_at is null and u.email_confirmed_at is not null and u.email is not null
                and (strpos(lower(u.email),lower(%s))>0 or
                     strpos(lower(coalesce(p.name,u.raw_user_meta_data->>'full_name','')),lower(%s))>0)
                and not exists(select 1 from lms.enrollments e where e.user_id=u.id and e.course_id=%s
                    and (e.expires_at is null or e.expires_at>now()))
                order by u.email limit 20""", (q, q, course_id))
            return [{"id": str(r[0]), "name": r[1] or "Student", "email": r[2]} for r in cursor.fetchall()]

    @router.post("/courses/{course_id}/learners")
    def grant_course_learner(course_id: CourseId, body: LearnerGrant, actor=Depends(require_admin)):
        if str(body.userId)==actor["id"]: raise HTTPException(403,"Choose a learner account.")
        with course_cursor() as cursor:
            cursor.execute("select published, archived_at from lms.courses where id=%s for share", (course_id,))
            course = cursor.fetchone()
            if not course or not course[0] or course[1]:
                raise HTTPException(409, "Publish the course before granting access.")
            cursor.execute("select 1 from auth.users where id=%s::uuid and deleted_at is null and email_confirmed_at is not null",
                           (str(body.userId),))
            if not cursor.fetchone():
                raise HTTPException(404, "Confirmed learner not found.")
            cursor.execute("""select pg_advisory_xact_lock(hashtextextended(%s,0))""", (str(body.userId)+":"+course_id,))
            cursor.execute("""insert into lms.enrollments(user_id,course_id,expires_at)
                values (%s::uuid,%s,now()+make_interval(days => %s::integer))
                on conflict(user_id,course_id) do update set enrolled_at=now(),
                expires_at=excluded.expires_at,test_order_id=null
                where lms.enrollments.expires_at is not null and lms.enrollments.expires_at<=now()
                returning user_id""", (str(body.userId), course_id, course[0].get("accessDays")))
            if not cursor.fetchone():
                raise HTTPException(409, "This learner already has active access.")
            record_audit_event(
                cursor, actor, "Enrollment", "Granted course access", f"{course_id}",
                target_id=str(body.userId),
                details={"updated": {"userId": str(body.userId), "courseId": course_id, "accessDays": course[0].get("accessDays")}},
            )
        return {"granted": True}

    @router.delete("/courses/{course_id}/learners/{user_id}")
    def revoke_course_learner(course_id: CourseId, user_id: UUID, actor=Depends(require_admin)):
        if str(user_id)==actor["id"]: raise HTTPException(403,"Choose a learner account.")
        with course_cursor() as cursor:
            cursor.execute("select pg_advisory_xact_lock(hashtextextended(%s,0))", (str(user_id)+":"+course_id,))
            cursor.execute("""update lms.enrollments set expires_at=greatest(clock_timestamp(),
                enrolled_at+interval '1 microsecond') where user_id=%s::uuid and course_id=%s
                and (expires_at is null or expires_at>statement_timestamp()) returning user_id""", (str(user_id), course_id))
            if not cursor.fetchone():
                raise HTTPException(404, "Active enrollment not found.")
            record_audit_event(
                cursor, actor, "Enrollment", "Revoked course access", f"{course_id}",
                target_id=str(user_id),
                details={"previous": {"userId": str(user_id), "courseId": course_id, "active": True}, "updated": {"active": False}},
            )
        return {"revoked": True}

    @router.patch("/courses/{course_id}/learners/{user_id}/extend")
    def extend_course_learner(course_id: CourseId, user_id: UUID, days: int = Query(ge=1,le=3650), actor=Depends(require_admin)):
        if str(user_id)==actor["id"]: raise HTTPException(403,"Choose a learner account.")
        with course_cursor() as cursor:
            cursor.execute("select pg_advisory_xact_lock(hashtextextended(%s,0))",(str(user_id)+":"+course_id,))
            cursor.execute("select expires_at from lms.enrollments where user_id=%s::uuid and course_id=%s for update",(str(user_id),course_id))
            row=cursor.fetchone()
            if not row: raise HTTPException(404,"Enrollment not found.")
            if row[0] is None: raise HTTPException(409,"This enrollment already has lifetime access.")
            cursor.execute("update lms.enrollments set expires_at=greatest(expires_at,now())+make_interval(days=>%s) where user_id=%s::uuid and course_id=%s returning expires_at",(days,str(user_id),course_id))
            expires=cursor.fetchone()[0]
            record_audit_event(cursor,actor,"Enrollment","Extended course access",course_id,target_id=str(user_id),details={"previous":{"expiresAt":str(row[0])},"updated":{"expiresAt":str(expires),"days":days}})
        return {"expiresAt":expires}

    @router.get("/categories")
    def list_categories(response: Response):
        response.headers["Cache-Control"] = "no-store"
        with course_cursor() as cursor:
            cursor.execute("""select k.id,k.name,k.slug,k.description,k.position,
                count(c.id) as assigned,
                count(c.id) filter (where c.published is not null and c.archived_at is null
                    and coalesce(c.published->'categoryIds','[]'::jsonb) ? k.id::text),
                count(c.id) filter (where c.published is null and c.archived_at is null),
                count(c.id) filter (where c.archived_at is not null)
                from lms.course_categories k left join lms.courses c on
                    coalesce(c.draft->'categoryIds','[]'::jsonb) ? k.id::text or
                    coalesce(c.published->'categoryIds','[]'::jsonb) ? k.id::text
                group by k.id order by k.position,k.id""")
            return [{"id":str(r[0]),"name":r[1],"slug":r[2],"description":r[3],"position":r[4],
                     "courseCount":r[5],"publishedCount":r[6],"draftCount":r[7],"archivedCount":r[8]}
                    for r in cursor.fetchall()]

    def lock_categories(cursor):
        cursor.execute("select pg_advisory_xact_lock(%s)", (CATEGORY_LOCK,))

    @router.post("/categories", status_code=201)
    def create_category(body: CategoryInput, actor=Depends(require_admin)):
        with course_cursor() as cursor:
            lock_categories(cursor)
            cursor.execute("select 1 from lms.course_categories where lower(name)=lower(%s)",(body.name,))
            if cursor.fetchone():
                raise HTTPException(409,"That category name is already in use.")
            cursor.execute("""insert into lms.course_categories(id,name,slug,description,position)
                              select %s,%s,%s,%s,coalesce(max(position),0) + 1 from lms.course_categories
                              on conflict (slug) do nothing returning id""",
                           (str(uuid4()), body.name, body.slug, body.description))
            row = cursor.fetchone()
            if row is None:
                raise HTTPException(409, "That category address is already in use.")
            record_audit_event(
                cursor, actor, "Category", "Created category", body.name,
                target_id=str(row[0]),
                details={"updated": {"name": body.name, "slug": body.slug, "description": body.description}},
            )
        invalidate_public_courses()
        return {"id": str(row[0])}

    @router.put("/categories/{category_id}")
    def update_category(category_id: UUID, body: CategoryInput, actor=Depends(require_admin)):
        with course_cursor() as cursor:
            lock_categories(cursor)
            cursor.execute("select name,slug,description from lms.course_categories where id=%s", (str(category_id),))
            prev_row = cursor.fetchone()
            if not prev_row:
                raise HTTPException(404, "Category not found.")
            cursor.execute("select 1 from lms.course_categories where lower(name)=lower(%s) and id<>%s",(body.name,str(category_id)))
            if cursor.fetchone():
                raise HTTPException(409,"That category name is already in use.")
            cursor.execute("select 1 from lms.course_categories where slug = %s and id <> %s",
                           (body.slug, str(category_id)))
            if cursor.fetchone():
                raise HTTPException(409, "That category address is already in use.")
            cursor.execute("""update lms.course_categories set name=%s,slug=%s,description=%s
                              where id=%s returning id""",
                           (body.name, body.slug, body.description, str(category_id)))
            record_audit_event(
                cursor, actor, "Category", "Updated category", body.name,
                target_id=str(category_id),
                details={
                    "previous": {"name": prev_row[0], "slug": prev_row[1], "description": prev_row[2]},
                    "updated": {"name": body.name, "slug": body.slug, "description": body.description},
                },
            )
        invalidate_public_courses()
        return {"id": str(category_id)}

    @router.put("/categories/reorder/all")
    def reorder_categories(body: CategoryOrder, actor=Depends(require_admin)):
        ids=[str(id) for id in body.ids]
        with course_cursor() as cursor:
            lock_categories(cursor)
            cursor.execute("select id::text from lms.course_categories order by position,id")
            previous=[r[0] for r in cursor.fetchall()]
            if body.expectedIds is not None and [str(id) for id in body.expectedIds] != previous:
                raise HTTPException(409,"Category order changed. Refresh and reorder again.")
            if len(ids)!=len(previous) or set(ids)!=set(previous):
                raise HTTPException(409,"Categories changed. Refresh and reorder again.")
            if ids!=previous:
                cursor.execute("""update lms.course_categories c set position=x.ord
                    from jsonb_array_elements_text(%s::jsonb) with ordinality x(id,ord)
                    where c.id::text=x.id""",(json.dumps(ids),))
                record_audit_event(cursor,actor,"Category","Reordered categories","Catalogue order",
                    details={"previous":{"ids":previous},"updated":{"ids":ids}})
        invalidate_public_courses()
        return {"ids":ids}

    @router.post("/categories/{category_id}/move")
    def move_category(category_id: UUID, body: CategoryMove, actor=Depends(require_admin)):
        with course_cursor() as cursor:
            lock_categories(cursor)
            cursor.execute("select id::text,position,name from lms.course_categories order by position,id")
            rows = cursor.fetchall()
            ids = [row[0] for row in rows]
            if str(category_id) not in ids:
                raise HTTPException(404, "Category not found.")
            index = ids.index(str(category_id))
            target = index + body.direction
            if 0 <= target < len(rows) and target != index:
                cursor.execute("update lms.course_categories set position=%s where id=%s",
                               (rows[target][1], ids[index]))
                cursor.execute("update lms.course_categories set position=%s where id=%s",
                               (rows[index][1], ids[target]))
                record_audit_event(
                    cursor, actor, "Category", "Reordered category", rows[index][2],
                    target_id=str(category_id),
                    details={"previous": {"position": rows[index][1]}, "updated": {"position": rows[target][1]}},
                )
        invalidate_public_courses()
        return {"id": str(category_id)}

    @router.delete("/categories/{category_id}", status_code=204)
    def delete_category(category_id: UUID, actor=Depends(require_admin)):
        with course_cursor() as cursor:
            lock_categories(cursor)
            cid = str(category_id)
            set_admin_actor(cursor, actor)
            cursor.execute("delete from lms.course_categories where id=%s returning name,slug", (cid,))
            deleted_row = cursor.fetchone()
            if not deleted_row:
                raise HTTPException(404, "Category not found.")
            cursor.execute("""update lms.courses set
                draft=case when coalesce(draft->'categoryIds','[]'::jsonb) ? %s
                    then jsonb_set(draft,'{categoryIds}',(draft->'categoryIds') - %s::text) else draft end,
                published=case when coalesce(published->'categoryIds','[]'::jsonb) ? %s
                    then jsonb_set(published,'{categoryIds}',(published->'categoryIds') - %s::text) else published end,
                revision=revision+1,updated_at=now()
                where coalesce(draft->'categoryIds','[]'::jsonb) ? %s
                    or coalesce(published->'categoryIds','[]'::jsonb) ? %s returning id""",(cid,)*6)
            affected=[r[0] for r in cursor.fetchall()]
            record_audit_event(
                cursor, actor, "Category", "Deleted category", deleted_row[0],
                target_id=cid,
                details={"previous": {"name": deleted_row[0], "slug": deleted_row[1]},"affectedCourseIds":affected},
            )
        invalidate_public_courses()
        return Response(status_code=204)

    @router.get("/courses/{course_id}/reviews")
    def course_reviews_admin(
        course_id: CourseId,
        response: Response,
        search: str = Query("", max_length=120),
        rating: int = Query(0, ge=0, le=5),
        status: Literal["all", "published", "hidden", "reported"] = "all",
        sort: Literal["recent", "high", "low", "helpful"] = "recent",
        limit: int = Query(20, ge=1, le=50),
        offset: int = Query(0, ge=0, le=10000),
    ):
        response.headers["Cache-Control"] = "no-store"
        order_sql = {
            "recent": "updated_at desc, id",
            "high": "rating desc, updated_at desc, id",
            "low": "rating asc, updated_at desc, id",
            "helpful": "helpful desc, updated_at desc, id",
        }[sort]
        with course_cursor() as cursor:
            cursor.execute("select 1 from lms.courses where id = %s", (course_id,))
            if not cursor.fetchone():
                raise HTTPException(404, "Course not found.")
            cursor.execute(
                """select r.rating, count(*),
                          count(*) filter (where exists(
                              select 1 from lms.community_hidden h
                              where h.course_id = r.course_id and h.kind = 'review' and h.target = r.user_id::text
                          )),
                          count(*) filter (where exists(
                              select 1 from lms.community_reports rep
                              where rep.course_id = r.course_id and rep.kind = 'review' and rep.target = r.user_id::text
                          ))
                   from lms.course_reviews r
                   where r.course_id = %s
                   group by r.rating""",
                (course_id,),
            )
            breakdown = {str(i): 0 for i in range(1, 6)}
            total_all = 0
            hidden_count = 0
            reported_count = 0
            weighted_sum = 0
            for r_val, cnt, hid_cnt, rep_cnt in cursor.fetchall():
                breakdown[str(r_val)] = int(cnt)
                total_all += int(cnt)
                hidden_count += int(hid_cnt)
                reported_count += int(rep_cnt)
                weighted_sum += int(r_val) * int(cnt)

            status_sql = {
                "all": "true",
                "published": "not is_hidden",
                "hidden": "is_hidden",
                "reported": "report_count > 0",
            }[status]

            cursor.execute(
                f"""with base as (
                    select r.user_id::text as id,
                           coalesce(p.name, nullif(trim(u.raw_user_meta_data->>'full_name'), ''),
                                    nullif(split_part(coalesce(u.email,''),'@',1),''), 'Student') as name,
                           coalesce(u.email, '') as email,
                           r.rating, r.body, r.updated_at,
                           coalesce((select count(*) from lms.course_review_votes v
                                     where v.course_id = r.course_id and v.reviewer_id = r.user_id and v.helpful), 0) as helpful,
                           coalesce((select count(*) from lms.course_review_votes v
                                     where v.course_id = r.course_id and v.reviewer_id = r.user_id and not v.helpful), 0) as unhelpful,
                           exists(select 1 from lms.community_hidden h
                                  where h.course_id = r.course_id and h.kind = 'review' and h.target = r.user_id::text) as is_hidden,
                           coalesce((select count(*) from lms.community_reports rep
                                     where rep.course_id = r.course_id and rep.kind = 'review' and rep.target = r.user_id::text), 0) as report_count,
                           coalesce((select array_agg(rep.reason order by rep.created_at desc)
                                     from lms.community_reports rep
                                     where rep.course_id = r.course_id and rep.kind = 'review' and rep.target = r.user_id::text), array[]::text[]) as report_reasons
                    from lms.course_reviews r
                    join auth.users u on u.id = r.user_id
                    left join lms.account_profiles p on p.user_id = u.id
                    where r.course_id = %s
                )
                select id, name, email, rating, body, updated_at, helpful, unhelpful, is_hidden, report_count, report_reasons
                from base
                where (%s = 0 or rating = %s)
                  and ({status_sql})
                  and (%s = '' or strpos(lower(concat_ws(' ', name, email, body)), lower(%s)) > 0)
                order by {order_sql}
                limit %s offset %s""",
                (course_id, rating, rating, search.strip(), search.strip(), limit + 1, offset),
            )
            rows = cursor.fetchall()
        has_more = len(rows) > limit
        reviews = [
            {
                "id": r[0], "name": r[1], "email": r[2], "rating": r[3], "body": r[4],
                "updatedAt": r[5], "helpful": r[6], "unhelpful": r[7],
                "hidden": r[8], "reportCount": r[9], "reportReasons": list(r[10] or []),
            }
            for r in rows[:limit]
        ]
        return {
            "summary": {
                "total": total_all,
                "average": round(weighted_sum / total_all, 1) if total_all else 0.0,
                "breakdown": breakdown,
                "hiddenCount": hidden_count,
                "reportedCount": reported_count,
            },
            "reviews": reviews,
            "hasMore": has_more,
        }

    @router.post("/courses/{course_id}/reviews/{reviewer_id}/visibility")
    def set_review_visibility(
        course_id: CourseId,
        reviewer_id: UUID,
        body: ReviewVisibility,
        response: Response,
        actor=Depends(require_admin),
    ):
        response.headers["Cache-Control"] = "no-store"
        target_uid = str(reviewer_id)
        with course_cursor() as cursor:
            cursor.execute("select 1 from lms.course_reviews where course_id = %s and user_id = %s::uuid", (course_id, target_uid))
            if not cursor.fetchone():
                raise HTTPException(404, "Review not found.")
            if body.action == "hide":
                cursor.execute(
                    """insert into lms.community_hidden(course_id, kind, target)
                       values (%s, 'review', %s) on conflict do nothing""",
                    (course_id, target_uid),
                )
                cursor.execute(
                    """update lms.community_reports
                       set state = 'hidden', resolved_at = now(), resolved_by = %s
                       where course_id = %s and kind = 'review' and target = %s and state = 'open'""",
                    (actor.get("email") or actor["id"], course_id, target_uid),
                )
                record_audit_event(
                    cursor, actor, "Moderation", "Hid course review", f"{course_id} / {target_uid}",
                    target_id=target_uid, entity_type="moderation", action_key="review.hide",
                    details={"updated": {"hidden": True, "courseId": course_id}},
                )
            else:
                cursor.execute(
                    "delete from lms.community_hidden where course_id = %s and kind = 'review' and target = %s",
                    (course_id, target_uid),
                )
                cursor.execute(
                    """update lms.community_reports
                       set state = 'dismissed', resolved_at = now(), resolved_by = %s
                       where course_id = %s and kind = 'review' and target = %s and state = 'open'""",
                    (actor.get("email") or actor["id"], course_id, target_uid),
                )
                record_audit_event(
                    cursor, actor, "Moderation", "Restored course review", f"{course_id} / {target_uid}",
                    target_id=target_uid, entity_type="moderation", action_key="review.restore",
                    details={"updated": {"hidden": False, "courseId": course_id}},
                )
        invalidate_public_courses()
        return {"hidden": body.action == "hide"}

    app.include_router(router)

