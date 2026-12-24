-- [NEW] Record completion transitions for every existing lesson-progress writer.
begin;
alter table lms.lesson_progress add column if not exists completed_at timestamptz;
update lms.lesson_progress set completed_at = now() where done and completed_at is null;

create or replace function lms.stamp_lesson_completion() returns trigger
language plpgsql set search_path = pg_catalog as $$
begin
    if not new.done then
        new.completed_at := null;
    elsif tg_op = 'INSERT' then
        new.completed_at := now();
    elsif not old.done then
        new.completed_at := now();
    else
        new.completed_at := old.completed_at;
    end if;
    return new;
end;
$$;
revoke all on function lms.stamp_lesson_completion() from public, anon, authenticated, service_role;
drop trigger if exists stamp_lesson_completion on lms.lesson_progress;
create trigger stamp_lesson_completion before insert or update of done on lms.lesson_progress
for each row execute function lms.stamp_lesson_completion();

-- [NEW] Migration 004 already provides the unique week key and the minutes check.
alter table lms.study_preferences add constraint study_preferences_valid_days check (
    jsonb_typeof(days) = 'array'
    and jsonb_array_length(days) between 1 and 7
    and days <@ '[0,1,2,3,4,5,6]'::jsonb
);

create table lms.study_review_history (
    user_id uuid not null,
    course_id text not null,
    lesson_id text not null,
    stage smallint not null check (stage between 1 and 3),
    reviewed_on date not null,
    primary key (user_id, course_id, lesson_id, stage),
    foreign key (user_id, course_id) references lms.study_preferences on delete cascade
);
-- [NEW] Carry forward completed reviews from the original planner.
insert into lms.study_review_history (user_id, course_id, lesson_id, stage, reviewed_on)
select w.user_id, w.course_id, session->>'lessonId', 1, min((session->>'day')::date)
from lms.study_weeks w
cross join lateral jsonb_array_elements(w.sessions) session
where session->>'kind' = 'review' and session->'reviewDone' = 'true'::jsonb
group by w.user_id, w.course_id, session->>'lessonId'
on conflict do nothing;
alter table lms.study_review_history enable row level security;
revoke all on lms.study_review_history from public, anon, authenticated, service_role;
commit;
