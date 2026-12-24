begin;
create table if not exists lms.issued_certificates (
    code text primary key check (code ~ '^AOTMS-[0-9]{4}-[A-F0-9]{24}$'),
    user_id uuid not null references auth.users(id) on delete cascade,
    course_id text not null references lms.courses(id) on delete restrict,
    course_title text not null,
    course_type text not null,
    recipient text not null,
    issued_on date not null,
    template jsonb not null,
    template_version text not null,
    unique (user_id, course_id)
);
alter table lms.issued_certificates enable row level security;
revoke all on lms.issued_certificates from public, anon, authenticated, service_role;
commit;
