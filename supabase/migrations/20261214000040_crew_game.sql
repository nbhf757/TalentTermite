-- Crew lead game (Nathan 2026-12-14): each crew lead sees their own upcoming days and how close they are to finishing
-- the day's scheduled work, as POINTS, never dollars. Callbacks cost points, streaks count days the crew finished its day.
-- READ-ONLY toward FieldRoutes. Data: sched_appt_value (schedule-sync copy), job_site_visits (GPS), callback_tags (office).
--
-- Points: 100 points = the crew's daily goal (Nathan 2026-12-14): company monthly goal x crew share / workdays in the month.
--   Monthly goals live in sched_settings 'monthly_goals' (2027 = same month of 2026 x 1.19). Shares and goals are $ figures
--   only admins/managers/office can read. A visit's points = its estimated $ (sched_appt_value.est_value, multi-day jobs
--   already split by day) / that day's crew goal x 100.
-- Streak goal = 100 points. A light day (less than 100 booked) never breaks the streak (no sales isn't the crew's fault),
-- but it only adds to it when the crew finished what was booked AND asked the office for more work AND GPS shows a full
-- day on site (ask_min_onsite_hours, default 5) (Nathan 2026-12-14).
-- Done (first that applies): the crew lead's check-off in this app > FieldRoutes completed > past day with >= 45 GPS minutes there.
-- Booked = the day's visits that stayed on the day (cancelled, no-show, "couldn't: not our fault" check-offs drop out).
-- Callback penalty: a reservice visit on the crew's route costs callback_penalty points when the office tagged it
--   Workmanship, or it is untagged and FieldRoutes calls it "Service Quality Assurance". Other causes cost nothing.

create table if not exists public.crew_leads (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  crew text not null,
  added_at timestamptz not null default now()
);
create table if not exists public.crew_checkoffs (
  appointment_id text primary key,
  crew text not null,
  day date not null,
  result text check (result in ('done', 'partial', 'blocked')),  -- null = cleared (undo)
  did text[] not null default '{}',
  reason text,            -- for 'blocked': customer, weather, materials, time, other
  note text,
  by_user uuid not null default auth.uid() references public.profiles(id),
  at timestamptz not null default now()
);
create table if not exists public.crew_day_excuses (
  day date not null,
  crew text not null,
  reason text not null,
  by_user uuid default auth.uid(),
  at timestamptz not null default now(),
  primary key (day, crew)
);
-- "Ask for more work" taps from crew leads (one per crew per day). The office sees them in the Crews tab.
create table if not exists public.crew_work_asks (
  day date not null,
  crew text not null,
  by_user uuid not null default auth.uid() references public.profiles(id),
  at timestamptz not null default now(),
  primary key (day, crew)
);
alter table public.crew_work_asks enable row level security;
create policy crew_asks_read on public.crew_work_asks for select using (public.my_role() in ('admin','manager','office'));
alter table public.crew_leads enable row level security;
alter table public.crew_checkoffs enable row level security;
alter table public.crew_day_excuses enable row level security;
create policy crew_leads_admin on public.crew_leads for all using (public.my_role() = 'admin') with check (public.my_role() = 'admin');
create policy crew_leads_read on public.crew_leads for select using (user_id = auth.uid() or public.my_role() in ('admin','manager','office'));
create policy crew_checkoffs_read on public.crew_checkoffs for select using (public.my_role() in ('admin','manager','office'));
create policy crew_excuses_read on public.crew_day_excuses for select using (public.my_role() in ('admin','manager','office'));
create policy crew_excuses_write on public.crew_day_excuses for all using (public.my_role() in ('admin','manager')) with check (public.my_role() in ('admin','manager'));

