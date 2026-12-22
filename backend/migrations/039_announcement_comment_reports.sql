begin;
create table if not exists lms.announcement_comment_reports (
  comment_id bigint not null references lms.announcement_comments(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (comment_id,user_id)
);
alter table lms.announcement_comment_reports enable row level security;
revoke all on lms.announcement_comment_reports from public, anon, authenticated, service_role;
commit;
