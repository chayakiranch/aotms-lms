begin;
insert into lms.learner_events(user_id,course_id,lesson_id,category,action,detail,happened_at,source_key)
select user_id,course_id,lesson_id,'Learning','Lesson completed','Recorded completion',completed_at,
       'complete:'||user_id||':'||course_id||':'||lesson_id
from lms.lesson_progress where done and completed_at is not null
on conflict(source_key) do nothing;
insert into lms.learner_events(user_id,course_id,category,action,detail,happened_at,source_key)
select user_id,course_id,'Certificates','Certificate revoked',code,revoked_at,'revoked:'||code
from lms.issued_certificates where revoked_at is not null on conflict(source_key) do nothing;
insert into lms.learner_events(user_id,course_id,lesson_id,category,action,detail,happened_at,source_key)
select user_id,course_id,lesson_id,'Assessments',kind||' started',lesson_title,started_at,'started:'||id
from lms.assessment_attempts where state<>'In progress' on conflict(source_key) do nothing;

create or replace function lms.capture_study_and_vote_event() returns trigger
language plpgsql security definer set search_path=pg_catalog as $$
declare c text; l text; a text;
begin
 if tg_table_name='course_question_votes' then
   select course_id,lesson_id into c,l from lms.course_questions where id=new.question_id;
   a := 'Question upvoted';
 elsif tg_table_name='study_preferences' then
   if tg_op='UPDATE' and new.days is not distinct from old.days and new.minutes=old.minutes then return null; end if;
   c := new.course_id; a := 'Study preferences saved';
 elsif tg_table_name='study_weeks' then
   if tg_op='UPDATE' and new.sessions is not distinct from old.sessions then return null; end if;
   c := new.course_id; a := 'Study schedule updated';
 end if;
 insert into lms.learner_events(user_id,course_id,lesson_id,category,action)
 values(new.user_id,c,l,case when tg_table_name='course_question_votes' then 'Community' else 'Learning' end,a);
 return null;
end $$;
revoke all on function lms.capture_study_and_vote_event() from public,anon,authenticated,service_role;
do $$
declare t text;
begin
 foreach t in array array['course_question_votes','study_preferences','study_weeks'] loop
   execute format('drop trigger if exists learner_study_activity on lms.%I',t);
   execute format('create trigger learner_study_activity after insert or update on lms.%I for each row execute function lms.capture_study_and_vote_event()',t);
 end loop;
end $$;
commit;