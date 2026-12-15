-- Nathan 2026-12-15: "if sales rep was there within last 90 days, proposed work, then it's not a lead."
-- A lead doesn't count toward the $50 sets when, in the 90 days before it was sent, the customer had:
--   * a completed rep inspection in FieldRoutes (sales_appts types 31/75/57, the same list the rep scorecard uses).
--     SmarterLaunch/ArcSite proposals aren't in the app yet, so the rep visit stands in for "proposed work" there.
--   * any app proposal or outside proposal, whatever its status (signed, open, declined or void: work was proposed).
-- Earlier checks stay: upcoming non-pest appointment already booked, non-pest visit in the last 30 days, another tech
-- lead in the last 90 days, no photo (in pest_leads_stamp).
create or replace function public.pest_lead_not_counted(p_customer text, p_at timestamptz, p_self uuid default null)
returns text language sql stable security definer set search_path = public as $$
  with t as (select (p_at at time zone 'America/New_York') loc, (p_at at time zone 'America/New_York')::date d)
  select coalesce(
    (select 'Already booked: ' || a.type_name || ' ' || to_char(a.day, 'FMMM/FMDD') from sched_appts a, t
      where a.customer_id = p_customer and a.status in (0, 1) and a.day >= t.d and a.date_added < t.loc
        and a.tech_name not in (select tech_name from sched_crews where kind = 'pest') order by a.day limit 1),
    (select 'Sales rep was just there ' || to_char(s.day, 'FMMM/FMDD') from sales_appts s, t
      where s.customer_id = p_customer and s.status = 1 and s.type_id in ('31', '75', '57')
        and s.day between t.d - 90 and t.d order by s.day desc limit 1),
    (select 'Work already proposed: #' || p.number || ' ' || to_char(p.created_at at time zone 'America/New_York', 'FMMM/FMDD')
      from proposals p join customers c on c.id = p.customer_id
      where c.fr_customer_id = p_customer and p.created_at between p_at - interval '90 days' and p_at
      order by p.created_at desc limit 1),
    (select 'Work already proposed (' || o.source || ')' from outside_proposals o
      where o.fr_customer_id = p_customer and o.sent_at between (p_at - interval '90 days')::date and p_at::date limit 1),
    (select 'We were just there: ' || a.type_name || ' ' || to_char(a.day, 'FMMM/FMDD') from sched_appts a, t
      where a.customer_id = p_customer and a.status = 1 and a.day between t.d - 30 and t.d - 1
        and a.tech_name not in (select tech_name from sched_crews where kind = 'pest') order by a.day desc limit 1),
    (select 'Already sent by ' || coalesce(l.tech_name, 'a tech') || ' ' || to_char(l.created_at at time zone 'America/New_York', 'FMMM/FMDD')
      from pest_leads l where l.fr_customer_id = p_customer and l.id is distinct from p_self
        and l.created_at between p_at - interval '90 days' and p_at order by l.created_at desc limit 1)) $$;
revoke execute on function public.pest_lead_not_counted(text, timestamptz, uuid) from public, anon, authenticated;
