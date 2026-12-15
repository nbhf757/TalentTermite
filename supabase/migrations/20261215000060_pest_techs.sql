-- Pest tech screens (Nathan 2026-12-15, plan doc https://claude.ai/artifact/CAxKLnZXoxReeUJyTxq59Z).
-- FieldRoutes stays the pest tech's work app (route, service record, VDACS chemical log, payments). The Talent app adds:
--   1. "I saw something": at a stop the tech pops the crawl door or attic hatch, taps what they saw, adds a photo, sends.
--      The lead goes to the office (email) and shows under Sales > Tech leads, tracked new -> booked -> sold / no sale.
--   2. A pest scoreboard from FieldRoutes + truck GPS, no extra taps: stops done vs routed, follow-ups traced back to the
--      tech who did the last service, Sentricon checks done, leads sent and sold, and revenue per hour.
-- Who sees what (Nathan 2026-12-15): every pest tech has a login. The pest lead (Mike Lemley) and admin/manager/office see
-- every tech in full. Other techs see their own numbers and only their RANK against the others (no one else's numbers).
-- Dollars are shown to techs only if pest_game.techs_see_dollars is true (off: same rule as the crew game).
-- READ-ONLY toward FieldRoutes. Data: sched_appt_value (schedule-sync copy, from 2026-11-30), gps_fr_appts (history),
-- gps_stops + trucks (GPS day length).

alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in ('rep','manager','office','admin','crew','pest'));

-- Which FieldRoutes technician each pest login is (name as FieldRoutes spells it), and who the pest lead is.
create table if not exists public.pest_techs (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  tech_name text not null unique,
  is_lead boolean not null default false,
  added_at timestamptz not null default now()
);
alter table public.pest_techs enable row level security;
create policy pest_techs_admin on public.pest_techs for all using (public.my_role() = 'admin') with check (public.my_role() = 'admin');
create policy pest_techs_read on public.pest_techs for select using (user_id = auth.uid() or public.my_role() in ('admin','manager','office'));

-- Dominic Robinson runs a pest route (about 13 stops a day since late Nov) but was not in the crew map yet.
insert into public.sched_crews(tech_name, crew, kind) values ('Dominic Robinson', 'Pest', 'pest') on conflict do nothing;

insert into public.sched_settings(key, value) values ('pest_game', jsonb_build_object(
  'alert_to', jsonb_build_array('lindsey@talenttermite.com', 'ian@talenttermite.com'),  -- who gets the "tech saw something" email
  'techs_see_dollars', false,
  'fr_hours_pad', 0.75,          -- hours added to FieldRoutes first check-in .. last check-out when a tech has no GPS that day (drive out and back)
  'followup_lookback_days', 90,  -- a follow-up counts against the tech who did that customer's last regular service in this window
  'followup_types', jsonb_build_array('Pest Follow Up', 'Pest Retreatment'),
  'sentricon_types', jsonb_build_array('Sentricon - Check Bait', 'Sentricon Monitoring', 'Sentricon Renewal Check In')))
on conflict (key) do nothing;

-- What the tech saw. findings are keys from the app's prompt list (lib/pest.ts FINDINGS).
create table if not exists public.pest_leads (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  by_user uuid not null default auth.uid() references public.profiles(id),
  tech_name text,
  appointment_id text,
  fr_customer_id text,
  customer_name text,
  address text,
  spots text[] not null default '{}',     -- crawl, attic, outside
  findings text[] not null default '{}',
  note text,
  photos text[] not null default '{}',    -- storage paths in bucket pest-leads
  status text not null default 'new' check (status in ('new', 'booked', 'sold', 'no_sale')),
  sold_amount numeric,
  office_note text,
  status_by uuid references public.profiles(id),
  status_at timestamptz,
  alert jsonb                             -- result of the office email
);
-- The tech's name comes from their login, never from the phone.
create or replace function public.pest_leads_stamp() returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.tech_name := coalesce((select tech_name from pest_techs where user_id = auth.uid()), new.tech_name);
  new.status := 'new'; new.status_by := null; new.status_at := null; new.sold_amount := null; new.alert := null;
  return new;
end $$;
create trigger pest_leads_stamp before insert on public.pest_leads for each row execute function public.pest_leads_stamp();
create index if not exists pest_leads_created on public.pest_leads(created_at desc);
alter table public.pest_leads enable row level security;
-- A pest tech adds leads as themselves and sees their own; the office, managers and admins see and update all.
create policy pest_leads_insert on public.pest_leads for insert
  with check (by_user = auth.uid() and public.my_role() is not null);
create policy pest_leads_read on public.pest_leads for select
  using (by_user = auth.uid() or public.my_role() in ('admin','manager','office') or exists (select 1 from public.pest_techs t where t.user_id = auth.uid() and t.is_lead));
create policy pest_leads_office on public.pest_leads for update
  using (public.my_role() in ('admin','manager','office')) with check (public.my_role() in ('admin','manager','office'));

-- Photos: private bucket, each user uploads under their own folder; the office and the pest lead can view all.
insert into storage.buckets(id, name, public) values ('pest-leads', 'pest-leads', false) on conflict (id) do nothing;
create policy pest_lead_photos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'pest-leads' and (storage.foldername(name))[1] = auth.uid()::text);
create policy pest_lead_photos_read on storage.objects for select to authenticated
  using (bucket_id = 'pest-leads' and ((storage.foldername(name))[1] = auth.uid()::text
    or public.my_role() in ('admin','manager','office')
    or exists (select 1 from public.pest_techs t where t.user_id = auth.uid() and t.is_lead)));

