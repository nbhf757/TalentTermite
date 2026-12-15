-- Quoted $ on the sales scorecard (John's app note 2026-12-15, Nathan said yes).
-- One row per proposal a rep sent: app proposals (rep -> profiles.fr_employee_id) plus SmarterLaunch/ArcSite proposals the PC1005
-- daily sync has ever seen (outside_proposals_history; the sync only sends OPEN ones, so its history starts 2026-12-15 and earlier
-- months only include proposals still open that day). Outside rows match a rep by full name, else by first name.
alter table public.outside_proposals_history enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'outside_proposals_history' and policyname = 'outside_proposals_history_read') then
    create policy outside_proposals_history_read on public.outside_proposals_history for select using (public.my_role() in ('office', 'manager', 'admin'));
  end if;
end $$;

create or replace view public.sales_quotes with (security_invoker = true) as
select 'app:' || p.id::text as quote_id, 'app' as source, pf.fr_employee_id as employee_id, coalesce(p.sent_at, p.signed_at, p.created_at)::date as day,
  p.total as amount, (p.status = 'sent' and p.lost_at is null) as is_open, p.status
from public.proposals p join public.profiles pf on pf.id = p.rep_id
where p.status in ('sent', 'signed') and pf.fr_employee_id is not null
union all
select h.source || ':' || h.external_id, h.source, r.employee_id, coalesce(h.sent_at, h.first_seen::date), h.amount,
  exists (select 1 from public.outside_proposals o where o.source = h.source and o.external_id = h.external_id), h.status
from public.outside_proposals_history h
join lateral (select sr.employee_id from public.sales_reps sr
   where lower(trim(h.rep)) = lower(sr.name) or lower(trim(h.rep)) like split_part(lower(sr.name), ' ', 1) || '%'
   order by (lower(trim(h.rep)) = lower(sr.name)) desc, sr.sort limit 1) r on true
where coalesce(h.amount, 0) > 0;

-- Outside proposals whose rep name matched nobody (so they can be fixed, e.g. a nickname).
create or replace view public.sales_quotes_unmatched with (security_invoker = true) as
select h.source, h.rep, count(*) as proposals, sum(h.amount) as amount from public.outside_proposals_history h
where not exists (select 1 from public.sales_reps sr where lower(trim(h.rep)) = lower(sr.name) or lower(trim(h.rep)) like split_part(lower(sr.name), ' ', 1) || '%')
group by 1, 2;
