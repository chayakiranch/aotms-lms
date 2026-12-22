begin;
alter table lms.admin_events
  add column if not exists actor_id uuid,
  add column if not exists actor_name text,
  add column if not exists actor_role text not null default 'admin',
  add column if not exists action_key text,
  add column if not exists target_id text,
  add column if not exists entity_type text,
  add column if not exists entity_name text,
  add column if not exists details jsonb,
  add column if not exists outcome text not null default 'success';
update lms.admin_events e set actor_id = u.id
from auth.users u where e.actor_id is null and (lower(e.actor) = lower(u.email) or e.actor = u.id::text);
update lms.admin_events set actor_role = 'system' where actor_id is null and (actor = 'Database' or actor = 'System' or actor like 'Authorized %');
update lms.admin_events set entity_type = case lower(category) when 'accounts' then 'user' when 'account' then 'user' when 'courses' then 'course' when 'categories' then 'category' when 'enrollments' then 'enrollment' when 'orders' then 'order' when 'refunds' then 'refund' when 'certificates' then 'certificate' when 'coupons' then 'coupon' else lower(category) end where entity_type is null;
update lms.admin_events set entity_name=target where entity_name is null;
create index if not exists admin_events_recent_idx on lms.admin_events(created_at desc,id desc);
create index if not exists admin_events_actor_idx on lms.admin_events(actor_id,created_at desc,id desc);
create index if not exists admin_events_category_idx on lms.admin_events(category,created_at desc,id desc);
create index if not exists admin_events_entity_idx on lms.admin_events(entity_type,target_id,created_at desc,id desc);
create index if not exists admin_events_action_idx on lms.admin_events(action,created_at desc,id desc);
commit;
