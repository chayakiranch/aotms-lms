begin;
alter table lms.community_reports add column if not exists reason_category text not null default 'other';
alter table lms.community_reports add column if not exists resolution_note text;
alter table lms.community_reports add column if not exists content_snapshot text;
alter table lms.community_reports drop constraint if exists community_reports_state_check;
alter table lms.community_reports add constraint community_reports_state_check check (state in ('open','dismissed','hidden','restored'));
create index if not exists community_reports_target_idx on lms.community_reports(course_id,kind,target,state);
create index if not exists community_reports_course_time_idx on lms.community_reports(course_id,created_at desc,id);
commit;
