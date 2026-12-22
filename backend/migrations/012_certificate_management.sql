begin;
alter table lms.issued_certificates add column if not exists revoked_at timestamptz;
commit;
