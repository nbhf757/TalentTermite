-- Open proposals (Nathan 2026-12-18): re-send the "Review and sign" email, see how long the customer looked,
-- and log a follow-up date ("I'm going on vacation, call me in 30 days").

-- One row per time the customer opens the signing link. The page reports how long it stayed on screen.
create table if not exists public.proposal_views (
  id uuid primary key default gen_random_uuid(),
  proposal_id uuid not null references public.proposals(id) on delete cascade,
  opened_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  seconds int not null default 0
);
create index if not exists proposal_views_proposal on public.proposal_views (proposal_id, opened_at desc);
alter table public.proposal_views enable row level security;
-- Same people who can see the proposal (reps their own; office, managers, admins all).
create policy proposal_views_read on public.proposal_views for select to authenticated
  using (exists (select 1 from public.proposals p where p.id = proposal_id));

alter table public.proposals
  add column if not exists view_seconds int not null default 0,
  add column if not exists resend_count int not null default 0,
  add column if not exists last_resent_at timestamptz,
  add column if not exists last_resent_by uuid references public.profiles(id),
  add column if not exists follow_up_on date,
  add column if not exists follow_up_note text,
  add column if not exists follow_up_set_by uuid references public.profiles(id),
  add column if not exists follow_up_set_at timestamptz;

-- New open: counts it like record_proposal_view (kept for the old function version) and returns the view row id.
create or replace function public.start_proposal_view(pid uuid)
returns table (view_id uuid, view_count int, notify boolean)
language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  insert into public.proposal_views (proposal_id) values (pid) returning id into v;
  return query
  update public.proposals p set
    view_count = p.view_count + 1,
    last_viewed_at = now(),
    first_viewed_at = coalesce(p.first_viewed_at, now()),
    status = case when p.status = 'sent' then 'viewed' else p.status end,
    view_notified_at = case when p.view_notified_at is null or p.view_notified_at < now() - interval '12 hours' then now() else p.view_notified_at end
  where p.id = pid
  returning v, p.view_count, p.view_notified_at = now();
end $$;

-- Heartbeat from the signing page: seconds the page has been on screen during this open (capped at 2 hours,
-- only grows, only within a day of opening).
create or replace function public.ping_proposal_view(pid uuid, vid uuid, secs int)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.proposal_views set seconds = greatest(seconds, least(greatest(secs, 0), 7200)), last_seen_at = now()
   where id = vid and proposal_id = pid and opened_at > now() - interval '1 day';
  if found then
    update public.proposals set view_seconds = (select coalesce(sum(seconds), 0) from public.proposal_views where proposal_id = pid)
     where id = pid;
  end if;
end $$;

revoke all on function public.start_proposal_view(uuid) from public, anon, authenticated;
revoke all on function public.ping_proposal_view(uuid, uuid, int) from public, anon, authenticated;
