begin;

create schema if not exists lms;
revoke all on schema lms from public, anon, authenticated, service_role;

create table if not exists lms.courses (
    id text primary key check (id ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(id) <= 80),
    draft jsonb not null check (jsonb_typeof(draft) = 'object'),
    published jsonb check (jsonb_typeof(published) = 'object'),
    revision integer not null default 1 check (revision > 0),
    updated_at timestamptz not null default now(),
    published_at timestamptz,
    check ((published is null) = (published_at is null))
);

create index if not exists courses_catalogue_order
    on lms.courses (published_at desc, id) where published is not null;

create table if not exists lms.enrollments (
    user_id uuid not null references auth.users(id) on delete cascade,
    course_id text not null references lms.courses(id) on delete restrict,
    enrolled_at timestamptz not null default now(),
    expires_at timestamptz,
    primary key (user_id, course_id),
    check (expires_at is null or expires_at > enrolled_at)
);

create index if not exists enrollments_by_course on lms.enrollments (course_id);

alter table lms.courses enable row level security;
alter table lms.enrollments enable row level security;
revoke all on all tables in schema lms from public, anon, authenticated, service_role;

commit;
