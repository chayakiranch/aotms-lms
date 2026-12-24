begin;
create table if not exists lms.learner_events (
 id bigint generated always as identity primary key,
 user_id uuid not null references auth.users(id) on delete cascade,
 course_id text, lesson_id text, category text not null, action text not null,
 detail text not null default '', happened_at timestamptz not null default clock_timestamp(),
 source_key text unique
);
create index if not exists learner_events_time on lms.learner_events(happened_at desc,id desc);
create index if not exists learner_events_user on lms.learner_events(user_id,happened_at desc,id desc);
alter table lms.learner_events enable row level security;
revoke all on lms.learner_events from public,anon,authenticated,service_role;

-- Recover only facts with a stored timestamp. Older repeated actions cannot be reconstructed.
insert into lms.learner_events(user_id,course_id,lesson_id,category,action,detail,happened_at,source_key)
select user_id,course_id,lesson_id,category,action,detail,at,key from (
 select id user_id,null::text course_id,null::text lesson_id,'Account' category,'Account created' action,'' detail,created_at at,'account:'||id key from auth.users where created_at is not null
 union all select id,null,null,'Account','Signed in','Latest recorded sign-in',last_sign_in_at,'signin:'||id from auth.users where last_sign_in_at is not null
 union all select user_id,course_id,null,'Courses','Enrolled','',enrolled_at,'enroll:'||user_id||':'||course_id from lms.enrollments
 union all select user_id,course_id,lesson_id,'Learning','Viewed lesson','Latest recorded view',viewed_at,'view:'||user_id||':'||course_id||':'||lesson_id from lms.lesson_progress where viewed_at is not null
 union all select user_id,course_id,lesson_id,'Assessments',kind||' '||state,coalesce(lesson_title,'')||case when percent is null then '' else ' · '||percent||'%' end,coalesce(finished_at,started_at),'attempt:'||id from lms.assessment_attempts
 union all select user_id,course_id,lesson_id,'Assessments','Code submitted',passed||'/'||total||' tests passed',created_at,'code:'||id from lms.coding_submissions
 union all select user_id,course_id,null,'Certificates','Certificate issued',code,issued_on::timestamptz,'cert:'||code from lms.issued_certificates
 union all select user_id,course_id,null,'Orders','Order created',course_title,created_at,'order:'||id from lms.test_orders
 union all select user_id,course_id,null,'Orders','Purchase paid',course_title,paid_at,'paid:'||id from lms.test_orders where paid_at is not null
 union all select user_id,course_id,null,'Orders','Refund requested',course_title,refund_requested_at,'request:'||id from lms.test_orders where refund_requested_at is not null
 union all select user_id,course_id,null,'Orders','Order refunded',course_title,closed_at,'refund:'||id from lms.test_orders where status='refunded' and closed_at is not null
 union all select user_id,course_id,lesson_id,'Community','Question asked','',created_at,'question:'||id from lms.course_questions
 union all select r.user_id,q.course_id,q.lesson_id,'Community','Reply posted','',r.created_at,'reply:'||r.id from lms.course_question_replies r join lms.course_questions q on q.id=r.question_id where not r.from_admin
 union all select user_id,course_id,null,'Community','Review saved',rating||'/5',updated_at,'review:'||user_id||':'||course_id from lms.course_reviews
 union all select user_id,course_id,lesson_id,'Learning','Note saved','',updated_at,'note:'||user_id||':'||course_id||':'||lesson_id from lms.lesson_notes
 union all select user_id,course_id,lesson_id,'Learning','Study review completed','',reviewed_on::timestamptz,'study:'||user_id||':'||course_id||':'||lesson_id||':'||stage||':'||reviewed_on from lms.study_review_history
) historical where at is not null on conflict(source_key) do nothing;

create or replace function lms.capture_learner_event() returns trigger
language plpgsql security definer set search_path=pg_catalog as $$
declare n jsonb := to_jsonb(new); o jsonb := case when tg_op='UPDATE' then to_jsonb(old) else '{}'::jsonb end;
 u uuid; c text; l text; cat text; act text; info text := ''; stamp timestamptz := clock_timestamp();
