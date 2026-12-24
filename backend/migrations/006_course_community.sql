begin;
create table if not exists lms.course_questions (
    id bigint generated always as identity primary key,
    course_id text not null references lms.courses on delete cascade,
    user_id uuid not null references auth.users on delete cascade,
    question text not null check (length(question) between 1 and 1000),
    answer text check (length(answer) between 1 and 2000),
    created_at timestamptz not null default now()
);
create index if not exists course_questions_recent on lms.course_questions (course_id, id desc);
create table if not exists lms.course_announcements (
    id bigint generated always as identity primary key,
    course_id text not null references lms.courses on delete cascade,
    title text not null check (length(title) between 1 and 160),
    body text not null check (length(body) between 1 and 4000),
    created_at timestamptz not null default now()
);
create index if not exists course_announcements_recent on lms.course_announcements (course_id, id desc);
create table if not exists lms.course_reviews (
    course_id text not null references lms.courses on delete cascade,
    user_id uuid not null references auth.users on delete cascade,
    rating smallint not null check (rating between 1 and 5),
    body text not null check (length(body) between 1 and 1500),
    updated_at timestamptz not null default now(),
    primary key (course_id, user_id)
);
create index if not exists course_reviews_recent on lms.course_reviews (course_id, updated_at desc);
alter table lms.course_questions enable row level security;
alter table lms.course_announcements enable row level security;
alter table lms.course_reviews enable row level security;
revoke all on lms.course_questions, lms.course_announcements, lms.course_reviews
from public, anon, authenticated, service_role;
commit;
