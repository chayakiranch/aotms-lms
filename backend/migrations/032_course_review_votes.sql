begin;
create table if not exists lms.course_review_votes (
  course_id text not null,
  reviewer_id uuid not null,
  voter_id uuid not null references auth.users on delete cascade,
  helpful boolean not null,
  primary key(course_id, reviewer_id, voter_id),
  foreign key(course_id, reviewer_id) references lms.course_reviews(course_id, user_id) on delete cascade,
  check(reviewer_id <> voter_id)
);
alter table lms.course_review_votes enable row level security;
revoke all on lms.course_review_votes from public, anon, authenticated, service_role;
commit;
