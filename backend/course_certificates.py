import base64
import hashlib
import json
import os
import re
from datetime import date, datetime, timezone
from io import BytesIO
from pathlib import Path
from secrets import token_hex
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from PIL import Image, ImageDraw, ImageFont, ImageOps, UnidentifiedImageError
from pydantic import BaseModel, Field, StrictBool
from database import set_admin_actor

DEFAULT_POSITIONS = {"name": [50, 43], "course": [50, 59], "date": [50, 72], "code": [50, 90]}
CODE_PATTERN = re.compile(r"AOTMS-[0-9]{4}-[A-F0-9]{24}")
DEMO_CERTIFICATE_CODE = "AOTMS-2026-000000000000000000000001"
FIELDS = "code, course_title, course_type, recipient, issued_on, template, template_version"


def certificate_requirements(version, requires_pass):
    curriculum = version["curriculum"]
    return [
        {"id": lesson["id"], "title": lesson["title"], "module": module["title"],
         "passRequired": requires_pass(version, lesson), "type": lesson["type"]}
        for module in curriculum for lesson in module["lessons"]
        if (lesson["requiredForCertificate"] if lesson.get("requiredForCertificate") is not None
            else module.get("requiredForCertificate") is not False)
    ]


def background_image(value, *, profile=False):
    if not isinstance(value, str):
        raise ValueError("Invalid certificate background.")
    prefix, _, encoded = value.partition(",")
    formats = {"data:image/png;base64": "PNG", "data:image/jpeg;base64": "JPEG"}
    if profile:
        formats["data:image/webp;base64"] = "WEBP"
    if prefix not in formats or len(encoded) > (1_398_104 if profile else 500000):
        raise ValueError("Use a PNG or JPEG background up to 375 KB.")
    try:
        decoded = base64.b64decode(encoded, validate=True)
        if profile and len(decoded) > 1024 * 1024:
            raise ValueError("Profile image is too large.")
        with Image.open(BytesIO(decoded), formats=[formats[prefix]]) as image:
            if profile and (image.width > 2400 or image.height > 2400):
                raise ValueError("Profile image dimensions exceed 2400×2400.")
            if not profile and (not 500 <= image.width <= 2400 or not 330 <= image.height <= 1800):
                raise ValueError("Use a background between 500×330 and 2400×1800 pixels.")
            return image.convert("RGB")
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError) as error:
        raise ValueError("The certificate background could not be opened within the supported size limits.") from error


def certificate_template(value):
    if value is None:
        return {"design": "aotms-classic-1", "positions": DEFAULT_POSITIONS}
    if not isinstance(value, dict):
        raise ValueError("Invalid certificate template.")
    positions = value.get("positions") or {}
    if not isinstance(positions, dict):
        raise ValueError("Invalid certificate field positions.")
    updated = {}
    for key, default in DEFAULT_POSITIONS.items():
        point = positions.get(key, default)
        if not isinstance(point, list) or len(point) != 2 or any(
            type(coordinate) not in (int, float) or not 5 <= coordinate <= 95 for coordinate in point
        ):
            raise ValueError("Certificate field positions must be between 5% and 95%.")
        updated[key] = point
    result = {"design": "aotms-classic-1", "positions": updated}
    if image := value.get("image"):
        background_image(image)
        result.update(design="uploaded-1", image=image)
    return result


def missing_requirements(cursor, user_id, course_id, requirements):
    cursor.execute("""select lesson_id, done, passed from lms.lesson_progress
                      where user_id=%s::uuid and course_id=%s""", (user_id, course_id))
    progress = {lesson_id: (done, passed) for lesson_id, done, passed in cursor.fetchall()}
    exams = [item["id"] for item in requirements if item["type"] == "exam" and item["passRequired"]]
    passed_exams = set()
    if exams:
        cursor.execute("""select lesson_id from lms.assessment_attempts
                          where user_id=%s::uuid and course_id=%s and kind='exam' and state='Passed'""",
                       (user_id, course_id))
        passed_exams = {row[0] for row in cursor.fetchall()}
    missing = []
    for item in requirements:
        done, passed = progress.get(item["id"], (False, False))
        if item["id"] in exams:
            passed = passed and item["id"] in passed_exams
        if item["passRequired"] and not passed:
            missing.append({**item, "reason": "Pass required"})
        elif not done:
            missing.append({**item, "reason": "Completion required"})
    return missing