-- FieldRoutes date-times: '0000-00-00 00:00:00' and blanks mean "not yet".
create or replace function public.fr_ts(t text) returns timestamp language sql immutable as $$
  select case when t ~ '^[12][0-9]{3}-[0-9]{2}-[0-9]{2} [0-9]{2}:[0-9]{2}' then t::timestamp end $$;

-- The signed-in pest tech: their FieldRoutes name and whether they are the lead. Null for everyone else.
create or replace function public.my_pest_tech() returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('tech', tech_name, 'lead', is_lead) from pest_techs where user_id = auth.uid() $$;
revoke execute on function public.my_pest_tech() from public, anon;
grant execute on function public.my_pest_tech() to authenticated;

-- Whose route the caller may open: their own; the lead and the office may pass any pest tech.
create or replace function public.pest_tech_for(p_tech text) returns text language plpgsql stable security definer set search_path = public as $$
declare me pest_techs;
begin
  select * into me from pest_techs where user_id = auth.uid();
  if public.my_role() in ('admin','manager','office') or coalesce(me.is_lead, false) then
    return coalesce(p_tech, me.tech_name);
  end if;
  return me.tech_name;
end $$;
revoke execute on function public.pest_tech_for(text) from public, anon;
grant execute on function public.pest_tech_for(text) to authenticated;

-- Today's stops for a tech (FieldRoutes copy, refreshed every 30 min on weekdays), with whether to show the
-- crawl/attic prompt (homes, not commercial accounts) and the leads already sent from that stop. No dollars.
create or replace function public.pest_today(p_tech text default null, p_day date default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  t text := public.pest_tech_for(p_tech);
  d date := coalesce(p_day, (now() at time zone 'America/New_York')::date);
begin
  if t is null then raise exception 'You are not set up as a pest tech yet. Ask Nathan to add you.'; end if;
  return jsonb_build_object('tech', t, 'day', d,
    'techs', (select coalesce(jsonb_agg(c.tech_name order by c.tech_name), '[]') from sched_crews c where c.kind = 'pest'),
    'stops', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'id', a.appointment_id, 'customer_id', a.customer_id, 'customer', a.customer_name,
        'address', concat_ws(', ', a.address, a.city), 'type', a.type_name, 'status', a.status, 'start', a.start_time,
        'done_at', public.fr_ts(a.raw->>'timeOut'),
        'prompt', a.type_name !~* '^Commercial',
        'leads', (select count(*) from pest_leads l where l.appointment_id = a.appointment_id)))
        order by (a.status = 1), public.fr_ts(a.raw->>'timeOut') desc nulls last, a.start_time), '[]')
      from sched_appts a
      where a.tech_name = t and a.day = d and a.status in (0, 1)),
    'recent', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'at', l.created_at, 'customer', l.customer_name,
        'findings', l.findings, 'status', l.status) order by l.created_at desc), '[]')
      from (select * from pest_leads where tech_name = t order by created_at desc limit 10) l));
end $$;
revoke execute on function public.pest_today(text, date) from public, anon;
grant execute on function public.pest_today(text, date) to authenticated;

