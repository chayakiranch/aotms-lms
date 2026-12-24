begin;

create schema if not exists password_recovery;
revoke all on schema password_recovery from public, anon, authenticated;

create table if not exists password_recovery.tokens (
    user_id uuid primary key references auth.users(id) on delete cascade,
    token_hash bytea not null unique check (octet_length(token_hash) = 32),
    email_hash bytea not null check (octet_length(email_hash) = 32),
    expires_at timestamptz not null,
    used_at timestamptz
);

create table if not exists password_recovery.rate_limits (
    bucket text not null,
    subject_hash bytea not null,
    expires_at timestamptz not null,
    hits integer not null check (hits > 0),
    primary key (bucket, subject_hash)
);

create index if not exists recovery_rate_expiry
    on password_recovery.rate_limits (expires_at);
create index if not exists recovery_token_expiry
    on password_recovery.tokens (expires_at);

alter table password_recovery.tokens enable row level security;
alter table password_recovery.rate_limits enable row level security;
revoke all on all tables in schema password_recovery from public, anon, authenticated;

commit;
