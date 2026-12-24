begin;
create table if not exists lms.course_categories (
    id uuid primary key,
    name text not null check (length(name) between 1 and 100),
    slug text not null unique check (length(slug) between 1 and 80 and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    description text not null default '' check (length(description) <= 300),
    position bigint not null check (position > 0)
);
alter table lms.course_categories enable row level security;
revoke all on lms.course_categories from public, anon, authenticated, service_role;
commit;

