begin;
alter table lms.test_orders add column if not exists coupon_id uuid;
alter table lms.test_orders add column if not exists coupon_code text;
alter table lms.test_orders add column if not exists discount_minor bigint not null default 0;
create index if not exists test_orders_coupon_usage_idx on lms.test_orders(coupon_id,user_id,status);
commit;