-- Crew share of the company's monthly goal. Starting values put each three-person crew at about $5,000 a day (Burke about
-- $2,000) at Dec 2026's $567K goal and 22 workdays; edit here to tune.
insert into public.sched_settings(key, value) values ('crew_game', jsonb_build_object(
  'shares', jsonb_build_object('Sonic', 0.194, 'Will''s Crew', 0.194, 'Wood crew', 0.194, 'Burke (floater)', 0.078),
  'met_pct', 90, 'day_points', 100, 'office_text', '+17575304060', 'ask_min_onsite_hours', 5,  -- number the Ask-for-work button texts (office, Nathan 2026-12-14)
  'callback_penalty', 25, 'gps_min_minutes', 45, 'checkoff_days_back', 3))
on conflict (key) do nothing;
-- Company revenue goal by month. 2027 ($7.5M plan) = same month of 2026 (QuickBooks income) x 1.19; Dec 2027 uses Dec 2026's
-- $567K goal until December closes. Sum = $7.77M.
insert into public.sched_settings(key, value) values ('monthly_goals', jsonb_build_object(
  '2026-11', 567000, '2026-12', 567000,
  '2027-01', 639500, '2027-02', 554100, '2027-03', 657100, '2027-04', 677200, '2027-05', 579400, '2027-06', 754300,
  '2027-07', 663300, '2027-08', 680900, '2027-09', 656200, '2027-10', 625200, '2027-11', 606000, '2027-12', 674700))
on conflict (key) do nothing;

-- Workdays in the month of d: Mon-Fri minus Christmas, New Year's Day, Thanksgiving and the Friday after (same as the Board).
create or replace function public.crew_workdays(d date) returns int language sql immutable as $$
  select count(*)::int from generate_series(date_trunc('month', d)::date, (date_trunc('month', d) + interval '1 month - 1 day')::date, '1 day') g(x)
  where extract(isodow from x) < 6 and to_char(x, 'MM-DD') not in ('12-25', '01-01')
    and not (extract(month from x) = 11 and extract(isodow from x) = 4 and extract(day from x) between 22 and 28)
    and not (extract(month from x) = 11 and extract(isodow from x) = 5 and extract(day from x) between 23 and 29) $$;

-- A crew's daily goal in $ on day d (never sent to crew leads). Uses the latest month goal on file if d's month has none.
create or replace function public.crew_day_target(p_crew text, d date) returns numeric language sql stable security definer set search_path = public as $$
  with g as (select value v from sched_settings where key = 'monthly_goals'),
  m as (select (v->>k)::numeric goal from g, jsonb_object_keys(v) k where k <= to_char(d, 'YYYY-MM') order by k desc limit 1)
  select coalesce((select goal from m), 567000) * (select (value->'shares'->>p_crew)::numeric from sched_settings where key = 'crew_game')
         / nullif(public.crew_workdays(d), 0) $$;
revoke execute on function public.crew_day_target(text, date) from public, anon, authenticated;

-- Which crew the signed-in user may see: their own (crew_leads), or any crew for admin/manager/office.
create or replace function public.crew_game_crew(p_crew text) returns text
language sql stable security definer set search_path = public as $$
  select case when public.my_role() in ('admin','manager','office') then coalesce(p_crew, (select crew from crew_leads where user_id = auth.uid()), 'Sonic')
              else (select crew from crew_leads where user_id = auth.uid()) end $$;
revoke execute on function public.crew_game_crew(text) from public, anon;
grant execute on function public.crew_game_crew(text) to authenticated;

-- Per-visit rows for all game crews in a date window, with points but NO dollars. Customer, address and check-off detail
-- only for the caller's crew; other crews' rows carry points only (for the leaderboard).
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
      a.customer_name, a.address, a.city,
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
                                'ask_min_onsite_hours', coalesce(s->'ask_min_onsite_hours', '5'::jsonb)),
    'excuses', (select coalesce(jsonb_agg(jsonb_build_object('day', e.day, 'crew', e.crew, 'reason', e.reason)), '[]') from crew_day_excuses e where e.day between d1 and d2),
    -- GPS hours on site per crew-day (the crew's busiest truck), used to check an asked light day was a real full day.
    'onsite', (select coalesce(jsonb_agg(jsonb_build_object('day', o.day, 'crew', o.crew, 'minutes', o.minutes)), '[]') from (
       select t.day, g.crew, max(t.m)::int minutes
       from (select day, crew, truck, sum(minutes) m from job_site_visits where day between d1 and d2 group by 1, 2, 3) t
       join (select jsonb_object_keys(s->'shares') crew) g on t.crew = g.crew or t.crew like g.crew || ' (%'
       group by 1, 2) o),
    'asks', (select coalesce(jsonb_agg(jsonb_build_object('day', k.day, 'crew', k.crew, 'at', k.at)), '[]') from crew_work_asks k where k.day between d1 and d2),
    'weather', (select coalesce(jsonb_agg(jsonb_build_object('day', w.day, 'precip_in', w.precip_in, 'precip_prob', w.precip_prob)), '[]') from sched_weather w where w.day between d1 and d2),
    'visits', rows);
