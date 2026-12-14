-- Crew game, FieldRoutes only (Nathan 2026-12-14): crew leads shouldn't live in two systems. The app reads what they already
-- do in FieldRoutes: Completed status, the tech notes they type, rescheduled visits; the job's line items tick when FieldRoutes
-- completes the job's last day. No taps needed in the app.
-- On-time score (Nathan 2026-12-14, chose 8:30 AM): the crew's first GPS arrival at its first job of the day.
--   By ontime_target (8:30) = +ontime_points; within ontime_grace (15 min) = 0; later = -ontime_points. Separate from points.

update public.sched_settings set value = value || jsonb_build_object('ontime_target', '08:30', 'ontime_grace', 15, 'ontime_points', 10)
where key = 'crew_game' and not value ? 'ontime_target';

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
      a.customer_name, a.address, a.city, a.status_text, a.raw->>'notes' tech_notes,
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
      'notes', case when v.crew = me then nullif(trim(v.tech_notes), '') end,
      'resched', case when v.status_text ilike 're-sched%' then true end,
      'last_day', case when v.job_anchor is null or v.day >= (select max(x.day) from sched_appt_value x where x.job_anchor = v.job_anchor) then true end,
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
                                'ask_min_onsite_hours', coalesce(s->'ask_min_onsite_hours', '5'::jsonb),
                                'ontime_target', coalesce(s->'ontime_target', '"08:30"'::jsonb), 'ontime_grace', coalesce(s->'ontime_grace', '15'::jsonb),
                                'ontime_points', coalesce(s->'ontime_points', '10'::jsonb)),
    'excuses', (select coalesce(jsonb_agg(jsonb_build_object('day', e.day, 'crew', e.crew, 'reason', e.reason)), '[]') from crew_day_excuses e where e.day between d1 and d2),
    -- GPS hours on site per crew-day (the crew's busiest truck), used to check an asked light day was a real full day.
    'onsite', (select coalesce(jsonb_agg(jsonb_build_object('day', o.day, 'crew', o.crew, 'minutes', o.minutes)), '[]') from (
       select t.day, g.crew, max(t.m)::int minutes
       from (select day, crew, truck, sum(minutes) m from job_site_visits where day between d1 and d2 group by 1, 2, 3) t
       join (select jsonb_object_keys(s->'shares') crew) g on t.crew = g.crew or t.crew like g.crew || ' (%'
       group by 1, 2) o),
    -- On-time (Nathan 2026-12-14): when the crew's first truck reached its first job of the day (GPS, Eastern time).
    'ontime', (select coalesce(jsonb_agg(jsonb_build_object('day', o.day, 'crew', o.crew, 'arrive', o.arrive)), '[]') from (
       select j.day, g.crew, to_char(min(j.arrive at time zone 'America/New_York'), 'HH24:MI') arrive
       from job_site_visits j
       join (select jsonb_object_keys(s->'shares') crew) g on j.crew = g.crew or j.crew like g.crew || ' (%'
       where j.day between d1 and d2 and not coalesce(j.parked_overnight, false)
       group by 1, 2) o),
    'asks', (select coalesce(jsonb_agg(jsonb_build_object('day', k.day, 'crew', k.crew, 'at', k.at)), '[]') from crew_work_asks k where k.day between d1 and d2),
    'weather', (select coalesce(jsonb_agg(jsonb_build_object('day', w.day, 'precip_in', w.precip_in, 'precip_prob', w.precip_prob)), '[]') from sched_weather w where w.day between d1 and d2),
    'visits', rows);
end $$;
revoke execute on function public.crew_game(text, date, date) from public, anon;
grant execute on function public.crew_game(text, date, date) to authenticated;
