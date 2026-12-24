begin;
create table if not exists lms.community_reports (
    id uuid primary key,
    course_id text not null references lms.courses(id) on delete restrict,
    kind text not null check (kind in ('review','question','answer')),
    target text not null,
    reporter_id uuid not null references auth.users(id) on delete restrict,
    reason text not null check (char_length(reason) between 1 and 500),
    state text not null default 'open' check (state in ('open','dismissed','hidden')),
    created_at timestamptz not null default now(),
    resolved_at timestamptz,
    resolved_by text,
    unique (course_id,kind,target,reporter_id)
);
create index if not exists community_reports_queue on lms.community_reports(state,created_at desc);
create table if not exists lms.community_hidden (
    course_id text not null references lms.courses(id) on delete restrict,
    kind text not null check (kind in ('review','question','answer')),
    target text not null,
    primary key(course_id,kind,target)
);
alter table lms.community_reports enable row level security;
alter table lms.community_hidden enable row level security;
revoke all on lms.community_reports,lms.community_hidden from public,anon,authenticated,service_role;
commit;
