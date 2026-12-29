-- Annual inspections (FieldRoutes types 1012 Annual Inspection, 1497 Annual Inspection- Sentricon) count as sales appointments on the
-- rep scorecard (Nathan 2026-12-28). sales-sync now copies them into sales_appts, so views that read every type there must say what they mean.
-- Order at deploy: this migration, then sales-sync, then backfill by month (sales_call mode 'range'), then the app.
-- Leads by source: an annual visit is not how a new lead gets booked, so "booked" stays the first sales or WDI appointment, as before.
create or replace view public.lead_list with (security_invoker = true) as
select l.customer_id, l.date_added::date as added_on, l.source, public.lead_channel(l.source) as channel,
  sc.name, sc.city, l.zip, l.commercial, l.status,
  b.booked_on, b.booked_type,
  q.quoted_on, q.quoted_amount,
  s.sold_on, coalesce(s.sold_value, 0) as sold_value, coalesce(s.sold_count, 0) as sold_count
from lead_customers l
left join sched_customers sc on sc.customer_id = l.customer_id
left join lateral (
  select a.day as booked_on, a.type_id as booked_type from sales_appts a
  where a.customer_id = l.customer_id and a.day between l.date_added::date - 1 and l.date_added::date + 90
    and a.type_id not in ('1012', '1497')
  order by a.day limit 1) b on true
left join lateral (
  select min(x.day) as quoted_on, max(x.amount) as quoted_amount from (
    select coalesce(p.sent_at, p.signed_at)::date as day, p.total as amount
      from proposals p join customers c on c.id = p.customer_id
      where c.fr_customer_id = l.customer_id and p.status in ('sent', 'signed')
    union all
    select coalesce(h.sent_at, h.first_seen::date), h.amount from outside_proposals_history h where h.fr_customer_id = l.customer_id
  ) x where x.day >= l.date_added::date - 1) q on true
left join lateral (
  select min(x.date_added)::date as sold_on, sum(x.value) as sold_value, count(*) as sold_count from lead_subs x
  where x.customer_id = l.customer_id and x.value > 0
    and x.date_added::date between l.date_added::date - 1 and l.date_added::date + 180
    and not (x.initial_status = 'Cancelled' and x.last_completed is null)) s on true;
