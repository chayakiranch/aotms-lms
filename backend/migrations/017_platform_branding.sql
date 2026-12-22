begin;
alter table lms.platform_settings
    add column if not exists logo_png bytea,
    add column if not exists favicon_png bytea,
    add column if not exists accent_color text check (accent_color ~ '^#[0-9a-f]{6}$');
commit;
