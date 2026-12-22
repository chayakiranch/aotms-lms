begin;
alter table lms.issued_certificates add column if not exists revocation_reason text;
create index if not exists issued_certificates_directory_idx on lms.issued_certificates(issued_on desc,code);
create index if not exists issued_certificates_course_idx on lms.issued_certificates(course_id,issued_on desc,code);
create or replace function lms.log_certificate_status_event() returns trigger
language plpgsql set search_path = pg_catalog as $$
begin
  if new.revoked_at is distinct from old.revoked_at then
    insert into lms.admin_events(actor,category,action,target,target_id,entity_type,entity_name,details)
    values (coalesce(nullif(current_setting('aotms.admin_actor',true),''),'Database'),'Certificates',
      case when new.revoked_at is null then 'Restored certificate' else 'Revoked certificate' end,
      new.code,new.code,'certificate',new.course_title,
      jsonb_build_object('previous',jsonb_build_object('revoked',old.revoked_at is not null),
        'updated',jsonb_build_object('revoked',new.revoked_at is not null),
        'summary',case when new.revoked_at is not null then new.revocation_reason else null end));
  end if;
  return null;
end;
$$;
revoke all on function lms.log_certificate_status_event() from public,anon,authenticated,service_role;
drop trigger if exists lms_certificate_audit on lms.issued_certificates;
create trigger lms_certificate_audit after update of revoked_at on lms.issued_certificates for each row execute function lms.log_certificate_status_event();
commit;
