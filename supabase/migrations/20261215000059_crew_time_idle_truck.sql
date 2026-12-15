-- Nathan 2026-12-14: Sonic's box truck sat at a repair shop all day and showed as 6 h "parked elsewhere".
-- A crew's truck that does no jobs on a day when another of its trucks did is left out of that day.
create or replace function public.crew_time(p_crew text default null, p_from date default null, p_to date default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me text := public.crew_game_crew(p_crew);
  cfg jsonb := coalesce((select value from sched_settings where key = 'crew_time'), '{}'::jsonb);
  d1 date := coalesce(p_from, (date_trunc('month', (now() at time zone 'America/New_York')::date) - interval '1 month')::date);
  d2 date := coalesce(p_to, (now() at time zone 'America/New_York')::date);
  v_brk numeric := coalesce((cfg->>'break_minutes')::numeric, 30);
  v_out jsonb;
begin
  if me is null then raise exception 'You are not set up as a crew lead yet. Ask Nathan to add you.'; end if;
  with g as (select jsonb_object_keys(value->'shares') crew from sched_settings where key = 'crew_game'),
  tr as (select t.raven_id, t.name truck, g.crew from trucks t join g on t.crew = g.crew or t.crew like g.crew || ' (%'),
  st as (
    select tr.crew, tr.truck, s.raven_id, s.day, s.arrive, s.depart, s.lat, s.lon,
      extract(hour from s.arrive at time zone 'America/New_York') * 60 + extract(minute from s.arrive at time zone 'America/New_York') arr_m,
      extract(hour from s.depart at time zone 'America/New_York') * 60 + extract(minute from s.depart at time zone 'America/New_York') dep_m,
      row_number() over (partition by s.raven_id, s.day order by s.arrive) rn,
      row_number() over (partition by s.raven_id, s.day order by s.arrive desc) rn_desc
    from gps_stops s join tr on tr.raven_id = s.raven_id
    where s.day between d1 and d2),
  span as (
    select raven_id, day,
      max(case when rn = 1 then case when arr_m < 300 or (arrive at time zone 'America/New_York')::date < day then depart else arrive end end) t0,
      max(case when rn_desc = 1 then case when dep_m >= 1200 or (depart at time zone 'America/New_York')::date > day then arrive else depart end end) t1
    from st group by 1, 2),
  cls as (
    select st.*, sp.t0, sp.t1,
      greatest(0, extract(epoch from least(st.depart, sp.t1) - greatest(st.arrive, sp.t0)) / 60) in_min,
      j.address job_addr,
      (select p.kind || '|' || p.name from gps_places p
        where 2 * 6371000 * asin(sqrt(power(sin(radians(p.lat - st.lat) / 2), 2) + cos(radians(st.lat)) * cos(radians(p.lat)) * power(sin(radians(p.lon - st.lon) / 2), 2))) < p.radius_m
        order by p.kind = 'home' limit 1) place
    from st join span sp on sp.raven_id = st.raven_id and sp.day = st.day
    left join lateral (select j.address from job_site_visits j
      where j.raven_id = st.raven_id and j.arrive = st.arrive and not coalesce(j.parked_overnight, false) limit 1) j on true
    where sp.t1 > sp.t0),
  k0 as (
    select *, case when job_addr is not null then 'job' when split_part(place, '|', 1) in ('shop', 'approved') then 'approved' else 'other' end kind
    from cls where in_min > 0),
  k as (
    -- the day's break: the longest other stop starting 10:30-14:30
    select k0.*, case when kind = 'other' and arr_m between 630 and 870 and row_number() over (
        partition by raven_id, day, (kind = 'other' and arr_m between 630 and 870) order by in_min desc) = 1
      then least(in_min, v_brk) else 0 end break_min
    from k0),
  td as (
    select crew, truck, raven_id, day, max(t0) t0, max(t1) t1, extract(epoch from max(t1) - max(t0)) / 60 span,
      coalesce(sum(in_min) filter (where kind = 'job'), 0) job, coalesce(sum(in_min) filter (where kind = 'approved'), 0) appr,
      coalesce(sum(break_min), 0) brk, coalesce(sum(in_min) filter (where kind = 'other'), 0) - coalesce(sum(break_min), 0) other
    from k group by 1, 2, 3, 4),
  -- working truck-days: any job time, or a weekday with 2+ hours out when none of the crew's trucks did jobs that day
  -- (a second truck that sat at a repair shop or someone's errand is not crew time)
  wd as (select * from td where job > 0 or (extract(isodow from day) <= 5 and span >= 120
           and not exists (select 1 from td t2 where t2.crew = td.crew and t2.day = td.day and t2.job > 0))),
  onsite as (
    select fr_appointment_id, max(m) minutes from (
      select j.fr_appointment_id, j.raven_id, sum(j.minutes) m from job_site_visits j join tr on tr.raven_id = j.raven_id
      where tr.crew = me and j.day between d1 - 30 and d2 and not coalesce(j.parked_overnight, false) and j.fr_appointment_id is not null
      group by 1, 2) x group by 1)
  select jsonb_build_object(
    'crew', me, 'from', d1, 'to', d2,
    'rules', jsonb_build_object('break_minutes', v_brk, 'flag_minutes', coalesce((cfg->>'flag_minutes')::numeric, 20),
                                'day_onsite_hours', coalesce((cfg->>'day_onsite_hours')::numeric, 6.5)),
    -- every crew's day totals (minutes, summed over its trucks): for the leaderboard's "% on site"
    'days', (select coalesce(jsonb_agg(jsonb_build_object('day', day, 'crew', crew, 'trucks', n, 'span', round(span), 'job', round(job),
               'approved', round(appr), 'break', round(brk), 'other', round(other)) order by day, crew), '[]')
             from (select day, crew, count(*) n, sum(span) span, sum(job) job, sum(appr) appr, sum(brk) brk, sum(other) other from wd group by 1, 2) c),
    -- this crew only: each truck's day and its stops
    'trucks', (select coalesce(jsonb_agg(jsonb_build_object('day', w.day, 'truck', w.truck, 'start', to_char(w.t0 at time zone 'America/New_York', 'HH24:MI'),
               'end', to_char(w.t1 at time zone 'America/New_York', 'HH24:MI'), 'span', round(w.span), 'job', round(w.job), 'approved', round(w.appr),
               'break', round(w.brk), 'other', round(w.other),
               'stops', (select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
                   'start', to_char(greatest(k.arrive, k.t0) at time zone 'America/New_York', 'HH24:MI'),
                   'end', to_char(least(k.depart, k.t1) at time zone 'America/New_York', 'HH24:MI'),
                   'minutes', round(k.in_min), 'kind', case when k.break_min > 0 and k.in_min <= v_brk then 'break' else k.kind end,
                   'break', nullif(round(k.break_min), 0),
                   'label', case when k.kind = 'job' then k.job_addr else nullif(split_part(k.place, '|', 2), '') end,
                   'lat', case when k.kind = 'other' then round(k.lat::numeric, 5) end, 'lon', case when k.kind = 'other' then round(k.lon::numeric, 5) end))
                 order by k.arrive) from k where k.raven_id = w.raven_id and k.day = w.day)) order by w.day, w.truck), '[]')
             from wd w where w.crew = me),
    -- this crew's on-site minutes per FieldRoutes appointment (busiest truck), for on site vs expected
    'onsite', (select coalesce(jsonb_object_agg(fr_appointment_id, round(minutes)), '{}') from onsite))
  into v_out;
  return v_out;
end $$;
revoke execute on function public.crew_time(text, date, date) from public, anon;
grant execute on function public.crew_time(text, date, date) to authenticated;
