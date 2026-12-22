begin;
create table if not exists lms.test_orders (
    id uuid primary key,
    user_id uuid not null references auth.users(id),
    course_id text not null references lms.courses(id),
    course_title text not null,
    amount_minor integer not null check (amount_minor > 0),
    access_days integer,
    status text not null default 'pending' check (status in ('pending','paid','failed','expired','refunded')),
    created_at timestamptz not null default clock_timestamp(),
    paid_at timestamptz,
    closed_at timestamptz,
    refund_reason text,
    refunded_by text
);
create unique index if not exists test_orders_pending on lms.test_orders(user_id,course_id) where status='pending';
create index if not exists test_orders_owner on lms.test_orders(user_id,created_at desc);
alter table lms.test_orders enable row level security;
revoke all on lms.test_orders from public, anon, authenticated, service_role;
alter table lms.enrollments add column if not exists test_order_id uuid references lms.test_orders(id);
commit;
