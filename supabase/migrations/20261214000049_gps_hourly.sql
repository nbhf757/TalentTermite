-- Near-live truck time (Nathan 2026-12-14 "do it then please"): pull TODAY's GPS for the crew trucks every hour on
-- workdays, load today's FieldRoutes appointments, then rebuild today's job matches. Runs in Supabase (pg_cron +
-- the gps-sync edge function); no Claude involved. Nightly runs still redo yesterday in full.

-- A truck-day pulled during the day is not final: only skip days synced after the day ended (ET).
create or replace function public.gps_sync_fire(d1 date, d2 date, workers integer default 4, max_items integer default 32)
returns integer language plpgsql security definer set search_path = public as $function$
declare n int := 0; w int; items jsonb;
begin
  for w in 0..workers-1 loop
    select jsonb_agg(jsonb_build_object('raven', q.raven_id, 'name', q.name, 'day', q.dy)) into items from (
      select t.raven_id, t.name, d::date::text dy, row_number() over (order by d, t.raven_id) rn
      from trucks t, generate_series(d1, d2, '1 day') d
      where t.active and not exists (select 1 from gps_truck_days g where g.raven_id = t.raven_id and g.day = d::date
                                       and g.synced_at >= ((d::date + 1)::timestamp at time zone 'America/New_York'))
      order by d, t.raven_id limit max_items
    ) q where q.rn % workers = w;
    if items is not null then perform gps_post(jsonb_build_object('mode','raven_days','items',items)); n := n + jsonb_array_length(items); end if;
  end loop;
  return n;
end $function$;

-- Hourly: today's FieldRoutes appointments + today's GPS for trucks that belong to a crew in the game (2 calls in parallel).
create or replace function public.gps_hourly() returns integer
language plpgsql security definer set search_path = public as $function$
declare d date := (now() at time zone 'America/New_York')::date; items jsonb; n int := 0; w int;
begin
  perform gps_post(jsonb_build_object('mode', 'fr_range', 'from', d::text, 'to', d::text));
  for w in 0..1 loop
    select jsonb_agg(jsonb_build_object('raven', q.raven_id, 'name', q.name, 'day', d::text)) into items from (
      select t.raven_id, t.name, row_number() over (order by t.raven_id) rn
      from trucks t join (select jsonb_object_keys(value->'shares') crew from sched_settings where key = 'crew_game') g
        on t.crew = g.crew or t.crew like g.crew || ' (%'
      where t.active) q where q.rn % 2 = w;
    if items is not null then perform gps_post(jsonb_build_object('mode', 'raven_days', 'items', items)); n := n + jsonb_array_length(items); end if;
  end loop;
  return n;
end $function$;
revoke execute on function public.gps_hourly() from public, anon, authenticated;

-- Weekdays 7 AM-6 PM ET (cron runs in UTC; 12-23 UTC covers EST and EDT). Matches rebuild 12 minutes after each pull.
select cron.schedule('gps-hourly', '0 12-23 * * 1-5', 'select public.gps_hourly()');
select cron.schedule('gps-visits-hourly', '12 12-23 * * 1-5',
  $$select public.refresh_job_site_visits((now() at time zone 'America/New_York')::date, (now() at time zone 'America/New_York')::date)$$);
