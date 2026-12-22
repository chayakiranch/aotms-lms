begin;
alter table lms.courses
    add column if not exists archived_at timestamptz,
    add column if not exists ever_published boolean not null default false;
update lms.courses set ever_published = true where published is not null and not ever_published;
commit;
