begin;
alter table lms.course_announcements add column if not exists author_id uuid references auth.users(id) on delete set null;
create table if not exists lms.announcement_comments (
  id bigint generated always as identity primary key,
  announcement_id bigint not null references lms.course_announcements(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists announcement_comments_order on lms.announcement_comments(announcement_id,id);
create table if not exists lms.announcement_reports (
  announcement_id bigint not null references lms.course_announcements(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (announcement_id,user_id)
);
alter table lms.announcement_comments enable row level security;
alter table lms.announcement_reports enable row level security;
revoke all on lms.announcement_comments, lms.announcement_reports from public, anon, authenticated, service_role;
commit;
