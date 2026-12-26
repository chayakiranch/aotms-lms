"""One-time owner setup after applying migration 041. Never runs on app startup.

Apply the migration to the intended database first. Set ADMIN_USER_ID to the
existing verified administrator's UUID, then run with --confirm-owner-bootstrap.
Verify owner access before removing ADMIN_USER_ID from the environment.
"""
import argparse
import os
from pathlib import Path
from uuid import UUID

from dotenv import load_dotenv

from audit_log import record_audit_event
from courses import course_cursor


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--confirm-owner-bootstrap", action="store_true", required=True)
    parser.parse_args()
    load_dotenv(Path(__file__).resolve().parent / ".env")
    try:
        owner_id = str(UUID(os.environ.get("ADMIN_USER_ID", "").strip()))
    except ValueError:
        raise SystemExit("Set ADMIN_USER_ID to the existing verified administrator's ID first.") from None
    with course_cursor() as cursor:
        cursor.execute("select pg_advisory_xact_lock(731041)")
        cursor.execute("select 1 from lms.user_roles where role='owner' limit 1")
        if cursor.fetchone():
            raise SystemExit("An owner already exists. No changes made.")
        cursor.execute("""select 1 from auth.users where id=%s::uuid and deleted_at is null
            and email_confirmed_at is not null and not coalesce(banned_until > now(),false) for update""", (owner_id,))
        if not cursor.fetchone():
            raise SystemExit("The configured account must be active and email-verified. No changes made.")
        cursor.execute("""insert into lms.user_roles(user_id,role,updated_by) values (%s::uuid,'owner',%s::uuid)
            on conflict(user_id) do update set role='owner',updated_by=excluded.updated_by,updated_at=now()""", (owner_id, owner_id))
        record_audit_event(cursor, None, "Security", "Initialized platform owner", owner_id,
                           target_id=owner_id, entity_type="user", details={"updated": {"role": "owner"}})
    print("Owner initialized. Verify owner sign-in before removing ADMIN_USER_ID.")


if __name__ == "__main__":
    main()
