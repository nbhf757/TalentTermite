-- Tech leads track themselves (Nathan 2026-12-15: "the office doesn't need to come back in and say Mr. XYZ bought ABC for $xxx").
-- Every 30 minutes on weekdays (right after the FieldRoutes schedule copy refreshes) each lead with a FieldRoutes customer
-- is checked against what happened AFTER the lead was sent:
--   booked = a new appointment for that customer by someone who is not a pest tech (rep inspection, sit-down, crew job...)
--   sold   = a proposal signed in this app for that customer, else new one-time FieldRoutes jobs (subscriptions with a
--            contract value) for that customer; the amount is filled in.
-- It only moves a lead forward (new -> booked -> sold) and never touches one the office marked No sale or gave an amount.
-- The office buttons stay as a manual override. Read-only toward FieldRoutes.
alter table public.pest_leads add column if not exists auto_booked text;  -- e.g. "Service Inspection 12/18 (Ricky Schmitt)"
alter table public.pest_leads add column if not exists auto_sold text;    -- e.g. "General Service-Crawl $6,450"
alter table public.pest_leads add column if not exists auto_at timestamptz;

create or replace function public.pest_leads_refresh() returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  with l as (
    select id, fr_customer_id, created_at, (created_at at time zone 'America/New_York') as sent_local, status, sold_amount
    from pest_leads where fr_customer_id is not null and status <> 'no_sale' and created_at > now() - interval '180 days'),
  bk as (
    select distinct on (l.id) l.id, a.type_name || ' ' || to_char(a.day, 'FMMM/FMDD') || coalesce(' (' || a.tech_name || ')', '') as what
    from l join sched_appts a on a.customer_id = l.fr_customer_id
    where a.status in (0, 1) and a.date_added >= l.sent_local
      and a.tech_name not in (select tech_name from sched_crews where kind = 'pest')
    order by l.id, a.date_added),
  app as (
    select l.id, sum(p.total) amt, string_agg('App proposal #' || p.number, ', ') what
    from l join customers c on c.fr_customer_id = l.fr_customer_id
      join proposals p on p.customer_id = c.id
    where p.signed_at >= l.created_at and p.status <> 'void'
    group by l.id),
  fr as (
    select l.id, sum((s.raw->>'contractValue')::numeric) amt,
      string_agg(coalesce(s.raw->>'serviceType', 'Job') || ' $' || to_char((s.raw->>'contractValue')::numeric, 'FM999,999'), ', ') what
    from l join sched_subs s on s.customer_id = l.fr_customer_id
    where s.frequency = 0 and s.date_added >= l.sent_local and coalesce(nullif(s.raw->>'contractValue', '')::numeric, 0) > 0
    group by l.id),
  res as (
    select l.id, l.status, l.sold_amount, bk.what booked, coalesce(app.what, fr.what) sold_what, coalesce(app.amt, fr.amt) sold_amt
    from l left join bk using (id) left join app using (id) left join fr using (id))
  update pest_leads p set
    auto_booked = res.booked, auto_sold = res.sold_what, auto_at = now(),
    status = case when res.sold_amt > 0 then 'sold'
                  when res.booked is not null and p.status = 'new' then 'booked' else p.status end,
    sold_amount = case when res.sold_amt > 0 and p.sold_amount is null then res.sold_amt else p.sold_amount end,
    status_at = case when (res.sold_amt > 0 and p.status <> 'sold') or (res.booked is not null and p.status = 'new') then now() else p.status_at end
  from res where p.id = res.id;
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.pest_leads_refresh() from public, anon, authenticated;

-- 10 minutes after each sched-appts run (*/30, 11-23 + 0 UTC, weekdays).
select cron.schedule('pest-leads-refresh', '10,40 11-23,0 * * 1-5', 'select public.pest_leads_refresh()');