def issue_certificate(cursor, user_id, course_id, requires_pass):
    cursor.execute(
        """select c.published, coalesce(p.name, u.raw_user_meta_data->>'full_name',
                    u.raw_user_meta_data->>'name', ''), split_part(coalesce(u.email,''),'@',1)
           from lms.enrollments e join lms.courses c on c.id=e.course_id
           join auth.users u on u.id=e.user_id
           left join lms.account_profiles p on p.user_id=u.id
           where e.user_id=%s::uuid and e.course_id=%s and c.published is not null
             and (e.expires_at is null or e.expires_at > now())
             and not exists (select 1 from lms.issued_certificates i
                             where i.user_id=e.user_id and i.course_id=e.course_id)
           for share of c""", (user_id, course_id),
    )
    row = cursor.fetchone()
    if not row:
        return
    version, name, fallback = row
    if (version.get("completion") or {}).get("certificate") is not True:
        return
    requirements = certificate_requirements(version, requires_pass)
    if not requirements:
        return
    if missing_requirements(cursor, user_id, course_id, requirements):
        return
    template = certificate_template(version.get("certificateTemplate"))
    try:
        cursor.execute("select settings->'certificates' from lms.platform_settings where singleton")
        cert_row = cursor.fetchone()
        cert_defaults = cert_row[0] if cert_row and isinstance(cert_row[0], dict) else {}
    except Exception:
        cert_defaults = {}
    if cert_defaults:
        if cert_defaults.get("signatoryName"):
            template["signatoryName"] = cert_defaults["signatoryName"]
        if cert_defaults.get("signatoryDesignation"):
            template["signatoryDesignation"] = cert_defaults["signatoryDesignation"]
        if cert_defaults.get("signatureImage"):
            template["signatureImage"] = cert_defaults["signatureImage"]
        if cert_defaults.get("footerText") is not None:
            template["footerText"] = cert_defaults["footerText"]
        if cert_defaults.get("defaultTemplate"):
            template["defaultTemplate"] = cert_defaults["defaultTemplate"]
    snapshot = json.dumps(template, sort_keys=True)
    template_version = hashlib.sha256(snapshot.encode()).hexdigest()
    issued = datetime.now(timezone.utc).date()
    code = f"AOTMS-{issued.year}-{token_hex(12).upper()}"
    while code == DEMO_CERTIFICATE_CODE:
        code = f"AOTMS-{issued.year}-{token_hex(12).upper()}"
    facts = version.get("facts") or []
    recipient = " ".join(name.split()) or " ".join(re.split(r"[._+-]+", fallback)).title() or "Student"
    cursor.execute(
        """insert into lms.issued_certificates
           (code,user_id,course_id,course_title,course_type,recipient,issued_on,template,template_version)
           values (%s,%s::uuid,%s,%s,%s,%s,%s,%s::jsonb,%s)
           on conflict (user_id,course_id) do nothing returning code""",
        (code, user_id, course_id, version["title"], facts[2] if len(facts) > 2 else "Course",
         recipient[:100], issued, snapshot, template_version),
    )
    if cursor.fetchone():
        try:
            from audit_log import record_audit_event
            record_audit_event(
                cursor, None, "Certificates", "Issued certificate", version["title"],
                target_id=code, entity_type="certificate", action_key="certificate.issue",
                actor_role="system", details={"updated": {"recipient": recipient[:100], "courseId": course_id}},
            )
        except Exception:
            pass


def serialize(row):
    code, title, course_type, name, issued, _, template_version = row
    return {"id": code, "course": title, "type": course_type, "recipient": name,
            "completed": issued, "templateVersion": template_version}


