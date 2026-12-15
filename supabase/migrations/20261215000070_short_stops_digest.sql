-- Short-stop digest (Nathan 2026-12-15): "Any stop completed in under 15 min (for any service and any crew, pest tech, or
-- anyone) gets an automatic email to Lindsey, John and Ian to flag it." Nathan chose ONE digest at 6 PM ET on weekdays
-- (history Oct 1-Dec 14: ~14 such stops a day, up to 27), grouped by person, FieldRoutes minutes + GPS minutes when the
-- truck has a match (many under-1-minute FieldRoutes stops are check-in/out taps, GPS tells those apart).
-- Source: sched_appts (FieldRoutes copy, refreshed every 30 min) completed today with timeIn/timeOut. Read-only toward FR.
insert into public.sched_settings(key, value) values ('short_stops', jsonb_build_object(
  'minutes', 15,
  'to', jsonb_build_array('lindsey@talenttermite.com', 'johntessier@talenttermite.com', 'ian@talenttermite.com')))
on conflict (key) do nothing;

create table if not exists public.short_stop_digests (
  day date primary key, sent_at timestamptz not null default now(), stops int not null, result jsonb);
alter table public.short_stop_digests enable row level security;
create policy short_stop_digests_read on public.short_stop_digests for select using (public.my_role() in ('admin','manager','office'));

create or replace function public.short_stops(p_day date)
returns table(tech text, crew text, customer text, address text, type_name text, time_in timestamp, fr_min numeric, gps_min numeric)
language sql stable security definer set search_path = public as $$
  with s as (select (value->>'minutes')::numeric lim from sched_settings where key = 'short_stops'),
  a as (
    select a.appointment_id, a.tech_name, coalesce(c.crew, 'Other') crew, a.customer_name, concat_ws(', ', a.address, a.city) addr,
      a.type_name, public.fr_ts(a.raw->>'timeIn') tin,
      round(extract(epoch from (public.fr_ts(a.raw->>'timeOut') - public.fr_ts(a.raw->>'timeIn'))) / 60, 0) m
    from sched_appts a left join sched_crews c on c.tech_name = a.tech_name
    where a.day = p_day and a.status = 1)
  select a.tech_name, a.crew, a.customer_name, a.addr, a.type_name, a.tin, a.m,
    (select round(sum(v.minutes), 0) from job_site_visits v where v.fr_appointment_id = a.appointment_id
       and v.match_kind is distinct from 'later_day')
  from a, s where a.m >= 0 and a.m < s.lim
  order by a.tech_name, a.tin $$;
revoke execute on function public.short_stops(date) from public, anon, authenticated;

-- Fires the digest edge function (auth = the same x-sync-key the GPS sync uses).
create or replace function public.short_stops_fire(p_day date default null) returns bigint language sql security definer set search_path = public as $$
  select net.http_post(url := 'https://twfqqacjsthstlywiice.supabase.co/functions/v1/short-stops-digest',
    body := jsonb_build_object('day', coalesce(p_day, (now() at time zone 'America/New_York')::date)),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-sync-key', (select value from public.app_secrets where key = 'gps_sync')),
    timeout_milliseconds := 60000) $$;
revoke execute on function public.short_stops_fire(date) from public, anon, authenticated;

-- 6 PM ET weekdays = 23:00 UTC (EST). After daylight saving starts it lands at 7 PM EDT; fine (the FR copy refreshes to 7:30 PM).
select cron.schedule('short-stops-digest', '0 23 * * 1-5', $$select public.short_stops_fire()$$);
