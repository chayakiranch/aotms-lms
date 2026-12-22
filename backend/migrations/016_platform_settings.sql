begin;
create table if not exists lms.platform_settings (
    singleton boolean primary key default true check (singleton),
    site_name text not null,
    support_email text not null,
    help_url text
);
alter table lms.platform_settings enable row level security;
revoke all on lms.platform_settings from public, anon, authenticated, service_role;
commit;
