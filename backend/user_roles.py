"""Server-controlled LMS roles. Students have no privileged role row."""
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel

from audit_log import record_audit_event


def read_user_role(cursor, user_id):
    # FIX: USER-ROLES — missing storage fails closed through the database cursor.
    cursor.execute("select role from lms.user_roles where user_id=%s::uuid", (user_id,))
    row = cursor.fetchone()
    return row[0] if row and row[0] in ("admin", "owner") else "student"


class RoleChange(BaseModel):
    role: Literal["student", "admin"]


def register_user_roles(app, require_admin, course_cursor):
    router = APIRouter(prefix="/api/v1/admin/user-roles")

    @router.get("/access")
    def access(response: Response, actor=Depends(require_admin)):
        response.headers["Cache-Control"] = "no-store"
        return {"canManage": actor.get("role") == "owner"}

    def require_owner(actor):
        if actor.get("role") != "owner":
            raise HTTPException(403, "Only the owner can manage user roles.")

    @router.get("")
    def users(response: Response, q: str = Query("", max_length=100),
              role: Literal["all", "student", "admin", "owner"] = "all",
              page: int = Query(1, ge=1, le=100000), actor=Depends(require_admin)):
        require_owner(actor)
        response.headers["Cache-Control"] = "no-store"
        with course_cursor() as cursor:
            cursor.execute("""with matching as (
                select u.id, u.email, coalesce(nullif(trim(p.name), ''),
                    nullif(trim(u.raw_user_meta_data->>'full_name'), ''), split_part(u.email,'@',1)) as name,
                coalesce(r.role, 'student') as role,
                case coalesce(r.role, 'student') when 'owner' then 0 when 'admin' then 1 else 2 end as role_rank,
                    (u.email_confirmed_at is not null and not coalesce(u.banned_until > now(),false)) as active
                from auth.users u left join lms.user_roles r on r.user_id=u.id
                left join lms.account_profiles p on p.user_id=u.id
                where u.deleted_at is null and u.email is not null
            ), filtered as (
                select * from matching where (%s='all' or role=%s)
                and (%s='' or strpos(lower(concat_ws(' ',name,email)),lower(%s))>0)
            ) select totals.n,f.id,f.name,f.email,f.role,f.active from
                (select count(*) n from filtered) totals left join lateral
                (select * from filtered order by role_rank,lower(name) nulls last,id limit 30 offset %s) f on true
                order by f.role_rank,lower(f.name) nulls last,f.id""", (role, role, q.strip(), q.strip(), (page-1)*30))
            rows = cursor.fetchall()
        return {"total": rows[0][0], "page": page, "pageSize": 30,
                "users": [{"id": str(r[1]), "name": r[2], "email": r[3], "role": r[4], "active": r[5]}
                          for r in rows if r[1] is not None]}

    @router.patch("/{user_id}")
    def change_role(user_id: UUID, body: RoleChange, response: Response, actor=Depends(require_admin)):
        require_owner(actor)
        response.headers["Cache-Control"] = "no-store"
        target = str(user_id)
        if target == actor["id"]:
            raise HTTPException(403, "The owner account is protected.")
        with course_cursor() as cursor:
            # FIX: USER-ROLES — serialize role changes and recheck the actor in the transaction.
            cursor.execute("select pg_advisory_xact_lock(731041)")
            if read_user_role(cursor, actor["id"]) != "owner":
                raise HTTPException(403, "Only the owner can manage user roles.")
            cursor.execute("""select email_confirmed_at is not null,
                not coalesce(banned_until > now(),false) from auth.users
                where id=%s::uuid and deleted_at is null and email is not null for update""", (target,))
            account = cursor.fetchone()
            if not account:
                raise HTTPException(404, "User not found.")
            previous = read_user_role(cursor, target)
            if previous == "owner":
                raise HTTPException(403, "The owner account is protected.")
            if body.role == "admin" and not all(account):
                raise HTTPException(409, "Only active, verified users can be made administrators.")
            if previous == body.role:
                return {"role": previous}
            if body.role == "admin":
                cursor.execute("""insert into lms.user_roles(user_id,role,updated_by)
                    values (%s::uuid,'admin',%s::uuid) on conflict(user_id) do update
                    set role='admin',updated_by=excluded.updated_by,updated_at=now()""", (target, actor["id"]))
            else:
                cursor.execute("delete from lms.user_roles where user_id=%s::uuid and role='admin'", (target,))
            record_audit_event(cursor, actor, "Security", "Updated user role", target,
                               target_id=target, entity_type="user",
                               details={"previous": {"role": previous}, "updated": {"role": body.role}})
        return {"role": body.role}

    app.include_router(router)
