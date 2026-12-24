begin;

create table if not exists lms.lecturers (
    id uuid primary key,
    name text not null check (char_length(name) between 1 and 120),
    title text not null default '' check (char_length(title) <= 120),
    department text not null default '' check (char_length(department) <= 120),
    bio text not null default '' check (char_length(bio) <= 3000),
    photo_url text not null default '' check (char_length(photo_url) <= 2000),
    profile_url text not null default '' check (char_length(profile_url) <= 2000),
    active boolean not null default true,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index if not exists lecturers_directory_order
    on lms.lecturers (active desc, lower(name), id);

alter table lms.lecturers enable row level security;
revoke all on lms.lecturers from public, anon, authenticated, service_role;

create or replace function lms.log_lecturer_admin_event() returns trigger
language plpgsql set search_path = pg_catalog as $$
declare
    event_action text;
    event_target text;
begin
    if tg_op = 'INSERT' then
        event_action := 'Created lecturer';
        event_target := new.name;
    elsif new.active is distinct from old.active and not new.active then
        event_action := 'Deactivated lecturer';
        event_target := old.name;
    elsif new.active is distinct from old.active then
        event_action := 'Reactivated lecturer';
        event_target := new.name;
    elsif (new.name, new.title, new.department, new.bio, new.photo_url, new.profile_url)
        is distinct from (old.name, old.title, old.department, old.bio, old.photo_url, old.profile_url) then
        event_action := 'Updated lecturer';
        event_target := new.name;
    end if;
    if event_action is not null then
        insert into lms.admin_events (actor, category, action, target)
        values (coalesce(nullif(current_setting('aotms.admin_actor', true), ''), 'Database'),
                'Lecturer', event_action, event_target);
    end if;
    return null;
end;
$$;
revoke all on function lms.log_lecturer_admin_event() from public, anon, authenticated, service_role;
drop trigger if exists lms_lecturer_audit on lms.lecturers;
create trigger lms_lecturer_audit after insert or update on lms.lecturers
for each row execute function lms.log_lecturer_admin_event();

commit;
