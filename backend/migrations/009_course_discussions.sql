begin;
alter table lms.course_questions add column if not exists lesson_id text;
create table if not exists lms.course_question_replies (
    id bigint generated always as identity primary key,
    question_id bigint not null references lms.course_questions on delete cascade,
    user_id uuid not null references auth.users on delete cascade,
    body text not null check (length(body) between 1 and 2000),
    from_admin boolean not null default false,
    created_at timestamptz not null default now()
);
create index if not exists course_question_replies_thread on lms.course_question_replies (question_id,id);
create table if not exists lms.course_question_votes (
    question_id bigint not null references lms.course_questions on delete cascade,
    user_id uuid not null references auth.users on delete cascade,
    primary key (question_id,user_id)
);
alter table lms.course_question_replies enable row level security;
alter table lms.course_question_votes enable row level security;
revoke all on lms.course_question_replies,lms.course_question_votes from public,anon,authenticated,service_role;
commit;
