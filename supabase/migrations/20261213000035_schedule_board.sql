-- Schedule gap board + callback tagging (Nathan 2026-12-13). Applied live 2026-12-13 via MCP (same statements).
-- READ-ONLY toward FieldRoutes: edge function schedule-sync copies appointments, subscriptions, customers; Open-Meteo for weather.
create table if not exists public.sched_log (id bigserial primary key, at timestamptz default now(), kind text, payload jsonb);
alter table public.sched_log enable row level security;
insert into public.app_secrets(key, value) values ('sched_sync', encode(gen_random_bytes(24),'hex')) on conflict (key) do nothing;

create table if not exists public.sched_appts (
  appointment_id text primary key, day date, status int, status_text text, customer_id text, customer_name text, address text, city text,
  lat double precision, lng double precision, route_id text, tech_id text, tech_name text, type_id text, type_name text, is_initial boolean,
  subscription_id text, ticket_id text, duration int, start_time text, end_time text, reservice_reason_id text, cancellation_reason_id text,
  date_cancelled timestamp, date_added timestamp, date_updated timestamp, raw jsonb, synced_at timestamptz default now());
create index if not exists sched_appts_day on public.sched_appts(day);
create table if not exists public.sched_subs (subscription_id text primary key, customer_id text, service_id text, active boolean, frequency int,
  date_added timestamp, raw jsonb, synced_at timestamptz default now());
create table if not exists public.sched_customers (customer_id text primary key, name text, address text, city text, lat double precision, lng double precision, phone text, email text, synced_at timestamptz default now());
create table if not exists public.sched_weather (day date primary key, precip_prob int, precip_in numeric, wind_mph numeric, code int, synced_at timestamptz default now());
create table if not exists public.sched_crews (tech_name text primary key, crew text not null, kind text not null default 'crew');
insert into public.sched_crews(tech_name, crew, kind) values
 ('Nelson Clement','Sonic','crew'),('William Silva','Will''s Crew','crew'),('Kyle Wagoner','Wood crew','crew'),('Burke Newmiller','Burke (floater)','crew'),
 ('Ian Shiner','Ian','crew'),('Mike Lemley','Pest','pest'),('Dylan Wright','Pest','pest'),('Corey Mallard','Pest','pest'),('Dakota Rench','Pest','pest'),('Matt Thornton','Pest','pest'),
 ('William Rodriguez','WDI','wdi'),('Cody Weagly','WDI','wdi'),('Artie Arredondo','WDI','wdi'),('Chuck Roach','WDI','wdi')
on conflict do nothing;
create table if not exists public.callback_tags (appointment_id text primary key, cause text not null, note text, tagged_by uuid default auth.uid(), tagged_at timestamptz default now());
create table if not exists public.sched_settings (key text primary key, value jsonb);
insert into public.sched_settings values ('goal', '{"month_goal":567000,"daily_goal":29845}') on conflict do nothing;
do $$ declare t text; begin
  foreach t in array array['sched_appts','sched_subs','sched_customers','sched_weather','sched_crews','callback_tags','sched_settings'] loop
    execute format('alter table public.%I enable row level security', t);
  end loop; end $$;
create policy sched_appts_read on public.sched_appts for select using (public.my_role() in ('admin','manager','office'));
create policy sched_subs_read on public.sched_subs for select using (public.my_role() in ('admin','manager','office'));
create policy sched_customers_read on public.sched_customers for select using (public.my_role() in ('admin','manager','office'));
create policy sched_weather_read on public.sched_weather for select using (public.my_role() in ('admin','manager','office'));
create policy sched_crews_read on public.sched_crews for select using (public.my_role() in ('admin','manager','office'));
create policy sched_crews_admin on public.sched_crews for all using (public.my_role() = 'admin') with check (public.my_role() = 'admin');
create policy sched_settings_read on public.sched_settings for select using (public.my_role() in ('admin','manager','office'));
create policy callback_tags_rw on public.callback_tags for all using (public.my_role() in ('admin','manager','office')) with check (public.my_role() in ('admin','manager','office'));

-- Estimated value of each appointment. FieldRoutes bills a one-time job on its initial visit:
-- initial visit = contractValue (after discount), else initialServiceTotal; later visit of a recurring plan = recurringCharge;
-- reservices, follow-ups and extra days of a multi-day job = $0.
create or replace view public.sched_appt_value with (security_invoker = true) as
select a.*, coalesce(c.crew, 'Other') as crew, coalesce(c.kind, 'other') as crew_kind,
  (a.type_name ilike 'Reservice%') as is_reservice,
  case when a.type_name ilike 'Reservice%' then 0
       when s.subscription_id is null then 0
       when a.appointment_id = s.raw->>'initialAppointmentID' then coalesce(nullif(nullif(s.raw->>'contractValue','')::numeric,0), nullif(nullif(s.raw->>'initialServiceTotal','')::numeric,0), 0)
       when s.frequency <> 0 then coalesce(nullif(s.raw->>'recurringCharge','')::numeric, 0)
       else 0 end as est_value,
  s.raw->>'serviceType' as service_type
