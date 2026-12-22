begin;
create or replace function lms.log_admin_event() returns trigger
language plpgsql set search_path = pg_catalog as $$
declare
    event_action text;
    event_target text;
    event_category text;
begin
    if tg_table_name = 'courses' then
        event_category := 'Course';
        if tg_op = 'DELETE' then
            event_action := case when old.archived_at is null then 'Deleted course draft' else 'Deleted archived course' end;
            event_target := coalesce(old.draft->>'title', old.id);
        else
            event_target := coalesce(new.draft->>'title', new.id);
            if tg_op = 'INSERT' then
                event_action := 'Created course draft';
            elsif new.archived_at is distinct from old.archived_at and new.archived_at is not null then
                event_action := 'Archived course';
            elsif old.published is not null and new.published is null then
                event_action := 'Unpublished course';
            elsif new.published is not null and new.published_at is distinct from old.published_at then
                event_action := 'Published course';
            end if;
        end if;
    elsif new.revoked_at is distinct from old.revoked_at then
        event_category := 'Certificate';
        event_target := new.code;
        event_action := case when new.revoked_at is null then 'Restored certificate' else 'Revoked certificate' end;
    end if;
    if event_action is not null then
        insert into lms.admin_events (actor, category, action, target)
        values (coalesce(nullif(current_setting('aotms.admin_actor', true), ''), 'Database'),
                event_category, event_action, event_target);
    end if;
    return null;
end;
$$;
commit;
