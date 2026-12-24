-- Follow-up drafts for open proposals (Nathan 2026-12-24). Each morning the proposal-followups function drafts a short
-- email for the proposals that are due; the rep reads it, edits it and taps Send or Skip. Nothing sends by itself.
-- It stops when the customer signs, says no or replies.

create table if not exists public.proposal_followups (
  id uuid primary key default gen_random_uuid(),
  proposal_id uuid not null references public.proposals(id) on delete cascade,
  -- ready: waiting on the rep. sending: claimed by a Send tap. unsure: the email may have gone out, never retried.
  status text not null default 'ready' check (status in ('ready', 'sending', 'sent', 'skipped', 'stopped', 'expired', 'unsure')),
  kind text not null check (kind in ('date', 'opened', 'age')),
  reason text not null,
  subject text not null,
  body text not null,
  ai_subject text not null,
  ai_body text not null,
  note text,                      -- something the rep should check before sending
  drafted_at timestamptz not null default now(),
  acted_at timestamptz,
  acted_by uuid references public.profiles(id),
  sent_to text,
  stop_why text,
  model text,
  usage jsonb
);
create index if not exists proposal_followups_proposal on public.proposal_followups (proposal_id, drafted_at desc);
-- One draft waiting per proposal, ever.
create unique index if not exists proposal_followups_one_open on public.proposal_followups (proposal_id) where status in ('ready', 'sending');
alter table public.proposal_followups enable row level security;
-- Same people who can see the proposal (reps their own; office, managers, admins all). Only the function writes.
create policy proposal_followups_read on public.proposal_followups for select to authenticated
  using (exists (select 1 from public.proposals p where p.id = proposal_id));

alter table public.proposals
  add column if not exists followups_off boolean not null default false,
  add column if not exists customer_replied_at timestamptz,
  add column if not exists followups_since timestamptz;  -- "Start again": replies before this no longer pause it

-- A waiting draft is dropped the moment it no longer fits: signed, lost, void, turned off, a reply, a later follow-up
-- date, a re-send, or a changed proposal.
create or replace function public.stop_followup_drafts() returns trigger
language plpgsql security definer set search_path = public as $$
declare why text;
begin
  why := case
    when new.status not in ('sent', 'viewed') then new.status
    when new.followups_off and not old.followups_off then 'turned off'
    when new.customer_replied_at is not null and new.customer_replied_at is distinct from old.customer_replied_at then 'customer replied'
    when new.follow_up_on is distinct from old.follow_up_on and new.follow_up_on > (now() at time zone 'America/New_York')::date then 'follow-up date set'
    when new.last_resent_at is distinct from old.last_resent_at then 're-sent'
    when new.total is distinct from old.total or new.doc is distinct from old.doc then 'proposal changed'
  end;
  if why is not null then
    update public.proposal_followups set status = 'stopped', stop_why = why, acted_at = now()
     where proposal_id = new.id and status = 'ready';
  end if;
  return null;
end $$;
revoke all on function public.stop_followup_drafts() from public, anon, authenticated;
create or replace trigger proposals_stop_followups
  after update of status, followups_off, customer_replied_at, follow_up_on, last_resent_at, total, doc on public.proposals
  for each row execute function public.stop_followup_drafts();

-- on: master switch, off until Nathan says go. cadence: days since the last contact before follow-up 1, 2, 3, 4.
-- offer: a sentence Nathan approved, added word for word by the server, never by the AI: { "text": "...", "until": "YYYY-MM-DD" }.
insert into public.app_settings (key, value) values
  ('proposal_followups', '{"on": false, "cadence": [3, 7, 14, 30], "per_rep": 8, "offer": null}'::jsonb)
on conflict (key) do nothing;