def font(size):
    paths = [os.getenv("CERTIFICATE_FONT_FILE"), "C:/Windows/Fonts/arial.ttf",
             "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"]
    for path in paths:
        if path and Path(path).is_file():
            return ImageFont.truetype(path, size)
    return ImageFont.load_default(size=size)


def certificate_serif(size, italic=False):
    names = (["C:/Windows/Fonts/georgiai.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSerif-Italic.ttf"]
             if italic else ["C:/Windows/Fonts/georgia.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf"])
    for path in names:
        if Path(path).is_file():
            return ImageFont.truetype(path, size)
    return font(size)


def paper_background():
    gradient = Image.frombytes("L", (256, 256), bytes(
        round(255 * (1 - abs((x + y) / 255 - 1)))
        for y in range(256) for x in range(256)
    )).resize((1600, 1100), Image.Resampling.BILINEAR)
    paper = ImageOps.colorize(gradient, "#eee5d0", "#fffef9")
    texture = Image.new("RGBA", paper.size)
    lines = ImageDraw.Draw(texture)
    for x in range(-1100, 1600, 6):
        lines.line((x, 0, x + 1100, 1100), fill=(145, 116, 63, 12), width=1)
    return Image.alpha_composite(paper.convert("RGBA"), texture).convert("RGB")


def paper_seal(draw, cx, cy, radius):
    gold = "#99752f"
    draw.polygon([(cx-radius*.55, cy+radius*.45), (cx-radius*.8, cy+radius*1.65),
                  (cx, cy+radius*1.22), (cx+radius*.8, cy+radius*1.65),
                  (cx+radius*.55, cy+radius*.45)], fill="#d6b86e", outline=gold)
    for scale, width in ((1, 4), (.77, 2)):
        r = radius * scale
        draw.ellipse((cx-r, cy-r, cx+r, cy+r), outline=gold, width=width)
    draw.line([(cx-radius*.4, cy), (cx-radius*.1, cy+radius*.3),
               (cx+radius*.48, cy-radius*.35)], fill=gold, width=max(3, int(radius*.12)), joint="curve")


def render_certificate(row, file_format):
    code, title, _, name, issued, template, _ = row
    image = background_image(template["image"]) if template.get("image") else paper_background()
    draw = ImageDraw.Draw(image)
    width, height = image.size

    def text(value, point, ratio, color="#1c2d47", serif=False, italic=False):
        x, y = (point[0] * width / 100, point[1] * height / 100)
        size = max(9, round(width * ratio))
        available = max(25, min(x, width - x) * 1.83)
        get_face = (lambda n: certificate_serif(n, italic)) if serif else font
        face = get_face(size)
        while size > 9 and draw.textlength(value, font=face) > available:
            size -= 1
            face = get_face(size)
        draw.text((x, y), value, anchor="mm", font=face, fill=color)

    if not template.get("image"):
        draw.rectangle((34, 34, width - 34, height - 34), outline="#b49860", width=5)
        draw.rectangle((43, 43, width - 43, height - 43), outline="#b49860", width=2)
        text("AOTMS", (50, 13), .033, "#1c2d47")
        text("Sample certificate" if code == DEMO_CERTIFICATE_CODE else "Certificate of achievement",
             (50, 18), .014, "#765619")
        text("Certificate of Completion", (50, 27), .039, serif=True)
        text("Presented to", (50, 36), .019, serif=True)
        text("for completing", (50, 52), .019, serif=True)
        paper_seal(draw, width * .5, height * .81, height * .035)
        draw.line((width*.30, height*.85, width*.43, height*.85), fill="#aa8848", width=2)
        draw.line((width*.57, height*.85, width*.70, height*.85), fill="#aa8848", width=2)
    positions = template["positions"]
    text(name, positions["name"], .043, serif=not template.get("image"), italic=True)
    text(title, positions["course"], .027, serif=not template.get("image"))
    text("Issued " + issued.isoformat(), positions["date"], .019,
         "#765619" if not template.get("image") else "#1c2d47", serif=not template.get("image"))
    text(code, positions["code"], .015)
    stream = BytesIO()
    image.save(stream, format=file_format, resolution=150)
    return stream.getvalue()


