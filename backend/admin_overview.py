"""Server data for the rebuilt administration overview."""

from fastapi import Depends, Response


def register_admin_overview(app, require_admin, course_cursor):
    @app.get("/api/v1/admin/overview")
    def overview(response: Response, admin=Depends(require_admin)):
        response.headers["Cache-Control"] = "no-store"
        with course_cursor() as cursor:
            cursor.execute(
                """select
                     (select count(*) from auth.users where id::text <> %s and deleted_at is null
                        and id not in (select user_id from lms.user_roles)),
                     (select count(*) from lms.courses where published is not null and archived_at is null),
                     (select count(*) from lms.courses where published is null and archived_at is null),
                     (select count(*) from lms.enrollments),
                     (select count(*) from lms.issued_certificates)""",
                (admin["id"],),
            )
            learners, courses, drafts, enrollments, certificates = cursor.fetchone()
            cursor.execute(
                """select coalesce(nullif(draft->>'title', ''), published->>'title', id),
                          case when archived_at is not null then 'Archived'
                               when published is not null then 'Published' else 'Draft' end,
                          updated_at
                   from lms.courses
                   order by updated_at desc, id
                   limit 8"""
            )
            recent = [
                {"title": title, "status": status, "updatedAt": updated_at}
                for title, status, updated_at in cursor.fetchall()
            ]
        return {
            "totals": {
                "learners": learners,
                "courses": courses,
                "drafts": drafts,
                "enrollments": enrollments,
                "certificates": certificates,
            },
            "recent": recent,
        }

