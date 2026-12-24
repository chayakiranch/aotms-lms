begin;
create table if not exists lms.lesson_notes (
    user_id uuid not null,
    course_id text not null,
    lesson_id text not null,
    body text not null check (length(body) <= 16000),
    updated_at timestamptz not null default now(),
    primary key (user_id, course_id, lesson_id),
    foreign key (user_id, course_id) references lms.enrollments on delete cascade
);
alter table lms.lesson_notes enable row level security;
revoke all on lms.lesson_notes from public, anon, authenticated, service_role;
commit;
