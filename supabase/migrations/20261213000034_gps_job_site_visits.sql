-- GPS on-site hours per job (Nathan, 2026-12-12). Applied live 2026-12-13 as migrations
-- gps_probe_log, gps_backtest_tables, gps_match_views, job_site_visits, gps_sync_jobs, job_site_visits_overnight_rule.
-- This file is the consolidated final state. Read-only against Klashwerks (Raven Connected) and FieldRoutes.
-- No crew taps: on-site time comes from truck GPS (Nathan rule). Admin-only.

create table if not exists public.gps_probe_log (
  id bigserial primary key, created_at timestamptz not null default now(), kind text not null, payload jsonb
);
alter table public.gps_probe_log enable row level security;
revoke all on public.gps_probe_log from anon, authenticated;

-- Parked stops per truck-day (points within 120 m lasting 8+ min), written by edge function gps-sync.
create table if not exists public.gps_stops (
  id bigserial primary key,
  raven_id text not null, raven_name text, day date not null,
  arrive timestamptz not null, depart timestamptz not null, minutes numeric,
  lat double precision, lon double precision, n_points int,
  unique (raven_id, arrive)
);
-- FieldRoutes appointments with the customer's map point, written by gps-sync (fr_range).
create table if not exists public.gps_fr_appts (
  appointment_id text primary key, day date, customer_id text, lat double precision, lng double precision,
  address text, route_id text, tech_id text, tech_name text, serviced_by text, serviced_by_name text,
  type_id text, type_name text, status int, time_in text, time_out text, duration int, raw jsonb
);
create table if not exists public.gps_truck_days (
  raven_id text not null, day date not null, points int, stops int, synced_at timestamptz not null default now(),
  primary key (raven_id, day)
);
alter table public.gps_stops enable row level security;
alter table public.gps_fr_appts enable row level security;
alter table public.gps_truck_days enable row level security;
revoke all on public.gps_stops, public.gps_fr_appts from anon, authenticated;

create or replace function public.gps_dist_m(lat1 double precision, lon1 double precision, lat2 double precision, lon2 double precision)
returns double precision language sql immutable as $$
  select 6371000*sqrt(power(radians(lon2-lon1)*cos(radians((lat1+lat2)/2)),2)+power(radians(lat2-lat1),2)) $$;

-- Each stop matched to the nearest FieldRoutes appointment site within 200 m on the same ET day,
-- or else (multi-day jobs that FR schedules on day 1 only) a site with an appointment in the prior 14 days.
create or replace view public.gps_stop_match with (security_invoker=true) as
select s.*, m.appointment_id, m.customer_id, m.address, m.who, m.type_name, m.appt_day, m.dist_m,
  case when m.appointment_id is null then 'unmatched' when m.appt_day = s.day then 'same_day' else 'later_day' end as match_kind
from public.gps_stops s
left join lateral (
  select a.appointment_id, a.customer_id, a.address, coalesce(nullif(a.serviced_by_name,''), a.tech_name) who, a.type_name, a.day appt_day,
         public.gps_dist_m(s.lat, s.lon, a.lat, a.lng) dist_m
  from public.gps_fr_appts a
  where a.status >= 0 and a.lat is not null and a.day between s.day - 14 and s.day
    and public.gps_dist_m(s.lat, s.lon, a.lat, a.lng) <= 200
  order by (a.day = s.day) desc, public.gps_dist_m(s.lat, s.lon, a.lat, a.lng)
  limit 1
) m on true;
revoke all on public.gps_stop_match from anon, authenticated;

-- Trucks (Klashwerks "Ravens"). Crew trucks confirmed by Nathan 2026-12-12; rows seeded live from the Klashwerks truck list.
create table if not exists public.trucks (
  raven_id text primary key, name text not null, crew text, usual_driver text, active boolean not null default true,
  notes text, updated_at timestamptz not null default now()
);
alter table public.trucks enable row level security;
create policy trucks_admin_read on public.trucks for select using (public.my_role() = 'admin');
-- Crews: Vanguard = 16 F-150 TPN9873 + 19 Transit UGE4896; Sonic/D.C. = 19 Transit UCV8517; Foundation = F-350 + Wood Crew Box Truck.
-- Drivers: Burke Newmiller THA6622, Corey Mallard THA7006, Mike Lemley TJL8852, Dylan Wright TJL8853, Matt Thornton TPN9872,
-- Ricky Schmitt TJL8854, Tyler Jackson TBH3623, Bishop Pearce TBH3624, William Rodriguez SXB8523, Jared Creech TND2003.
-- 22 Maverick STK5333 inactive (no data since 2026-09-22).

