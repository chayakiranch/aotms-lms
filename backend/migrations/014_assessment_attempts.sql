begin;

create table lms.assessment_attempts (
    id uuid primary key,
    user_id uuid not null,
    course_id text not null,
    lesson_id text not null,
    course_title text not null,
    lesson_title text not null,
    kind text not null check (kind in ('exam', 'quiz')),
    started_at timestamptz not null default clock_timestamp(),
    deadline timestamptz,
    finished_at timestamptz,
    questions jsonb not null,
    answers jsonb not null default '[]',
    pass_mark integer not null,
    attempt_limit integer not null default 0,
    remaining integer,
    state text not null default 'In progress'
        check (state in ('In progress', 'Passed', 'Failed', 'Timed out', 'Canceled')),
    correct integer,
    percent integer,
    foreign key (user_id, course_id) references lms.enrollments on delete cascade
);

create unique index assessment_one_active
    on lms.assessment_attempts (user_id, course_id, lesson_id) where state = 'In progress';
create index assessment_history on lms.assessment_attempts (user_id, started_at desc, id desc);

alter table lms.assessment_attempts enable row level security;
revoke all on lms.assessment_attempts from public, anon, authenticated, service_role;

commit;
