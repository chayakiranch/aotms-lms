begin;
alter table lms.coding_submissions add column if not exists lesson_title text;
alter table lms.coding_submissions add column if not exists source_code text;
alter table lms.coding_submissions add column if not exists language text;
alter table lms.coding_submissions add column if not exists test_results jsonb;
create index if not exists grading_assessment_course_time on lms.assessment_attempts(course_id, finished_at desc);
create index if not exists grading_code_course_time on lms.coding_submissions(course_id, created_at desc);
commit;