create table if not exists public.job_site_visits (
  id bigserial primary key,
  day date not null,
  raven_id text not null references public.trucks(raven_id),
  truck text, crew text,
  fr_appointment_id text, fr_customer_id text, address text, fr_lead text, service_type text, appt_day date,
  match_kind text not null,            -- same_day | later_day (multi-day job, FR booked on an earlier day)
  arrive timestamptz not null, depart timestamptz not null, minutes numeric not null,
  distance_m numeric, fr_time_in timestamp, fr_time_out timestamp,
  parked_overnight boolean not null default false,
  created_at timestamptz not null default now(),
  unique (raven_id, arrive)
);
create index if not exists job_site_visits_day on public.job_site_visits(day);
create index if not exists job_site_visits_cust on public.job_site_visits(fr_customer_id);
alter table public.job_site_visits enable row level security;
create policy jsv_admin_read on public.job_site_visits for select using (public.my_role() = 'admin');

-- Rules (Dec 12 2026 backtest): visits clipped to 6 AM-7 PM ET. Overnight parking (stop touching midnight) is a driver's home or
-- the shop unless it is a crew truck left at a job site; kept only for crew trucks and flagged parked_overnight.
-- Later-day matches only count for crew trucks; pest and sales trucks only match same-day.
create or replace function public.refresh_job_site_visits(d1 date, d2 date) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  delete from job_site_visits where day between d1 and d2;
  insert into job_site_visits (day, raven_id, truck, crew, fr_appointment_id, fr_customer_id, address, fr_lead, service_type, appt_day,
    match_kind, arrive, depart, minutes, distance_m, fr_time_in, fr_time_out, parked_overnight)
  select x.day, x.raven_id, x.name, coalesce(x.crew, x.usual_driver), x.appointment_id, x.customer_id, x.address, x.who, x.type_name, x.appt_day,
    x.match_kind, x.a, x.d, round(extract(epoch from x.d - x.a)/60, 1), round(x.dist_m::numeric),
    case when x.time_in ~ '^\d{4}-' then x.time_in::timestamp end, case when x.time_out ~ '^\d{4}-' then x.time_out::timestamp end, x.overnight
  from (
    select m.*, t.name, t.crew, t.usual_driver, a.time_in, a.time_out,
      greatest(m.arrive, (m.day + time '06:00') at time zone 'America/New_York') a,
      least(m.depart, (m.day + time '19:00') at time zone 'America/New_York') d,
      ((m.arrive at time zone 'America/New_York')::time < time '00:15' or (m.depart at time zone 'America/New_York')::time > time '23:45') overnight
    from gps_stop_match m join trucks t on t.raven_id = m.raven_id
    left join gps_fr_appts a on a.appointment_id = m.appointment_id
    where m.day between d1 and d2 and m.match_kind <> 'unmatched'
  ) x
  where x.d > x.a + interval '5 minutes'
    and (x.crew is not null or (x.match_kind = 'same_day' and not x.overnight))
  on conflict (raven_id, arrive) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

insert into public.app_secrets(key, value) values ('gps_sync', encode(gen_random_bytes(24),'hex')) on conflict (key) do nothing;

create or replace function public.gps_post(body jsonb) returns bigint language sql security definer set search_path = public as $$
  select net.http_post(url := 'https://twfqqacjsthstlywiice.supabase.co/functions/v1/gps-sync', body := body,
    headers := jsonb_build_object('Content-Type','application/json','x-sync-key',(select value from public.app_secrets where key='gps_sync')),
    timeout_milliseconds := 400000) $$;

