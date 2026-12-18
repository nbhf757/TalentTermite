-- Pest techs (via Nathan 2026-12-17): "anytime" stops (FR timeWindow AT, start 08:00) were listed first instead of in
-- route order. Stops now follow the FieldRoutes route: spotID ascending (spots are the route's slots in order),
-- then start time. Done stops keep their place (marked ✓ in the app) so the list matches the route in FieldRoutes.
-- 'anytime' = FR timeWindow AT, so the app shows "Any" instead of the 8:00 placeholder start.
create or replace function public.pest_today(p_tech text default null, p_day date default null)
 returns jsonb language plpgsql stable security definer set search_path to 'public'
as $function$
declare
  t text := public.pest_tech_for(p_tech);
  d date := coalesce(p_day, (now() at time zone 'America/New_York')::date);
  s jsonb := (select value from sched_settings where key = 'pest_game');
begin
  if t is null then raise exception 'You are not set up as a pest tech yet. Ask Nathan to add you.'; end if;
  return jsonb_build_object('tech', t, 'day', d,
    'techs', (select coalesce(jsonb_agg(c.tech_name order by c.tech_name), '[]') from sched_crews c where c.kind = 'pest'),
    'stops', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'id', a.appointment_id, 'customer_id', a.customer_id, 'customer', a.customer_name,
        'address', concat_ws(', ', a.address, a.city), 'type', a.type_name, 'status', a.status, 'start', a.start_time,
        'done_at', public.fr_ts(a.raw->>'timeOut'),
        'prompt', a.type_name !~* '^Commercial', 'anytime', case when a.raw->>'timeWindow' = 'AT' then true end,
        'leads', (select count(*) from pest_leads l where l.appointment_id = a.appointment_id)))
        order by case when a.raw->>'spotID' ~ '^\d+$' then (a.raw->>'spotID')::bigint end nulls last, a.start_time, a.appointment_id), '[]')
      from sched_appts a
      where a.tech_name = t and a.day = d and a.status in (0, 1)),
    'recent', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', l.id, 'at', l.created_at, 'customer', l.customer_name,
        'findings', l.findings, 'status', l.status, 'counts', l.counts, 'not_counted', l.not_counted,
        'sold_amount', case when l.status = 'sold' then l.sold_amount end,
        'sales_credit', case when l.status = 'sold' then round(l.sold_amount * (s->>'sales_credit_pct')::numeric / 100, 2) end,
        'earned', case when l.status = 'sold' then public.pest_lead_bonus(l.sold_amount) end)) order by l.created_at desc), '[]')
      from (select * from pest_leads where tech_name = t order by created_at desc limit 10) l),
    'pay', jsonb_build_object('set_size', s->'lead_set_size', 'set_pay', s->'lead_set_pay', 'credit_pct', s->'sales_credit_pct', 'commission_pct', s->'commission_pct'),
    'earned', jsonb_build_object(
      'month', public.pest_tech_pay(t, date_trunc('month', d)::date, d),
      'year', public.pest_tech_pay(t, date_trunc('year', d)::date, d),
      'sent', (select count(*) from pest_leads x where x.tech_name = t),
      'sold', (select count(*) from pest_leads x where x.tech_name = t and x.status = 'sold')));
end $function$;
