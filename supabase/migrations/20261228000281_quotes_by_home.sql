-- Quoted on the rep scorecard counts homes, not options (Nathan 2026-12-28): three options sent to one home are one quote.
-- home = FieldRoutes customer; a proposal not matched to one falls back to its street address, then to itself.
create or replace view public.sales_quotes with (security_invoker = true) as
select 'app:' || p.id::text as quote_id, 'app' as source, pf.fr_employee_id as employee_id, coalesce(p.sent_at, p.signed_at, p.created_at)::date as day,
  p.total as amount, (p.status = 'sent' and p.lost_at is null) as is_open, p.status,
  coalesce(nullif(c.fr_customer_id, ''), 'cust:' || c.id::text, 'app:' || p.id::text) as home
from public.proposals p join public.profiles pf on pf.id = p.rep_id left join public.customers c on c.id = p.customer_id
where p.status in ('sent', 'signed') and pf.fr_employee_id is not null
union all
select h.source || ':' || h.external_id, h.source, r.employee_id, coalesce(h.sent_at, h.first_seen::date), h.amount,
  exists (select 1 from public.outside_proposals o where o.source = h.source and o.external_id = h.external_id), h.status,
  coalesce(nullif(h.fr_customer_id, ''), 'addr:' || nullif(lower(trim(split_part(h.address, ',', 1))), ''), h.source || ':' || h.external_id)
from public.outside_proposals_history h
join lateral (select sr.employee_id from public.sales_reps sr
   where lower(trim(h.rep)) = lower(sr.name) or lower(trim(h.rep)) like split_part(lower(sr.name), ' ', 1) || '%'
   order by (lower(trim(h.rep)) = lower(sr.name)) desc, sr.sort limit 1) r on true
where coalesce(h.amount, 0) > 0;
