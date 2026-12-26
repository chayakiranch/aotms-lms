begin;
create table if not exists lms.support_tickets (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  subject text not null check (char_length(subject) between 1 and 160),
  category text not null check (category in ('account','payments','courses','certificates','technical','other')),
  priority text not null default 'normal' check (priority in ('low','normal','high')),
  status text not null default 'open' check (status in ('open','in_progress','waiting','resolved','closed')),
  assigned_to uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists support_tickets_user_idx on lms.support_tickets(user_id, updated_at desc);
create index if not exists support_tickets_queue_idx on lms.support_tickets(status, updated_at desc);
create table if not exists lms.support_messages (
  id bigint generated always as identity primary key,
  ticket_id bigint not null references lms.support_tickets(id) on delete cascade,
  author_id uuid not null references auth.users(id) on delete cascade,
  from_admin boolean not null,
  body text not null check (char_length(body) between 1 and 5000),
  created_at timestamptz not null default now()
);
create index if not exists support_messages_ticket_idx on lms.support_messages(ticket_id, id);
create table if not exists lms.support_attachments (
  id bigint generated always as identity primary key,
  message_id bigint not null references lms.support_messages(id) on delete cascade,
  filename text not null,
  content_type text not null,
  content bytea not null
);
create table if not exists lms.support_notifications (
  id bigint generated always as identity primary key,
  ticket_id bigint not null references lms.support_tickets(id) on delete cascade,
  recipient_id uuid references auth.users(id) on delete cascade,
  for_admin boolean not null,
  label text not null,
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index if not exists support_notifications_recipient_idx on lms.support_notifications(recipient_id, for_admin, read_at);
alter table lms.support_tickets enable row level security;
alter table lms.support_messages enable row level security;
alter table lms.support_attachments enable row level security;
alter table lms.support_notifications enable row level security;
revoke all on lms.support_tickets, lms.support_messages, lms.support_attachments, lms.support_notifications from public, anon, authenticated, service_role;
commit;
