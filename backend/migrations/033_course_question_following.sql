begin;
alter table lms.course_questions
  add column if not exists title text check (length(title) between 1 and 160),
  add column if not exists video_seconds integer check (video_seconds between 0 and 86400),
  add column if not exists answered_at timestamptz;
create table if not exists lms.course_question_follows (
  question_id bigint not null references lms.course_questions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (question_id, user_id)
);
insert into lms.course_question_follows(question_id,user_id)
select id,user_id from lms.course_questions on conflict do nothing;
alter table lms.course_question_follows enable row level security;
revoke all on lms.course_question_follows from public, anon, authenticated, service_role;
commit;