-- Queue truck-days not yet pulled in [d1,d2] (at most max_items), split over parallel calls. Klashwerks rate-limits (429).
create or replace function public.gps_sync_fire(d1 date, d2 date, workers int default 4, max_items int default 32) returns int
language plpgsql security definer set search_path = public as $$
declare n int := 0; w int; items jsonb;
begin
  for w in 0..workers-1 loop
    select jsonb_agg(jsonb_build_object('raven', q.raven_id, 'name', q.name, 'day', q.dy)) into items from (
      select t.raven_id, t.name, d::date::text dy, row_number() over (order by d, t.raven_id) rn
      from trucks t, generate_series(d1, d2, '1 day') d
      where t.active and not exists (select 1 from gps_truck_days g where g.raven_id = t.raven_id and g.day = d::date)
      order by d, t.raven_id limit max_items
    ) q where q.rn % workers = w;
    if items is not null then perform gps_post(jsonb_build_object('mode','raven_days','items',items)); n := n + jsonb_array_length(items); end if;
  end loop;
  return n;
end $$;

create or replace function public.gps_nightly() returns void language plpgsql security definer set search_path = public as $$
declare y date := (now() at time zone 'America/New_York')::date - 1;
begin
  perform gps_post(jsonb_build_object('mode','fr_range','from',(y-14)::text,'to',y::text));
  perform gps_sync_fire(y, y, 4, 40);
end $$;

create or replace function public.gps_backfill_step() returns void language plpgsql security definer set search_path = public as $$
declare n int;
begin
  n := gps_sync_fire('2026-06-15', (now() at time zone 'America/New_York')::date - 1, 4, 32);
  if n = 0 then
    perform refresh_job_site_visits('2026-06-15', (now() at time zone 'America/New_York')::date - 1);
    perform cron.unschedule('gps-backfill');
  end if;
end $$;

revoke all on function public.refresh_job_site_visits(date,date), public.gps_post(jsonb), public.gps_sync_fire(date,date,int,int),
  public.gps_nightly(), public.gps_backfill_step() from public, anon, authenticated;

-- Schedules (UTC): 10:00 = 5 AM EST pull; 10:25 rebuild last 15 days (picks up multi-day jobs); backfill every 4 min until done.
-- select cron.schedule('gps-nightly', '0 10 * * *', $$select public.gps_nightly()$$);
-- select cron.schedule('gps-visits-nightly', '25 10 * * *', $$select public.refresh_job_site_visits(((now() at time zone 'America/New_York')::date - 15), ((now() at time zone 'America/New_York')::date - 1))$$);
-- select cron.schedule('gps-backfill', '*/4 * * * *', $$select public.gps_backfill_step()$$);

-- 2026-12-13 fixes (applied live as job_site_visits_zero_dates + gps_excluded_places):
-- * FieldRoutes sends "0000-00-00 00:00:00" for missing check-in/out -> gps_fr_ts() returns null for those.
-- * Talent's own shop has FR pest appointments, so shop parking matched as "job time" -> gps_places excludes it (250 m).
create or replace function public.gps_fr_ts(v text) returns timestamp language sql immutable as $$
  select case when v ~ '^[12]\d{3}-\d{2}-\d{2}' and v !~ '^\d{4}-00' and v !~ '-00 ' then v::timestamp end $$;
create table if not exists public.gps_places (
  id bigserial primary key, name text not null, kind text not null default 'shop', lat double precision not null, lon double precision not null,
  radius_m int not null default 250
);
alter table public.gps_places enable row level security;
create policy gps_places_admin_read on public.gps_places for select using (public.my_role() = 'admin');
-- seeded live: 'Talent shop, 515 Central Dr' at 36.824843, -76.054817
create index if not exists gps_fr_appts_day on public.gps_fr_appts(day);
-- refresh_job_site_visits(): uses gps_fr_ts(time_in/out) and adds
--   and not exists (select 1 from gps_places p where gps_dist_m(m.lat, m.lon, p.lat, p.lon) <= p.radius_m)
-- to the inner where clause (see live function for the full body).