-- Per tech-day: hours on the clock (GPS truck day when there is one, else FieldRoutes check-in span + pad) and
-- revenue of completed visits. A recurring plan visit is worth the plan's yearly value / visits a year
-- (annualRecurringValue / annualRecurringServices): recurringCharge is the BILLING amount (monthly for Talent Plus,
-- yearly for some commercial weeklies), not the visit's value. A plan's first visit is its initial charge
-- (initialServiceTotal), not the whole contract. One-time work uses sched_appt_value (ticket). Follow-ups are $0.
create or replace function public.pest_tech_days(d1 date, d2 date)
returns table(tech text, day date, routed int, done int, revenue numeric, hours numeric, hours_src text)
language sql stable security definer set search_path = public as $$
  with s as (select value from sched_settings where key = 'pest_game'),
  ap as (
    select v.tech_name as tech, v.day, v.status,
      case when v.is_reservice then 0
           when sb.frequency > 0 then coalesce(
             case when v.appointment_id = sb.raw->>'initialAppointmentID' then nullif(nullif(sb.raw->>'initialServiceTotal', '')::numeric, 0) end,
             case when nullif(sb.raw->>'annualRecurringServices', '')::numeric > 0
               then coalesce(nullif(sb.raw->>'annualRecurringValue', '')::numeric, 0) / (sb.raw->>'annualRecurringServices')::numeric end,
             v.est_value, 0)
           else coalesce(v.est_value, 0) end as est_value,
      public.fr_ts(v.raw->>'timeIn') as tin, public.fr_ts(v.raw->>'timeOut') as tout
    from sched_appt_value v left join sched_subs sb on sb.subscription_id = v.subscription_id where v.crew_kind = 'pest' and v.day between d1 and d2 and v.status in (0, 1)),
  fr as (
    select tech, day, count(*)::int routed, count(*) filter (where status = 1)::int done,
      coalesce(sum(est_value) filter (where status = 1), 0) revenue,
      extract(epoch from (max(tout) - min(tin))) / 3600.0 as fr_span
    from ap group by 1, 2),
  g as (
    select t.usual_driver as tech, st.day, extract(epoch from (max(st.arrive) - min(st.depart))) / 3600.0 as gps_span, count(*) n
    from gps_stops st join trucks t on t.raven_id = st.raven_id
    where st.day between d1 and d2 and t.usual_driver in (select tech_name from sched_crews where kind = 'pest')
    group by 1, 2)
  select fr.tech, fr.day, fr.routed, fr.done, round(fr.revenue, 2),
    round(case when g.n >= 3 and g.gps_span between 2 and 14 then g.gps_span
               when fr.fr_span > 0 then fr.fr_span + coalesce((select (value->>'fr_hours_pad')::numeric from s), 0.75) end, 2),
    case when g.n >= 3 and g.gps_span between 2 and 14 then 'gps' when fr.fr_span > 0 then 'fr' end
  from fr left join g on g.tech = fr.tech and g.day = fr.day $$;
revoke execute on function public.pest_tech_days(date, date) from public, anon, authenticated;

-- Follow-ups in the window, each charged to the tech who did that customer's last regular service before it
-- (FieldRoutes history in gps_fr_appts plus the live copy), within followup_lookback_days.
create or replace function public.pest_followups(d1 date, d2 date)
returns table(appointment_id text, day date, customer_id text, sent_tech text, owner_tech text)
language sql stable security definer set search_path = public as $$
  with s as (select value from sched_settings where key = 'pest_game'),
  ft as (select jsonb_array_elements_text(value->'followup_types') t from s),
  hist as (
    select appointment_id::text, day, customer_id::text, coalesce(serviced_by_name, tech_name) tech, type_name
    from gps_fr_appts where status = 1
    union
    select appointment_id, day, customer_id, tech_name, type_name from sched_appts where status = 1),
  f as (select * from hist where day between d1 and d2 and type_name in (select t from ft))
  select f.appointment_id, f.day, f.customer_id, f.tech,
    (select h.tech from hist h where h.customer_id = f.customer_id and h.day < f.day
       and h.day >= f.day - coalesce((select (value->>'followup_lookback_days')::int from s), 90)
       and h.type_name not in (select t from ft) and h.tech in (select tech_name from sched_crews where kind = 'pest')
     order by h.day desc limit 1)
  from f $$;
revoke execute on function public.pest_followups(date, date) from public, anon, authenticated;

