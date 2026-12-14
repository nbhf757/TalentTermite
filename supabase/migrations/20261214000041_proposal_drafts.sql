-- Proposal drafts (Tyler 2026-12-14): a rep can save a proposal at any step (drawing done before the inspection,
-- no inspection points, no work items yet) and finish it later from Open. A draft is only a copy of the app's
-- state: no number, no PDF, nothing to FieldRoutes, nothing to the customer. Saving or signing the real
-- proposal deletes the draft.
create table if not exists public.proposal_drafts (
  id uuid primary key,
  rep_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  customer text not null default '',
  address text not null default '',
  step text not null default 'Customer',
  app_draft jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists proposal_drafts_rep_idx on public.proposal_drafts(rep_id, updated_at desc);
alter table public.proposal_drafts enable row level security;
-- Reps see and change their own; managers, office and admins see everyone's (same as Open proposals).
create policy proposal_drafts_read on public.proposal_drafts for select
  using (rep_id = auth.uid() or public.my_role() in ('admin', 'manager', 'office'));
create policy proposal_drafts_insert on public.proposal_drafts for insert
  with check (rep_id = auth.uid() and public.my_role() in ('rep', 'manager', 'office', 'admin'));
create policy proposal_drafts_update on public.proposal_drafts for update
  using (rep_id = auth.uid() or public.my_role() in ('admin', 'manager', 'office'))
  with check (public.my_role() in ('rep', 'manager', 'office', 'admin'));
create policy proposal_drafts_delete on public.proposal_drafts for delete
  using (rep_id = auth.uid() or public.my_role() in ('admin', 'manager', 'office'));
grant select, insert, update, delete on public.proposal_drafts to authenticated;
