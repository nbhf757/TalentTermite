-- Void a proposal (Nathan 2026-12-14: "add a Void or delete button ... some are testing, others may change").
-- Void keeps the record for history but takes it off Open proposals, month stats (already exclude 'void') and search,
-- and kills the customer's signing link (the link only works for 'sent'/'viewed', and the token is cleared too).
alter table public.proposals add column if not exists voided_at timestamptz;
alter table public.proposals add column if not exists void_reason text;