end $$;
revoke execute on function public.crew_game(text, date, date) from public, anon;
grant execute on function public.crew_game(text, date, date) to authenticated;

-- One tap per visit. Crew leads can check off their own crew's visits from today back checkoff_days_back days; office can fix any.
create or replace function public.crew_checkoff(p_appointment text, p_result text, p_did text[] default '{}', p_reason text default null, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  a record;
  me text := (select crew from crew_leads where user_id = auth.uid());
  office boolean := public.my_role() in ('admin','manager','office');
  back int := coalesce((select (value->>'checkoff_days_back')::int from sched_settings where key = 'crew_game'), 3);
  today date := (now() at time zone 'America/New_York')::date;
begin
  select appointment_id, day, crew into a from sched_appt_value where appointment_id = p_appointment;
  if a is null then raise exception 'That visit is not on the schedule.'; end if;
  if not office and (me is null or me <> a.crew) then raise exception 'That visit is not on your crew''s schedule.'; end if;
  if not office and (a.day > today or a.day < today - back) then raise exception 'You can check off today''s visits and the last % days.', back; end if;
  insert into crew_checkoffs(appointment_id, crew, day, result, did, reason, note)
  values (p_appointment, a.crew, a.day, p_result, coalesce(p_did, '{}'), p_reason, nullif(trim(p_note), ''))
  on conflict (appointment_id) do update set result = excluded.result, did = excluded.did, reason = excluded.reason, note = excluded.note,
    by_user = auth.uid(), at = now();
end $$;
revoke execute on function public.crew_checkoff(text, text, text[], text, text) from public, anon;
grant execute on function public.crew_checkoff(text, text, text[], text, text) to authenticated;

-- Crew lead asks the office for more work for a day (today or up to a week ahead).
create or replace function public.crew_ask_work(p_day date) returns void language plpgsql security definer set search_path = public as $$
declare me text := (select crew from crew_leads where user_id = auth.uid()); today date := (now() at time zone 'America/New_York')::date;
begin
  if me is null then raise exception 'You are not set up as a crew lead yet.'; end if;
  if p_day < today or p_day > today + 7 then raise exception 'You can ask for work for today or the next week.'; end if;
  -- Only a light day can be asked for (under the 100-point goal booked), so an ask can't pad a full day.
  if coalesce((select sum(est_value / nullif(public.crew_day_target(me, p_day), 0) * 100) from sched_appt_value
               where crew = me and day = p_day and status in (0, 1) and not is_reservice), 0)
     >= coalesce((select (value->>'day_points')::numeric from sched_settings where key = 'crew_game'), 100) then
    raise exception 'That day is already full.';
  end if;
  insert into crew_work_asks(day, crew) values (p_day, me) on conflict (day, crew) do nothing;
end $$;
revoke execute on function public.crew_ask_work(date) from public, anon;
grant execute on function public.crew_ask_work(date) to authenticated;

-- Is the signed-in user a crew lead? (decides whether the "My crew" tab shows for a rep like Kyle)
create or replace function public.my_crew() returns text language sql stable security definer set search_path = public as $$
  select crew from crew_leads where user_id = auth.uid() $$;
revoke execute on function public.my_crew() from public, anon;
grant execute on function public.my_crew() to authenticated;
