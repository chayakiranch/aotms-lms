-- FIX: USER-ROLES — only privileged accounts need a row; everyone else is a student.
begin;
create table if not exists lms.user_roles (
    user_id uuid primary key references auth.users(id) on delete cascade,
    role text not null check (role in ('admin', 'owner')),
    updated_by uuid references auth.users(id) on delete set null,
    updated_at timestamptz not null default now()
);
alter table lms.user_roles enable row level security;
revoke all on lms.user_roles from public, anon, authenticated, service_role;
-- FIX: USER-ROLES — each administrator reads shared support alerts independently.
create table if not exists lms.support_admin_notification_reads (
    notification_id bigint not null references lms.support_notifications(id) on delete cascade,
    user_id uuid not null references auth.users(id) on delete cascade,
    read_at timestamptz not null default now(),
    primary key (notification_id, user_id)
);
alter table lms.support_admin_notification_reads enable row level security;
revoke all on lms.support_admin_notification_reads from public, anon, authenticated, service_role;
create or replace function lms.protect_last_owner() returns trigger
language plpgsql set search_path = pg_catalog as $$
begin
    if old.role = 'owner' and (tg_op = 'DELETE' or new.role <> 'owner') then
        perform pg_advisory_xact_lock(731041);
        if not exists (select 1 from lms.user_roles where role='owner' and user_id <> old.user_id) then
            raise exception 'The last owner cannot be removed';
        end if;
    end if;
    if tg_op = 'DELETE' then return old; end if;
    return new;
end;
$$;
revoke all on function lms.protect_last_owner() from public, anon, authenticated, service_role;
drop trigger if exists protect_last_owner on lms.user_roles;
create trigger protect_last_owner before update or delete on lms.user_roles
for each row execute function lms.protect_last_owner();
commit;
