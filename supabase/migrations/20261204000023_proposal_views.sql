-- Customer opened the "Review and sign" link: count opens, remember the last one, and email the rep
-- (email only, never text; Nathan 2026-12-04). At most one email per 12 hours per proposal.
alter table public.proposals
  add column if not exists view_count int not null default 0,
  add column if not exists last_viewed_at timestamptz,
  add column if not exists view_notified_at timestamptz;

create or replace function public.record_proposal_view(pid uuid)
returns table (view_count int, notify boolean)
language plpgsql security definer set search_path = public as $$
begin
  return query
  update public.proposals p set
    view_count = p.view_count + 1,
    last_viewed_at = now(),
    first_viewed_at = coalesce(p.first_viewed_at, now()),
    status = case when p.status = 'sent' then 'viewed' else p.status end,
    view_notified_at = case when p.view_notified_at is null or p.view_notified_at < now() - interval '12 hours' then now() else p.view_notified_at end
  where p.id = pid
  returning p.view_count, p.view_notified_at = now();
end $$;

revoke all on function public.record_proposal_view(uuid) from public, anon, authenticated;

-- Proposals opened before counting started count as one open.
update public.proposals set view_count = 1, last_viewed_at = first_viewed_at where first_viewed_at is not null and view_count = 0;