from public.sched_appts a
left join public.sched_subs s on s.subscription_id = a.subscription_id
left join public.sched_crews c on c.tech_name = a.tech_name;

create or replace view public.sched_day_board with (security_invoker = true) as
select day, crew, crew_kind,
  count(*) filter (where status >= 0) as appts,
  count(*) filter (where status = -2) as cancelled,
  round(sum(est_value) filter (where status >= 0)) as booked_value,
  round(sum(est_value) filter (where status = -2)) as cancelled_value,
  sum(coalesce(duration,0)) filter (where status >= 0) as booked_minutes,
  count(*) filter (where status >= 0 and is_reservice) as reservices,
  round(avg(lat) filter (where status >= 0 and lat is not null)::numeric, 5) as center_lat,
  round(avg(lng) filter (where status >= 0 and lng is not null)::numeric, 5) as center_lng
from public.sched_appt_value group by 1,2,3;

-- Fill list: sold one-time work (last 120 days) with no live appointment: never booked, initial visit cancelled, or no-show.
create or replace view public.sched_fill_list with (security_invoker = true) as
select s.subscription_id, s.customer_id, c.name as customer_name, c.address, c.city, c.lat, c.lng, c.phone,
  s.raw->>'serviceType' as service_type, s.raw->>'initialStatusText' as why,
  coalesce(nullif(nullif(s.raw->>'contractValue','')::numeric,0), nullif(s.raw->>'initialServiceTotal','')::numeric, 0) as value,
  s.date_added::date as sold_on
from public.sched_subs s left join public.sched_customers c on c.customer_id = s.customer_id
where s.frequency = 0 and s.active and s.date_added >= now() - interval '120 days'
  and s.raw->>'initialStatusText' in ('No Appointment','Cancelled','No Show','Rescheduled')
  and coalesce(nullif(nullif(s.raw->>'contractValue','')::numeric,0), nullif(s.raw->>'initialServiceTotal','')::numeric, 0) >= 200
  and not exists (select 1 from public.sched_appts a where a.customer_id = s.customer_id and a.status = 0 and a.day >= current_date);

-- Callbacks: completed reservice visits with their root-cause tag.
create or replace view public.callback_list with (security_invoker = true) as
select a.appointment_id, a.day, a.type_name, a.tech_name, coalesce(c.crew,'Other') as crew, a.customer_id, a.customer_name, a.address, a.city,
  a.raw->>'appointmentNotes' as notes, t.cause, t.note as tag_note, t.tagged_at
from public.sched_appts a left join public.sched_crews c on c.tech_name = a.tech_name
left join public.callback_tags t on t.appointment_id = a.appointment_id
where a.type_name ilike 'Reservice%' and a.status = 1;

-- Sync calls (service only) and crons: appointments every 30 min 6:00-19:30 ET weekdays (today-10 .. +30); sold work + weather nightly.
create or replace function public.sched_call(body jsonb) returns bigint language sql security definer set search_path=public as $$
  select net.http_post(url := 'https://twfqqacjsthstlywiice.supabase.co/functions/v1/schedule-sync', body := body,
    headers := jsonb_build_object('Content-Type','application/json','x-sync-key',(select value from public.app_secrets where key='sched_sync')),
    timeout_milliseconds := 150000) $$;
create or replace function public.sched_sync_appts() returns void language sql security definer set search_path = public as $$
  select public.sched_call(jsonb_build_object('mode','appts','from',((now() at time zone 'America/New_York')::date - 10)::text,'to',((now() at time zone 'America/New_York')::date + 30)::text)); $$;
create or replace function public.sched_sync_nightly() returns void language sql security definer set search_path = public as $$
  select public.sched_call(jsonb_build_object('mode','pool','since',((now() at time zone 'America/New_York')::date - 120)::text));
  select public.sched_call('{"mode":"weather"}'::jsonb); $$;
revoke execute on function public.sched_call(jsonb), public.sched_sync_appts(), public.sched_sync_nightly() from public, anon, authenticated;
select cron.schedule('sched-appts', '*/30 11-23,0 * * 1-5', $$select public.sched_sync_appts()$$);
select cron.schedule('sched-nightly', '40 9 * * *', $$select public.sched_sync_nightly()$$);