-- The scoreboard for a date range. Full numbers for the lead and the office; for other techs, their own row in full and
-- everyone else as name + ranks only.
create or replace function public.pest_scoreboard(p_from date default null, p_to date default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me pest_techs;
  full_view boolean;
  dollars boolean;
  today date := (now() at time zone 'America/New_York')::date;
  d1 date := coalesce(p_from, date_trunc('month', today)::date);
  d2 date := least(coalesce(p_to, today), today);
  st jsonb := (select value from sched_settings where key = 'pest_game');
  rows jsonb;
begin
  select * into me from pest_techs where user_id = auth.uid();
  full_view := public.my_role() in ('admin','manager','office') or coalesce(me.is_lead, false);
  if not full_view and me.tech_name is null then raise exception 'You are not set up as a pest tech yet. Ask Nathan to add you.'; end if;
  dollars := full_view or coalesce((st->>'techs_see_dollars')::boolean, false);
  with techs as (select tech_name tech from sched_crews where kind = 'pest'),
  td as (select * from public.pest_tech_days(d1, d2)),
  -- routed counts only days that have happened (today included: stops not done yet show as to-go)
  agg as (
    select t.tech, coalesce(sum(td.routed), 0)::int routed, coalesce(sum(td.done), 0)::int done,
      count(td.day) filter (where td.done > 0)::int days, coalesce(sum(td.revenue), 0) revenue,
      coalesce(sum(td.hours) filter (where td.done > 0 and td.day < today), 0) hours,
      coalesce(sum(td.revenue) filter (where td.done > 0 and td.day < today), 0) rev_for_rate,
      count(*) filter (where td.hours_src = 'gps')::int gps_days
    from techs t left join td on td.tech = t.tech group by t.tech),
  fu as (select owner_tech tech, count(*)::int n from public.pest_followups(d1, d2) where owner_tech is not null group by 1),
  sen as (
    select a.tech_name tech, count(*)::int routed, count(*) filter (where a.status = 1)::int done
    from sched_appts a where a.day between d1 and d2 and a.status in (0, 1)
      and a.type_name in (select jsonb_array_elements_text(st->'sentricon_types')) group by 1),
  ld as (
    select tech_name tech, count(*)::int sent, count(*) filter (where status = 'sold')::int sold,
      coalesce(sum(sold_amount) filter (where status = 'sold'), 0) sold_amount
    from pest_leads where (created_at at time zone 'America/New_York')::date between d1 and d2 group by 1),
  r as (
    select a.tech, a.routed, a.done, a.days, a.revenue, a.gps_days,
      round(a.hours, 1) hours,
      case when a.hours >= 4 then round(a.rev_for_rate / a.hours) end per_hour,
      coalesce(fu.n, 0) followups,
      case when a.done > 0 then round(100.0 * coalesce(fu.n, 0) / a.done, 1) end followup_pct,
      coalesce(sen.routed, 0) sen_routed, coalesce(sen.done, 0) sen_done,
      coalesce(ld.sent, 0) leads, coalesce(ld.sold, 0) leads_sold, coalesce(ld.sold_amount, 0) leads_sold_amount,
      case when a.days > 0 then round(a.done::numeric / a.days, 1) end stops_per_day
    from agg a left join fu on fu.tech = a.tech left join sen on sen.tech = a.tech left join ld on ld.tech = a.tech
    where a.routed > 0 or coalesce(ld.sent, 0) > 0),
  ranked as (
    select r.*, count(*) over () n,
      rank() over (order by per_hour desc nulls last) rank_per_hour,
      rank() over (order by stops_per_day desc nulls last) rank_stops,
      rank() over (order by followup_pct asc nulls last) rank_followups,
      rank() over (order by leads desc) rank_leads
    from r)
  select coalesce(jsonb_agg(case
      when full_view or x.tech = me.tech_name then jsonb_strip_nulls(jsonb_build_object(
        'tech', x.tech, 'me', x.tech = me.tech_name, 'routed', x.routed, 'done', x.done, 'days', x.days,
        'stops_per_day', x.stops_per_day, 'followups', x.followups, 'followup_pct', x.followup_pct,
        'sen_routed', x.sen_routed, 'sen_done', x.sen_done, 'leads', x.leads, 'leads_sold', x.leads_sold,
        'hours', x.hours, 'gps_days', x.gps_days,
        'revenue', case when dollars then x.revenue end, 'per_hour', case when dollars then x.per_hour end,
        'leads_sold_amount', case when dollars then x.leads_sold_amount end,
        'rank_per_hour', x.rank_per_hour, 'rank_stops', x.rank_stops, 'rank_followups', x.rank_followups, 'rank_leads', x.rank_leads, 'of', x.n))
      else jsonb_build_object('tech', x.tech, 'rank_per_hour', x.rank_per_hour, 'rank_stops', x.rank_stops,
        'rank_followups', x.rank_followups, 'rank_leads', x.rank_leads, 'of', x.n) end
    order by x.rank_per_hour, x.tech), '[]') into rows
  from ranked x;
  return jsonb_build_object('from', d1, 'to', d2, 'today', today, 'full', full_view, 'dollars', dollars, 'me', me.tech_name, 'rows', rows);
end $$;
revoke execute on function public.pest_scoreboard(date, date) from public, anon;
grant execute on function public.pest_scoreboard(date, date) to authenticated;
