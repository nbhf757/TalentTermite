-- Crew game follow-ups (Nathan 2026-12-14).
-- 1. Fixed daily $ goal per crew: sched_settings crew_game.day_targets {"Vanguard":7000,"Sonic":7000,"Wood crew":6100} wins over
--    monthly goal x share / workdays (Burke stays share-based). Already set live on Dec 14.
-- 2. "What did you do?" check-off chips are the job's own line items, not a standard list (Nathan: "should be tied to the actual
--    line items that were on the proposal ... one other button for other"). Lines, first that has any:
--    app proposal lines for the FieldRoutes subscription > the subscription's main service + add-ons (FieldRoutes) > the same for
--    the multi-day job's first visit > the visit type.

create or replace function public.crew_day_target(p_crew text, d date) returns numeric language sql stable security definer set search_path = public as $$
  with g as (select value v from sched_settings where key = 'monthly_goals'),
  m as (select (v->>k)::numeric goal from g, jsonb_object_keys(v) k where k <= to_char(d, 'YYYY-MM') order by k desc limit 1)
  select coalesce((select (value->'day_targets'->>p_crew)::numeric from sched_settings where key = 'crew_game'),
    coalesce((select goal from m), 567000) * (select (value->'shares'->>p_crew)::numeric from sched_settings where key = 'crew_game')
         / nullif(public.crew_workdays(d), 0)) $$;
revoke execute on function public.crew_day_target(text, date) from public, anon, authenticated;

-- The work items of a visit's job, as short names for check-off chips. No prices, no discount lines.
-- Only job visits (General Service / TMR Services) carry line items; a single-purpose visit (Sentricon install, electrician,
-- dehumidifier maintenance, ...) is its own one line.
create or replace function public.crew_visit_lines(p_appointment text) returns text[]
language sql stable security definer set search_path = public as $$
  with a as (select v.appointment_id, v.subscription_id, v.type_name, v.job_anchor from sched_appt_value v where v.appointment_id = p_appointment),
  subs as (  -- the visit's own subscription first, then the multi-day job's first visit's
    select 1 ord, s.* from a join sched_subs s on s.subscription_id = a.subscription_id
    union all
    select 2, s.* from a join sched_appts f on f.appointment_id = a.job_anchor join sched_subs s on s.subscription_id = f.subscription_id
    where a.job_anchor is not null and a.job_anchor <> a.appointment_id),
  prop as (
    select array_agg(l.name order by l.sort_order) names from subs s
    join proposals p on p.fr_subscription_id::text = s.subscription_id::text and p.signed_at is not null
    join proposal_lines l on l.proposal_id = p.id
    where coalesce(l.line_total, 0) >= 0 and trim(coalesce(l.name, '')) <> '' and l.name !~* 'discount'),
  fr as (
    select s.ord, (select array_agg(d.descr order by d.min_id) from (
                select trim(x->>'description') descr, min((x->>'addOnID')::bigint) min_id
                from jsonb_array_elements(coalesce(s.raw->'addOns', '[]'::jsonb)) x
                where trim(coalesce(x->>'description', '')) <> '' and x->>'description' !~* 'discount'
                  and coalesce(nullif(x->>'amount', '')::numeric, 0) >= 0
                group by 1) d) names
    from subs s)
  select case when (select type_name from a) !~* '^(General Service|TMR Services)' then (select array[trim(type_name)] from a)
    else coalesce(
      (select names from prop where cardinality(names) > 0),
      (select names from fr where cardinality(names) > 0 order by ord limit 1),
      (select array[trim(type_name)] from a)) end $$;
revoke execute on function public.crew_visit_lines(text) from public, anon, authenticated;

