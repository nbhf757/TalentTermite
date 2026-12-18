-- William Silva's notes (Dec 18 2026): check-in compliance in the crew lead bonus.
--  * Grade one SITE VISIT per house per day, not each FieldRoutes appointment: a Sentricon install done during a bigger
--    GS/TMR ticket at the same house no longer gets graded on its own few-minute FieldRoutes clock. FieldRoutes time in =
--    the earliest time in of the crew's appointments at that house that day, time out = the latest time out.
--  * Only the crew's OWN trucks count for arrive/depart (Crawl Force's trucks at Tonya Wiggins for the door, or a sales
--    rep's truck, are not William's crew).
-- Everything else in crew_bonus is unchanged from the live version.
CREATE OR REPLACE FUNCTION public.crew_bonus(p_crew text DEFAULT NULL::text, p_month date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  boss boolean := public.is_owner();  -- owners only: John is admin but the GM never sees individual pay
  me text := case when boss then coalesce(p_crew, public.my_crew(), 'Vanguard') else public.my_crew() end;
  today date := (now() at time zone 'America/New_York')::date;
  m1 date := date_trunc('month', coalesce(p_month, today))::date;
  m2 date := least((m1 + interval '1 month - 1 day')::date, today);
  cfg jsonb := (select value from sched_settings where key = 'crew_bonus');
  tol numeric := coalesce((cfg->>'checkin_tolerance_min')::numeric, 15);
  shop numeric := coalesce((cfg->>'shop_minutes')::numeric, 30);
  heads numeric := coalesce((select headcount from pnl_crew_rates where crew = me or crew like me || ' (%' limit 1), 3);
  tl jsonb; v_prod numeric; v_jobs int; v_cb int; v_cb_wait int; v_cb_list jsonb;
  v_comp_ok int; v_comp_n int; v_comp_nogps int; v_comp_miss jsonb;
  v_mh numeric; v_mh_pay numeric; v_mh_gps numeric; v_weeks numeric; v_hpw numeric; v_days int;
  v_mhr numeric; v_cbr numeric; v_cpct numeric; v_tier jsonb := null; v_next jsonb := null; t jsonb;
begin
  if me is null then raise exception 'You are not set up as a crew lead yet. Ask Nathan to add you.'; end if;
  if not (coalesce((select value->'crews' from public.sched_settings where key = 'crew_bonus'), '["Vanguard","Damage Control"]'::jsonb) ? me)
    then raise exception 'The crew lead bonus is not set up for %.', me; end if;
  if not boss and p_crew is not null and p_crew <> me then raise exception 'You can only see your own crew''s bonus.'; end if;

  select coalesce((select sum(credit) from public.crew_job_credit(m1, m2) k where k.crew = me), 0), count(*) filter (where not is_reservice and type_name ~* coalesce(cfg->>'job_types', '^(General Service|TMR Services|Sentricon Install)'))
    into v_prod, v_jobs
  from sched_appt_value where crew = me and status = 1 and day between m1 and m2;

  with cb as (
    select l.appointment_id, l.day, l.customer_name, l.type_name, l.cause, l.tag_note, s.cause sug, s.confidence conf,
      public.crew_callback_owner(l.customer_id, l.day, l.crew) own
    from callback_list l left join callback_suggestions s on s.appointment_id = l.appointment_id
    where l.day between m1 and m2),
  mine as (
    select * from cb where own->>'crew' = me
      and (own->>'day' is null or (own->>'day')::date >= day - make_interval(months => coalesce((cfg->>'callback_months')::int, 6))))
  select count(*) filter (where cause ilike 'Workmanship%'),
         count(*) filter (where cause is null and sug ilike 'Workmanship%'),
         coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('day', day, 'customer', customer_name, 'type', type_name,
           'status', case when cause ilike 'Workmanship%' then 'counted' when cause is not null then 'not_counted'
                          when sug ilike 'Workmanship%' then 'waiting' else 'waiting_other' end,
           'cause', coalesce(cause, sug), 'orig_day', own->>'day')) order by day desc), '[]')
    into v_cb, v_cb_wait, v_cb_list from mine;

  -- One site visit per house per day (counted job types only); FR clock spans all of the crew's appointments there.
  with v as (
    select a.day, a.customer_id, min(a.customer_name) customer_name
    from sched_appt_value a where a.crew = me and a.status = 1 and a.day between m1 and m2
      and not a.is_reservice and a.type_name ~* coalesce(cfg->>'job_types', '^(General Service|TMR Services|Sentricon Install)')
    group by 1, 2),
  fr as (
    select v.day, v.customer_id, min(public.fr_ts(a.raw->>'timeIn')) fr_in, max(public.fr_ts(a.raw->>'timeOut')) fr_out
    from v join sched_appt_value a on a.customer_id = v.customer_id and a.day = v.day and a.crew = me and a.status = 1
    group by 1, 2),
  g as (
    select v.day, v.customer_name, fr.fr_in, fr.fr_out,
      min(j.arrive at time zone 'America/New_York') a_in, max(j.depart at time zone 'America/New_York') a_out
    from v join fr on fr.day = v.day and fr.customer_id = v.customer_id
    left join job_site_visits j on j.fr_customer_id = v.customer_id and j.day = v.day and not coalesce(j.parked_overnight, false)
      and (j.crew = me or j.crew like me || ' (%')
    group by 1, 2, 3, 4),
  r as (select g.*, (a_in is not null and fr_in is not null and fr_out is not null) graded,
      abs(extract(epoch from fr_in - a_in)) / 60 <= tol and abs(extract(epoch from fr_out - a_out)) / 60 <= tol ok from g)
  select count(*) filter (where graded and ok), count(*) filter (where graded), count(*) filter (where not graded),
    coalesce(jsonb_agg(jsonb_build_object('day', day, 'customer', customer_name,
      'gps_in', to_char(a_in, 'HH24:MI'), 'fr_in', to_char(fr_in, 'HH24:MI'), 'gps_out', to_char(a_out, 'HH24:MI'), 'fr_out', to_char(fr_out, 'HH24:MI'))
      order by day desc) filter (where graded and not ok), '[]')
    into v_comp_ok, v_comp_n, v_comp_nogps, v_comp_miss from r;

  tl := public.crew_time(me, m1, m2);
  with tr as (select (x->>'day')::date d, (x->>'start')::time s, (x->>'end')::time e from jsonb_array_elements(tl->'trucks') x),
  days as (select d, extract(epoch from max(e) - min(s)) / 3600 + shop / 60 h from tr group by d),
  pay as (select week_start, sum(worked_hours) h from crew_payroll_hours where crew = me and week_start + 6 >= m1 and week_start <= m2 group by 1)
  select coalesce(sum(days.h * heads) filter (where not exists (select 1 from pay where days.d between pay.week_start and pay.week_start + 6)), 0),
         count(*)
    into v_mh_gps, v_days from days;
  select coalesce(sum(h * (least(week_start + 6, m2) - greatest(week_start, m1) + 1) / 7.0), 0) into v_mh_pay
  from (select week_start, sum(worked_hours) h from crew_payroll_hours where crew = me and week_start + 6 >= m1 and week_start <= m2 group by 1) p;
  v_mh := v_mh_pay + v_mh_gps;
  v_weeks := greatest((m2 - m1 + 1) / 7.0, 1);
  v_hpw := round(v_mh / heads / v_weeks, 1);
  v_mhr := case when v_mh > 0 then round(v_prod / v_mh) end;
  v_cbr := case when v_jobs > 0 then round(100.0 * v_cb / v_jobs, 1) else 0 end;
  v_cpct := case when v_comp_n > 0 then round(100.0 * v_comp_ok / v_comp_n, 1) end;

  for t in select * from jsonb_array_elements(cfg->'tiers') loop
    if coalesce(v_cpct, 0) >= (t->>'compliance')::numeric
       and v_cbr < (t->>'callback_lt')::numeric
       and (v_hpw < coalesce((cfg->>'hours_cap_week')::numeric, 50) or coalesce(v_mhr, 0) >= (t->>'mh_or')::numeric)
       and (t->>'mh_min' is null or coalesce(v_mhr, 0) >= (t->>'mh_min')::numeric) then
      v_tier := t; exit;
    end if;
    v_next := t;
  end loop;

  return jsonb_build_object(
    'crew', me, 'month', m1, 'through', m2, 'today', today, 'boss', boss,
    'crews', case when boss then (select jsonb_agg(c order by c) from (select jsonb_array_elements_text(value->'crews') c from public.sched_settings where key = 'crew_bonus') z) end,
    'rules', cfg,
    'production', round(v_prod), 'jobs', v_jobs,
    'production_bonus', round(v_prod * coalesce((cfg->>'lead_production_pct')::numeric, 3) / 100, 2),
    'man_hours', round(v_mh, 1), 'man_hours_payroll', round(v_mh_pay, 1), 'man_hours_gps', round(v_mh_gps, 1),
    'crew_days', v_days, 'headcount', heads, 'hours_per_week', v_hpw, 'per_man_hour', v_mhr,
    'callbacks', v_cb, 'callbacks_waiting', v_cb_wait, 'callback_rate', v_cbr, 'callback_list', v_cb_list,
    'compliance', v_cpct, 'compliance_ok', v_comp_ok, 'compliance_graded', v_comp_n, 'compliance_no_gps', v_comp_nogps, 'compliance_misses', v_comp_miss,
    'tier', v_tier, 'next', v_next,
    'shared_jobs', (select coalesce(jsonb_agg(jsonb_build_object('customer', k.customer, 'credit', round(k.credit), 'untapped', round(k.untapped), 'ids', to_jsonb(k.ids),
        'with', (select jsonb_agg(c) from unnest(k.crews) c where c <> me)) order by k.untapped desc), '[]')
      from public.crew_job_credit(m1, m2) k where k.crew = me and k.shared),
    'tier_bonus', round(v_prod * coalesce((cfg->>'lead_production_pct')::numeric, 3) / 100 * coalesce((v_tier->>'pct')::numeric, 0) / 100, 2),
    'gps_synced', (select to_char(max(synced_at) at time zone 'America/New_York', 'Mon DD HH12:MI AM') from gps_truck_days where day = today));
end $function$;
