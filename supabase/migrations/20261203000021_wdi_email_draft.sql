-- WDI reports go to an Outlook draft in office@ for a CSR to review and send, not straight to the agent (Nathan 2026-12-03).
alter table public.wdi_inspections add column if not exists email_draft jsonb;
comment on column public.wdi_inspections.email_draft is 'Outlook draft made in the office@ mailbox for a CSR to review and send (Nathan 2026-12-03): {to, id, at}';
