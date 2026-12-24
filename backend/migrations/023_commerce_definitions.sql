begin;
create table if not exists lms.commerce_definitions (
    id uuid primary key,
    kind text not null check (kind in ('plan','bundle','coupon')),
    code text not null,
    data jsonb not null,
    updated_at timestamptz not null default now(),
    unique(kind,code)
);
alter table lms.commerce_definitions enable row level security;
revoke all on lms.commerce_definitions from public,anon,authenticated,service_role;
commit;
