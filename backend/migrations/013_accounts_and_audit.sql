begin;
create table if not exists lms.account_profiles (
    user_id uuid primary key references auth.users(id) on delete cascade,
    name text check (char_length(name) between 1 and 100),
    mobile text check (char_length(mobile) <= 25),
    photo text check (char_length(photo) <= 1400000)
);
create table if not exists lms.admin_events (
    id bigint generated always as identity primary key,
    actor text not null,
    category text not null,
    action text not null,
    target text not null,
    created_at timestamptz not null default now()
);
alter table lms.account_profiles enable row level security;
alter table lms.admin_events enable row level security;
revoke all on lms.account_profiles, lms.admin_events from public, anon, authenticated, service_role;

create or replace function lms.log_admin_event() returns trigger
language plpgsql set search_path = pg_catalog as $$
declare
    event_action text;
    event_target text;
    event_category text;
begin
    if tg_table_name = 'courses' then
        event_category := 'Course';
        if tg_op = 'DELETE' then
            event_action := 'Deleted course draft';
            event_target := coalesce(old.draft->>'title', old.id);
        else
            event_target := coalesce(new.draft->>'title', new.id);
            if tg_op = 'INSERT' then
                event_action := 'Created course draft';
            elsif new.archived_at is distinct from old.archived_at and new.archived_at is not null then
                event_action := 'Archived course';
            elsif old.published is not null and new.published is null then
                event_action := 'Unpublished course';
            elsif new.published is not null and new.published_at is distinct from old.published_at then
                event_action := 'Published course';
            end if;
        end if;
    elsif new.revoked_at is distinct from old.revoked_at then
        event_category := 'Certificate';
        event_target := new.code;
        event_action := case when new.revoked_at is null then 'Restored certificate' else 'Revoked certificate' end;
    end if;
    if event_action is not null then
        insert into lms.admin_events (actor, category, action, target)
        values (coalesce(nullif(current_setting('aotms.admin_actor', true), ''), 'Database'),
                event_category, event_action, event_target);
    end if;
    return null;
end;
$$;
revoke all on function lms.log_admin_event() from public, anon, authenticated, service_role;
drop trigger if exists lms_course_audit on lms.courses;
create trigger lms_course_audit after insert or update or delete on lms.courses
for each row execute function lms.log_admin_event();
drop trigger if exists lms_certificate_audit on lms.issued_certificates;
create trigger lms_certificate_audit after update of revoked_at on lms.issued_certificates
for each row execute function lms.log_admin_event();
commit;