create or replace function public.crew_game(p_crew text default null, p_from date default null, p_to date default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me text := public.crew_game_crew(p_crew);
  s jsonb := (select value from sched_settings where key = 'crew_game');
  d1 date := coalesce(p_from, (now() at time zone 'America/New_York')::date - 60);
  d2 date := coalesce(p_to, (now() at time zone 'America/New_York')::date + 21);
  rows jsonb;
begin
  if me is null then raise exception 'You are not set up as a crew lead yet. Ask Nathan to add you.'; end if;
  with v as (
    select a.appointment_id, a.day, a.crew, a.status, a.type_name, a.is_reservice, a.job_days, a.job_anchor, a.start_time,
      a.customer_name, a.address, a.city,
      greatest(round(coalesce(a.est_value, 0) / nullif(public.crew_day_target(a.crew, a.day), 0) * 100), 0)::int as points,
      (select round(sum(g.minutes)) from job_site_visits g where g.fr_appointment_id = a.appointment_id) as gps_minutes,
      t.cause,
      (a.is_reservice and a.status in (0, 1) and (
         t.cause ilike 'Workmanship%' or (t.cause is null and a.type_name ilike '%Quality Assurance%'))) as charged_callback
    from sched_appt_value a left join callback_tags t on t.appointment_id = a.appointment_id
    where a.day between d1 and d2 and a.crew in (select jsonb_object_keys(s->'shares')))
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'id', v.appointment_id, 'day', v.day, 'crew', v.crew, 'status', v.status, 'points', v.points,
      'reservice', v.is_reservice, 'charged', v.charged_callback, 'job_days', v.job_days,
      'day_n', case when v.job_anchor is not null then (select count(*) from sched_appt_value x where x.job_anchor = v.job_anchor and x.day <= v.day) end,
      'gps', v.gps_minutes,
      'type', case when v.crew = me then v.type_name end,
      'start', case when v.crew = me then v.start_time end,
      'customer', case when v.crew = me then v.customer_name end,
      'address', case when v.crew = me then concat_ws(', ', v.address, v.city) end,
      'cause', case when v.crew = me then v.cause end,
      'lines', case when v.crew = me and not v.is_reservice then public.crew_visit_lines(v.appointment_id) end,
      'check', case when c.result is null then null
                    when v.crew = me then jsonb_build_object('result', c.result, 'did', c.did, 'reason', c.reason, 'note', c.note, 'at', c.at)
                    else jsonb_build_object('result', c.result, 'reason', c.reason) end
    )) order by v.day, v.start_time), '[]'::jsonb)
  into rows
  from v left join crew_checkoffs c on c.appointment_id = v.appointment_id;
  return jsonb_build_object(
    'crew', me, 'from', d1, 'to', d2, 'today', (now() at time zone 'America/New_York')::date,
    'crews', (select jsonb_agg(k order by k) from jsonb_object_keys(s->'shares') k),
    'rules', jsonb_build_object('met_pct', s->'met_pct', 'day_points', coalesce(s->'day_points', '100'::jsonb), 'callback_penalty', s->'callback_penalty', 'gps_min_minutes', s->'gps_min_minutes',
                                'checkoff_days_back', s->'checkoff_days_back', 'office_text', s->'office_text',
                                'ask_min_onsite_hours', coalesce(s->'ask_min_onsite_hours', '5'::jsonb)),
    'excuses', (select coalesce(jsonb_agg(jsonb_build_object('day', e.day, 'crew', e.crew, 'reason', e.reason)), '[]') from crew_day_excuses e where e.day between d1 and d2),
    -- GPS hours on site per crew-day (the crew's busiest truck), used to check an asked light day was a real full day.
    'onsite', (select coalesce(jsonb_agg(jsonb_build_object('day', o.day, 'crew', o.crew, 'minutes', o.minutes)), '[]') from (
       select t.day, g.crew, max(t.m)::int minutes
       from (select day, crew, truck, sum(minutes) m from job_site_visits where day between d1 and d2 group by 1, 2, 3) t
       join (select jsonb_object_keys(s->'shares') crew) g on t.crew = g.crew or t.crew like g.crew || ' (%'
       group by 1, 2) o),
    'asks', (select coalesce(jsonb_agg(jsonb_build_object('day', k.day, 'crew', k.crew, 'at', k.at)), '[]') from crew_work_asks k where k.day between d1 and d2),
    'weather', (select coalesce(jsonb_agg(jsonb_build_object('day', w.day, 'precip_in', w.precip_in, 'precip_prob', w.precip_prob)), '[]') from sched_weather w where w.day between d1 and d2),
    'visits', rows);
end $$;
revoke execute on function public.crew_game(text, date, date) from public, anon;
grant execute on function public.crew_game(text, date, date) to authenticated;
