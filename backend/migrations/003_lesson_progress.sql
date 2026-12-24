begin;

create table if not exists lms.lesson_progress (
    user_id uuid not null,
    course_id text not null,
    lesson_id text not null,
    done boolean not null default false,
    passed boolean not null default false,
    viewed_at timestamptz,
    primary key (user_id, course_id, lesson_id),
    foreign key (user_id, course_id) references lms.enrollments on delete cascade
);

alter table lms.lesson_progress enable row level security;
revoke all on lms.lesson_progress from public, anon, authenticated, service_role;

commit;
