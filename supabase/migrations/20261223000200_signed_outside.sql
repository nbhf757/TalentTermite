-- Proposals signed outside the app (Nathan 2026-12-23): on paper or in the agent's own tool (Authentisign).
-- The office or rep adds the signed PDF, so there is no signature picture. APPLY BEFORE submit-proposal is redeployed.
alter table public.proposals drop constraint proposals_signed_via_check;
alter table public.proposals add constraint proposals_signed_via_check check (signed_via in ('in_person', 'email_link', 'outside'));
alter table public.proposals add column if not exists signed_recorded_by uuid references public.profiles(id);
alter table public.signatures alter column signature_image_path drop not null;