begin
 u := coalesce(n->>'user_id',n->>'id')::uuid;
 c := n->>'course_id'; l := n->>'lesson_id';
 case tg_table_name
 when 'users' then
   u := (n->>'id')::uuid;
   cat := 'Account';
   if tg_op='INSERT' then act := 'Account created'; stamp := coalesce((n->>'created_at')::timestamptz,stamp);
   elsif n->>'last_sign_in_at' is not null and n->>'last_sign_in_at' is distinct from o->>'last_sign_in_at' then
     act := 'Signed in'; stamp := (n->>'last_sign_in_at')::timestamptz;
   end if;
 when 'enrollments' then
   cat := 'Courses';
   if tg_op='INSERT' then act := 'Enrolled';
   elsif n->>'expires_at' is distinct from o->>'expires_at' then act := 'Course access changed'; end if;
 when 'lesson_progress' then
   cat := 'Learning';
   if n->>'viewed_at' is not null and n->>'viewed_at' is distinct from o->>'viewed_at' then act := 'Viewed lesson';
   elsif n->>'done' is distinct from o->>'done' and n->>'done'='true' then act := 'Lesson completed';
   elsif tg_op='UPDATE' and n->>'done' is distinct from o->>'done' then act := 'Lesson marked incomplete'; end if;
 when 'assessment_attempts' then
   cat := 'Assessments';
   if tg_op='INSERT' then act := (n->>'kind')||case when n->>'state'='In progress' then ' started' else ' '||(n->>'state') end;
   elsif n->>'state' is distinct from o->>'state' then act := (n->>'kind')||' '||(n->>'state'); end if;
   info := coalesce(n->>'lesson_title','')||case when n->>'percent' is null then '' else ' · '||(n->>'percent')||'%' end;
 when 'coding_submissions' then
   cat := 'Assessments'; act := 'Code submitted'; info := (n->>'passed')||'/'||(n->>'total')||' tests passed';
 when 'issued_certificates' then
   cat := 'Certificates';
   if tg_op='INSERT' then act := 'Certificate issued';
   elsif n->>'revoked_at' is distinct from o->>'revoked_at' then
     act := case when n->>'revoked_at' is null then 'Certificate restored' else 'Certificate revoked' end;
   end if;
   info := n->>'code';
 when 'test_orders' then
   cat := 'Orders';
   if tg_op='INSERT' then act := 'Order created';
   elsif n->>'status' is distinct from o->>'status' then act := 'Order '||(n->>'status');
   elsif n->>'refund_request_status' is distinct from o->>'refund_request_status' then act := 'Refund '||(n->>'refund_request_status'); end if;
   info := n->>'course_title';
 when 'course_questions' then
   cat := 'Community'; if tg_op='INSERT' then act := 'Question asked'; end if;
 when 'course_question_replies' then
   cat := 'Community'; if coalesce((n->>'from_admin')::boolean,false) then return null; end if;
   act := 'Reply posted';
   select course_id,lesson_id into c,l from lms.course_questions where id=(n->>'question_id')::bigint;
 when 'course_reviews' then cat := 'Community'; act := 'Review saved'; info := (n->>'rating')||'/5';
 when 'lesson_notes' then cat := 'Learning'; act := 'Note saved';
 when 'study_review_history' then cat := 'Learning'; act := 'Study review completed';
 else return null;
 end case;
 if act is not null and u is not null then
   insert into lms.learner_events(user_id,course_id,lesson_id,category,action,detail,happened_at)
   values(u,c,l,cat,act,coalesce(info,''),stamp);
 end if;
 if tg_table_name='lesson_progress' and act='Lesson completed' then
   if exists(select 1 from lms.courses where id=c and published is not null)
      and not exists (
       select 1 from lms.courses x cross join lateral jsonb_array_elements(x.published->'curriculum') m
       cross join lateral jsonb_array_elements(m->'lessons') lesson
       left join lms.lesson_progress p on p.user_id=u and p.course_id=c and p.lesson_id=lesson->>'id'
       where x.id=c and not coalesce(p.done,false)
      ) then
     insert into lms.learner_events(user_id,course_id,category,action,happened_at)
     values(u,c,'Courses','Course completed',stamp);
   end if;
 end if;
 return null;
end $$;
revoke all on function lms.capture_learner_event() from public,anon,authenticated,service_role;
do $$
declare t text;
begin
 foreach t in array array['enrollments','lesson_progress','assessment_attempts','coding_submissions',
 'issued_certificates','test_orders','course_questions','course_question_replies','course_reviews','lesson_notes','study_review_history']
 loop
   execute format('drop trigger if exists learner_activity on lms.%I',t);
   execute format('create trigger learner_activity after insert or update on lms.%I for each row execute function lms.capture_learner_event()',t);
 end loop;
end $$;
drop trigger if exists aotms_learner_activity on auth.users;
create trigger aotms_learner_activity after insert or update of last_sign_in_at on auth.users
for each row execute function lms.capture_learner_event();
commit;