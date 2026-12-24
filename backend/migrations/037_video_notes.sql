begin;
create table if not exists lms.video_notes (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  course_id text not null,
  lesson_id text not null,
  body text not null check (length(body) between 1 and 1000),
  seconds integer not null default 0 check (seconds between 0 and 86400),
  updated_at timestamptz not null default now(),
  legacy boolean not null default false,
  legacy_part integer not null default 1
);
create unique index if not exists video_notes_legacy_key on lms.video_notes(user_id,course_id,lesson_id,legacy_part) where legacy;
create index if not exists video_notes_course_user on lms.video_notes(user_id,course_id,updated_at desc);
insert into lms.video_notes(user_id,course_id,lesson_id,body,seconds,updated_at,legacy,legacy_part)
select n.user_id,n.course_id,n.lesson_id,substring(trim(n.body) from ((part-1)*1000+1) for 1000),0,n.updated_at,true,part
from lms.lesson_notes n cross join lateral generate_series(1,ceil(length(trim(n.body))/1000.0)::integer) as part
where length(trim(n.body)) > 0 on conflict do nothing;
alter table lms.video_notes enable row level security;
revoke all on lms.video_notes from public, anon, authenticated, service_role;
commit;