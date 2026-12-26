begin;
-- Maps stable lesson asset IDs to immutable R2 object keys.
create table if not exists lms.media_keys (
    asset_id uuid primary key,
    object_key text not null unique check (length(object_key) <= 512),
    created_at timestamptz not null default now()
);
alter table lms.media_keys enable row level security;
revoke all on lms.media_keys from public, anon, authenticated, service_role;
commit;
