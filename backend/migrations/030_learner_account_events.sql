begin;
create index if not exists learner_events_course_idx on lms.learner_events(course_id,happened_at desc,id desc);
create index if not exists learner_events_category_idx on lms.learner_events(category,happened_at desc,id desc);
create or replace function lms.capture_learner_verification() returns trigger
language plpgsql security definer set search_path=pg_catalog as $$
begin
 if new.email_confirmed_at is not null and (tg_op='INSERT' or old.email_confirmed_at is null) then
  insert into lms.learner_events(user_id,category,action,happened_at,source_key)
   values(new.id,'Account','Email verified',new.email_confirmed_at,'email-verified:'||new.id) on conflict(source_key) do nothing;
 end if;
 return null;
end $$;
revoke all on function lms.capture_learner_verification() from public,anon,authenticated,service_role;
drop trigger if exists aotms_learner_verification on auth.users;
create trigger aotms_learner_verification after insert or update of email_confirmed_at on auth.users for each row execute function lms.capture_learner_verification();
insert into lms.learner_events(user_id,category,action,happened_at,source_key)
select id,'Account','Email verified',email_confirmed_at,'email-verified:'||id from auth.users where email_confirmed_at is not null on conflict(source_key) do nothing;
commit;
