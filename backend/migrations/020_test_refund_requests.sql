begin;

alter table lms.test_orders
    add column if not exists refund_request_status text check (refund_request_status in ('pending', 'approved', 'rejected')),
    add column if not exists refund_request_reason text,
    add column if not exists refund_requested_at timestamptz,
    add column if not exists refund_review_note text,
    add column if not exists refund_reviewed_at timestamptz,
    add column if not exists refund_reviewed_by text;

commit;
