begin;
create table if not exists lms.study_preferences (
    user_id uuid not null,
    course_id text not null,
    days jsonb not null,
    minutes integer not null check (minutes between 10 and 180),
    primary key (user_id, course_id),
    foreign key (user_id, course_id) references lms.enrollments on delete cascade
);
create table if not exists lms.study_weeks (
    user_id uuid not null,
    course_id text not null,
    week date not null,
    sessions jsonb not null,
    primary key (user_id, course_id, week),
    foreign key (user_id, course_id) references lms.study_preferences on delete cascade
);
alter table lms.study_preferences enable row level security;
alter table lms.study_weeks enable row level security;
revoke all on lms.study_preferences, lms.study_weeks from public, anon, authenticated, service_role;
commit;
