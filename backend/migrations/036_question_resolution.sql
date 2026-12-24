begin;
alter table lms.course_questions add column if not exists resolved_at timestamptz;
commit;