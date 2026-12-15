-- Speed fix (Dec 14 2026): crew_game hit the 8 s statement timeout after migration 44 (it read the sched_appt_value
-- view twice per visit for multi-day info, and once more per visit in crew_visit_lines). Now it reads the view once.

create or replace function public.crew_game(p_crew text default null, p_from date default null, p_to date default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me text := public.crew_game_crew(p_crew);
  s jsonb := (select value from sched_settings where key = 'crew_game');
  -- back to the 1st of last month at least, for the month leaderboard's "last month's winner"
  d1 date := coalesce(p_from, least((now() at time zone 'America/New_York')::date - 60,
    (date_trunc('month', (now() at time zone 'America/New_York')::date) - interval '1 month')::date));
  d2 date := coalesce(p_to, (now() at time zone 'America/New_York')::date + 21);
  rows jsonb;
begin
  if me is null then raise exception 'You are not set up as a crew lead yet. Ask Nathan to add you.'; end if;
  with sav as materialized (
    -- the sched_appt_value view is slow (~70 ms a read): read it once; multi-day job info comes from window functions
    select x.*, count(*) over (partition by x.job_anchor order by x.day range between unbounded preceding and current row) anchor_day_n,
      max(x.day) over (partition by x.job_anchor) anchor_last_day
    from sched_appt_value x where x.day between d1 - 30 and d2 + 30),
  appts as (
    select a.*, t.note tag_note, t.cause, (a.is_reservice and a.status in (0, 1) and (
         t.cause ilike 'Workmanship%' or (t.cause is null and a.type_name ilike '%Quality Assurance%'))) quality
    from sav a left join callback_tags t on t.appointment_id = a.appointment_id
    where a.day between d1 and d2 and (a.crew in (select jsonb_object_keys(s->'shares')) or a.is_reservice)),
  base as (
    select r.*, o->>'crew' owner, (o->>'day')::date orig_day
    from appts r left join lateral (select case when r.quality then public.crew_callback_owner(r.customer_id, r.day, r.crew) end o) ow on true
    where r.crew in (select jsonb_object_keys(s->'shares')) or r.quality),
  rows_all as (
    -- the crew's own visits; a callback it runs for another crew's work costs it nothing
    select b.*, b.appointment_id id, b.crew row_crew, null::text owed_from, (b.quality and coalesce(b.owner, b.crew) = b.crew) charged_callback
    from base b where b.crew in (select jsonb_object_keys(s->'shares'))
    union all
    -- a callback on this crew's earlier work, run by someone else: the penalty lands here (Nathan 2026-12-14)
    select b.*, b.appointment_id || ':cb', b.owner, b.crew, b.quality
    from base b where b.quality and b.owner in (select jsonb_object_keys(s->'shares')) and b.owner <> b.crew),
  v as (
    select r.id, r.appointment_id, r.day, r.row_crew crew, r.owed_from, r.status, r.type_name, r.is_reservice, r.job_days, r.job_anchor, r.start_time,
      r.customer_name, r.address, r.city, r.status_text, r.raw->>'notes' tech_notes, r.anchor_day_n, r.anchor_last_day, r.subscription_id,
      greatest(round(coalesce(r.est_value, 0) / nullif(public.crew_day_target(r.row_crew, r.day), 0) * 100), 0)::int as points,
      -- another crew's time on site isn't this crew's hours
      case when r.owed_from is null then (select round(sum(g.minutes)) from job_site_visits g where g.fr_appointment_id = r.appointment_id) end as gps_minutes,
      r.cause, r.charged_callback, r.orig_day, r.tag_note,
      case when r.owed_from is null and r.owner is distinct from r.row_crew then r.owner end fix_for
    from rows_all r)
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'id', v.id, 'day', v.day, 'crew', v.crew, 'owed_from', v.owed_from, 'status', v.status, 'points', v.points,
      'reservice', v.is_reservice, 'charged', v.charged_callback, 'job_days', v.job_days,
      'day_n', case when v.job_anchor is not null then v.anchor_day_n end,
      'gps', v.gps_minutes,
      'type', case when v.crew = me then v.type_name end,
      'start', case when v.crew = me then v.start_time end,
      'customer', case when v.crew = me then v.customer_name end,
      'address', case when v.crew = me then concat_ws(', ', v.address, v.city) end,
      'cause', case when v.crew = me then v.cause end,
      'cause_note', case when v.crew = me and v.is_reservice then nullif(trim(v.tag_note), '') end,
      'orig_day', case when v.crew = me and v.is_reservice then v.orig_day end,
      'fix_for', case when v.crew = me and v.is_reservice then v.fix_for end,
      'lines', case when v.crew = me and not v.is_reservice then public.crew_visit_lines_for(v.appointment_id, v.subscription_id::text, v.type_name, v.job_anchor) end,
      'notes', case when v.crew = me then nullif(trim(v.tech_notes), '') end,
      'resched', case when v.status_text ilike 're-sched%' then true end,
      'last_day', case when v.job_anchor is null or v.day >= v.anchor_last_day then true end,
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
