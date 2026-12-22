begin;
alter table lms.course_questions add column if not exists category text not null default 'content'
  check (category in ('content','support'));
commit;