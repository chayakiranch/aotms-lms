begin;
alter table lms.course_questions add column if not exists support_topic text
  check (support_topic in ('certificates','media','downloads','other'));
commit;