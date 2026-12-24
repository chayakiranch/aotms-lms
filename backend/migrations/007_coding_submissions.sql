begin;
create table if not exists lms.coding_submissions (
    id bigint generated always as identity primary key,
    user_id uuid not null,
    course_id text not null,
    lesson_id text not null,
    published_at timestamptz not null,
    passed integer not null,
    total integer not null check (total > 0 and passed between 0 and total),
    created_at timestamptz not null default now(),
    foreign key (user_id, course_id) references lms.enrollments on delete cascade
);
create index if not exists coding_submissions_student_recent
    on lms.coding_submissions (user_id, course_id, lesson_id, created_at desc);
alter table lms.coding_submissions enable row level security;
revoke all on lms.coding_submissions from public, anon, authenticated, service_role;
commit;