class CertificateStatus(BaseModel):
    revoked: StrictBool
    reason: str = Field(default="", max_length=500)


def admin_certificate(row):
    code, course, recipient, issued, revoked = row
    return {"id": code, "course": course, "student": recipient, "date": issued,
            "status": "Revoked" if revoked else "Issued"}


def register_certificates(app, current_user, course_cursor, requires_pass, require_admin):
    router = APIRouter(prefix="/api/v1", tags=["Certificates"])

    @router.get("/admin/certificate-directory", dependencies=[Depends(require_admin)])
    def certificate_directory(response: Response, search: str = Query("", max_length=180),
                              status: str = Query("all", pattern="^(all|issued|revoked)$"),
                              direction: str = Query("desc", pattern="^(asc|desc)$"),
                              course: str = Query("",max_length=100), start: date | None = None, end: date | None = None,
                              offset: int = Query(0, ge=0, le=1000000)):
        response.headers["Cache-Control"] = "no-store"
        if start and end and start>end:
            raise HTTPException(422,"Choose a valid date range.")
        with course_cursor() as cursor:
            cursor.execute("select count(*),count(*) filter(where revoked_at is null),count(*) filter(where revoked_at is not null) from lms.issued_certificates")
            total,valid,revoked=cursor.fetchone()
            rows_where=["(%s='' or strpos(lower(concat_ws(' ',i.code,i.course_title,i.recipient,u.email)),lower(%s))>0)","(%s='all' or (%s='issued' and i.revoked_at is null) or (%s='revoked' and i.revoked_at is not null))"]
            args=[search.strip(),search.strip(),status,status,status]
            for clause,value in [("i.course_id=%s",course),("i.issued_on>=%s",start),("i.issued_on<=%s",end)]:
                if value: rows_where.append(clause);args.append(value)
            where=" and ".join(rows_where)
            cursor.execute("select count(*) from lms.issued_certificates i join auth.users u on u.id=i.user_id where "+where,args)
            matching=cursor.fetchone()[0]
            cursor.execute("select i.code,i.course_title,i.recipient,i.issued_on,i.revoked_at,u.email from lms.issued_certificates i join auth.users u on u.id=i.user_id where "+where+" order by i.issued_on "+direction+",i.code limit 31 offset %s",(*args,offset))
            rows=cursor.fetchall()
        return {"items":[{**admin_certificate(r[:5]),"email":r[5]} for r in rows[:30]],"hasMore":len(rows)>30,"total":matching,"summary":{"total":total,"valid":valid,"revoked":revoked}}

    @router.get("/admin/certificates", dependencies=[Depends(require_admin)])
    def admin_library(response: Response, offset: int = Query(0, ge=0), limit: int = Query(100, ge=1, le=100)):
        response.headers["Cache-Control"] = "no-store"
        with course_cursor() as cursor:
            cursor.execute("""select code, course_title, recipient, issued_on, revoked_at
                              from lms.issued_certificates order by issued_on desc, code
                              limit %s offset %s""", (limit, offset))
            return [admin_certificate(row) for row in cursor.fetchall()]

    @router.get("/admin/certificate-courses", dependencies=[Depends(require_admin)])
    def certificate_courses(response: Response):
        response.headers["Cache-Control"] = "no-store"
        with course_cursor() as cursor:
            cursor.execute("""select c.id, coalesce(c.published->>'title',c.draft->>'title',c.id),
                c.published->'completion'->'certificate' is not distinct from 'true'::jsonb,
                c.draft->'completion'->'certificate' is not distinct from 'true'::jsonb,
                coalesce(i.active,0), coalesce(i.revoked,0), i.latest
                from lms.courses c left join (
                    select course_id, count(*) filter (where revoked_at is null) active,
                        count(*) filter (where revoked_at is not null) revoked, max(issued_on) latest
                    from lms.issued_certificates group by course_id
                ) i on i.course_id=c.id
                where i.course_id is not null or c.published->'completion'->'certificate'='true'::jsonb
                   or c.draft->'completion'->'certificate'='true'::jsonb
                order by lower(coalesce(c.published->>'title',c.draft->>'title',c.id)), c.id""")
            return [dict(id=key, title=title, enabled=enabled, draftEnabled=draft_enabled,
                         active=active, revoked=revoked, lastIssued=latest)
                    for key, title, enabled, draft_enabled, active, revoked, latest in cursor.fetchall()]

    @router.get("/admin/certificate-courses/{course_id}", dependencies=[Depends(require_admin)])
    def certificate_course(course_id: str, response: Response):
        response.headers["Cache-Control"] = "no-store"
        with course_cursor() as cursor:
            cursor.execute("""select published, draft->>'title',
                (draft->'certificateTemplate' is distinct from published->'certificateTemplate'
                 or draft->'completion'->'certificate' is distinct from published->'completion'->'certificate')
                from lms.courses where id=%s""", (course_id,))
            row = cursor.fetchone()
        if not row:
            raise HTTPException(404, "Course not found.")
        version, draft_title, draft_changed = row
        version = version or {}
        title = version.get("title") or draft_title or course_id
        enabled = (version.get("completion") or {}).get("certificate") is True
        preview = None
        if enabled:
            sample = ("SAMPLE", title, "Course", "Sample Learner", datetime.now(timezone.utc).date(),
                      certificate_template(version.get("certificateTemplate")), "")
            preview = base64.b64encode(render_certificate(sample, "PNG")).decode()
        return {"title": title, "enabled": enabled, "draftChanged": draft_changed, "preview": preview,
                "requirements": certificate_requirements(version, requires_pass) if enabled else []}

    @router.get("/admin/certificate-records", dependencies=[Depends(require_admin)])
    def certificate_records(response: Response, course_id: str = Query("", max_length=100),
                            search: str = Query("", max_length=180), status: str = Query("", pattern="^(Issued|Revoked)?$"),
                            offset: int = Query(0, ge=0), limit: int = Query(50, ge=1, le=100)):
        response.headers["Cache-Control"] = "no-store"
        with course_cursor() as cursor:
            cursor.execute("""select code, course_title, recipient, issued_on, revoked_at, course_id
                from lms.issued_certificates
                where (%s='' or course_id=%s)
                  and (%s='' or strpos(lower(recipient),lower(%s))>0 or strpos(lower(code),lower(%s))>0)
                  and (%s='' or (revoked_at is null)=(%s='Issued'))
                order by issued_on desc, code limit %s offset %s""",
                (course_id, course_id, search, search, search, status, status, limit + 1, offset))
            rows = cursor.fetchall()
        return {"items": [{**admin_certificate(row[:5]), "courseId": row[5]} for row in rows[:limit]],
                "hasMore": len(rows) > limit}

    @router.get("/admin/certificate-courses/{course_id}/students", dependencies=[Depends(require_admin)])
    def certificate_students(course_id: str, response: Response, search: str = Query(..., min_length=2, max_length=180)):
        response.headers["Cache-Control"] = "no-store"
        with course_cursor() as cursor:
            cursor.execute("""select u.id, coalesce(nullif(p.name,''), nullif(u.raw_user_meta_data->>'full_name',''),
                                u.email, 'Student'), u.email
                from lms.enrollments e join auth.users u on u.id=e.user_id
                left join lms.account_profiles p on p.user_id=u.id
                where e.course_id=%s and u.deleted_at is null and
                  strpos(lower(concat_ws(' ',p.name,u.raw_user_meta_data->>'full_name',u.email)),lower(%s))>0
                order by 2, u.id limit 25""", (course_id, search))
            return [dict(id=str(user_id), name=name, email=email) for user_id, name, email in cursor.fetchall()]

    @router.get("/admin/certificate-courses/{course_id}/eligibility/{user_id}", dependencies=[Depends(require_admin)])
    def certificate_eligibility(course_id: str, user_id: UUID, response: Response):
        response.headers["Cache-Control"] = "no-store"
        with course_cursor() as cursor:
            cursor.execute("""select c.published, e.expires_at is null or e.expires_at > now(),
                         i.code,i.revoked_at
                from lms.enrollments e join lms.courses c on c.id=e.course_id
                left join lms.issued_certificates i on i.course_id=e.course_id and i.user_id=e.user_id
                where e.course_id=%s and e.user_id=%s::uuid""", (course_id, str(user_id)))
            row = cursor.fetchone()
            if not row:
                raise HTTPException(404, "Student enrollment not found.")
            version, active, code, revoked = row
            enabled = bool(version and (version.get("completion") or {}).get("certificate") is True)
            requirements = certificate_requirements(version, requires_pass) if enabled else []
            missing = missing_requirements(cursor, str(user_id), course_id, requirements) if requirements else []
            return {"eligible": active and bool(requirements) and not missing, "activeEnrollment": active,
                    "enabled": enabled, "total": len(requirements), "missing": missing,
                    "existing": {"id": code, "status": "Revoked" if revoked else "Issued"} if code else None}

    @router.get("/admin/certificate-records/{code}", dependencies=[Depends(require_admin)])
    def certificate_record(code: str, response: Response):
        response.headers["Cache-Control"] = "no-store"
        if not CODE_PATTERN.fullmatch(code):
            raise HTTPException(404, "Certificate not found.")
        with course_cursor() as cursor:
            cursor.execute("select " + FIELDS + ", revoked_at, course_id, revocation_reason from lms.issued_certificates where code=%s", (code,))
            row = cursor.fetchone()
            if not row:
                raise HTTPException(404, "Certificate not found.")
            cursor.execute("""select action, actor, created_at, details from lms.admin_events
                              where category in ('Certificate','Certificates') and (target=%s or target_id=%s) order by id desc""", (code,code))
            history = [dict(action=action, actor=actor, date=when, reason=(details or {}).get("summary") if isinstance(details,dict) else None) for action, actor, when, details in cursor.fetchall()]
        history.append(dict(action="Issued", actor=None, date=row[4]))
        return {**admin_certificate((row[0], row[1], row[3], row[4], row[7])), "courseId": row[8],
                "history": history, "templateVersion": row[6], "revocationReason": row[9],
                "preview": base64.b64encode(render_certificate(row[:7], "PNG")).decode()}

    @router.patch("/admin/certificates/{code}", dependencies=[Depends(require_admin)])
    def change_status(code: str, body: CertificateStatus, response: Response, admin=Depends(require_admin)):
        response.headers["Cache-Control"] = "no-store"
        if not CODE_PATTERN.fullmatch(code):
            raise HTTPException(404, "Certificate not found.")
        if body.revoked and not body.reason.strip():
            raise HTTPException(422,"Enter a reason for revocation.")
        with course_cursor() as cursor:
            set_admin_actor(cursor, admin)
            cursor.execute("""update lms.issued_certificates
                              set revoked_at = case when %s then coalesce(revoked_at, now()) else null end,
                                  revocation_reason = case when %s then coalesce(revocation_reason,%s) else null end
                              where code = %s returning code, course_title, recipient, issued_on, revoked_at""",
                           (body.revoked, body.revoked, body.reason.strip(), code))
            row = cursor.fetchone()
        if not row:
            raise HTTPException(404, "Certificate not found.")
        return admin_certificate(row)

    @router.get("/admin/certificate-records/{code}/pdf", dependencies=[Depends(require_admin)])
    def admin_download(code: str):
        if not CODE_PATTERN.fullmatch(code): raise HTTPException(404,"Certificate not found.")
        with course_cursor() as cursor:
            cursor.execute("select "+FIELDS+",revoked_at from lms.issued_certificates where code=%s",(code,))
            row=cursor.fetchone()
        if not row or row[-1]: raise HTTPException(404,"Valid certificate not found.")
        return Response(render_certificate(row[:7],"PDF"),media_type="application/pdf",headers={"Cache-Control":"no-store","Content-Disposition":f'attachment; filename="{code}.pdf"'})

    @router.get("/me/certificates")
    def library(response: Response, user=Depends(current_user)):
        response.headers["Cache-Control"] = "no-store"
        with course_cursor() as cursor:
            cursor.execute("select " + FIELDS + " from lms.issued_certificates where user_id=%s::uuid "
                           "and revoked_at is null order by issued_on desc, code", (user["id"],))
            return [serialize(row) for row in cursor.fetchall()]

    @router.post("/me/certificates/sync")
    def sync(response: Response, user=Depends(current_user)):
        response.headers["Cache-Control"] = "no-store"
        with course_cursor() as cursor:
            cursor.execute("""select e.course_id from lms.enrollments e join lms.courses c on c.id=e.course_id
                              where e.user_id=%s::uuid and c.published->'completion'->'certificate'='true'::jsonb
                              and (e.expires_at is null or e.expires_at > now())
                              and not exists (select 1 from lms.issued_certificates i
                                where i.user_id=e.user_id and i.course_id=e.course_id)
                              and exists (select 1 from lms.lesson_progress p
                                where p.user_id=e.user_id and p.course_id=e.course_id and p.done)
                              order by e.course_id""",
                           (user["id"],))
            for (course_id,) in cursor.fetchall():
                issue_certificate(cursor, user["id"], course_id, requires_pass)
            cursor.execute("select " + FIELDS + " from lms.issued_certificates where user_id=%s::uuid "
                           "and revoked_at is null order by issued_on desc, code", (user["id"],))
            return [serialize(row) for row in cursor.fetchall()]

    @router.get("/me/certificates/{code}/{kind}")
    def download(code: str, kind: str, user=Depends(current_user)):
        if not CODE_PATTERN.fullmatch(code) or kind not in ("pdf", "png"):
            raise HTTPException(404, "Certificate not found.")
        with course_cursor() as cursor:
            cursor.execute("select " + FIELDS + " from lms.issued_certificates where user_id=%s::uuid and code=%s and revoked_at is null",
                           (user["id"], code))
            row = cursor.fetchone()
        if not row:
            raise HTTPException(404, "Certificate not found.")
        return Response(render_certificate(row, kind.upper()),
                        media_type="application/pdf" if kind == "pdf" else "image/png",
                        headers={"Cache-Control": "no-store", "Content-Disposition": f'attachment; filename="{code}.{kind}"'})

    @router.get("/certificates/{code}")
    def verify(code: str, response: Response):
        response.headers["Cache-Control"] = "no-store"
        if code == DEMO_CERTIFICATE_CODE:
            return {"id": code, "recipient": "Demo Student", "course": "Python Fundamentals",
                    "completed": "2026-01-15", "demo": True}
        if not CODE_PATTERN.fullmatch(code):
            raise HTTPException(404, "Certificate not found.")
        with course_cursor() as cursor:
            cursor.execute("select " + FIELDS + ", revoked_at from lms.issued_certificates where code=%s", (code,))
            row = cursor.fetchone()
        if not row:
            raise HTTPException(404, "Certificate not found.")
        if row[-1]:
            return {"id": code, "status": "revoked"}
        details = serialize(row[:-1])
        return {key: details[key] for key in ("id", "course", "recipient", "completed")}

    @router.get("/certificates/{code}/{kind}")
    def public_certificate_file(code: str, kind: str):
        if not CODE_PATTERN.fullmatch(code) or kind not in ("png", "pdf"):
            raise HTTPException(404, "Certificate not found.")
        if code == DEMO_CERTIFICATE_CODE:
            row = (code, "Python Fundamentals", "", "Demo Student", date(2026, 1, 15),
                   certificate_template(None), "demo")
        else:
            with course_cursor() as cursor:
                cursor.execute("select " + FIELDS + ", revoked_at from lms.issued_certificates where code=%s", (code,))
                row = cursor.fetchone()
            if not row or row[-1]:
                raise HTTPException(404, "Valid certificate not found.")
            row = row[:-1]
        return Response(render_certificate(row, kind.upper()),
                        media_type="application/pdf" if kind == "pdf" else "image/png",
                        headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
                                 "Content-Disposition": f'attachment; filename="{code}.pdf"' if kind == "pdf" else "inline"})

    app.include_router(router)
