-- Short-stop digest GPS check (Dec 17 2026, already applied live).
-- short_stops_gps: like short_stops, but checks the person's OWN truck(s) (trucks.usual_driver, or crew trucks) for a
-- parked GPS stop within 200 m of the customer overlapping the FR visit (+/-30 min), and says why when there is none:
-- match | not_parked | no_data | no_truck | no_location. Also reports any other Talent truck parked there.
-- short_stops_gps_prep + cron short-stops-gps-prep (5:40 PM ET weekdays): pulls today's Raven GPS for ALL active trucks
-- (the hourly sync only covers crew trucks), so pest/rep trucks are checked before the 6 PM email.
create or replace function public.short_stops_gps(p_day date)
returns table(tech text, crew text, customer text, address text, type_name text, time_in timestamp, fr_min numeric,
  gps_min numeric, gps_status text, gps_truck text, other_truck text, other_min numeric)
language sql stable security definer set search_path to 'public' as $$
  with s as (select (value->>'minutes')::numeric lim from sched_settings where key = 'short_stops'),
  a as (
    select a.appointment_id, a.tech_name, c.crew raw_crew, coalesce(c.crew, 'Other') crew, a.customer_name,
      concat_ws(', ', a.address, a.city) addr, a.type_name,
      public.fr_ts(a.raw->>'timeIn') tin, public.fr_ts(a.raw->>'timeOut') tout,
      round(extract(epoch from (public.fr_ts(a.raw->>'timeOut') - public.fr_ts(a.raw->>'timeIn'))) / 60, 0) m,
      coalesce(a.lat, g.lat) lat, coalesce(a.lng, g.lng) lng
    from sched_appts a left join sched_crews c on c.tech_name = a.tech_name
      left join gps_fr_appts g on g.appointment_id = a.appointment_id
    where a.day = p_day and a.status = 1),
  r as (
    select a.*,
      (a.tin at time zone 'America/New_York') - interval '30 minutes' w1,
      (coalesce(a.tout, a.tin) at time zone 'America/New_York') + interval '30 minutes' w2,
      array(select t.raven_id from trucks t where t.active and (t.usual_driver = a.tech_name
              or (a.raw_crew is not null and t.crew like a.raw_crew || ' (%'))) own
    from a, s where a.m >= 0 and a.m < s.lim),
  x as (
    select r.*,
      exists (select 1 from gps_truck_days d where d.raven_id = any(r.own) and d.day = p_day and d.points > 0) has_data,
      o.minutes own_min, o.raven_name own_truck, q.minutes oth_min, q.raven_name oth_truck
    from r
    left join lateral (select st.minutes, st.raven_name from gps_stops st
      where st.raven_id = any(r.own) and st.day = p_day and r.lat is not null
        and gps_dist_m(st.lat, st.lon, r.lat, r.lng) <= 200 and st.arrive < r.w2 and st.depart > r.w1
      order by st.minutes desc limit 1) o on true
    left join lateral (select st.minutes, st.raven_name from gps_stops st
      where not (st.raven_id = any(r.own)) and st.day = p_day and r.lat is not null
        and gps_dist_m(st.lat, st.lon, r.lat, r.lng) <= 200 and st.arrive < r.w2 and st.depart > r.w1
      order by st.minutes desc limit 1) q on true)
  select x.tech_name, x.crew, x.customer_name, x.addr, x.type_name, x.tin, x.m,
    round(x.own_min, 0),
    case when x.lat is null then 'no_location'
         when x.own_min is not null then 'match'
         when cardinality(x.own) = 0 then 'no_truck'
         when not x.has_data then 'no_data'
         else 'not_parked' end,
    x.own_truck, x.oth_truck, round(x.oth_min, 0)
  from x order by x.tech_name, x.tin
$$;
revoke all on function public.short_stops_gps(date) from public, anon, authenticated;

create or replace function public.short_stops_gps_prep() returns integer
language sql security definer set search_path to 'public' as $$
  select public.gps_sync_fire((now() at time zone 'America/New_York')::date, (now() at time zone 'America/New_York')::date, 4, 40)
$$;
revoke all on function public.short_stops_gps_prep() from public, anon, authenticated;
select cron.schedule('short-stops-gps-prep', '40 22 * * 1-5', 'select public.short_stops_gps_prep()');
