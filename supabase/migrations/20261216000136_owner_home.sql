-- Nathan's home screen (Nathan 2026-12-16; his login only, "not visible to anyone else yet").
-- public.home_users lists who gets it (no policies: add people in the Supabase dashboard). owner_home() returns nothing to others.
-- Booked today = today's FieldRoutes schedule (est. ticket value, not cancelled), synced every few minutes, with how much is done.
--   New sales (sales_subs, synced nightly at 10:10 UTC) show as "sold since" the last sync day.
-- Month = completed FieldRoutes work this month (est. ticket value) vs sched_settings monthly_goals (Dec 2026 $567K; 2027 = same month
--   last year x 1.19). Pace = goal x workdays (Mon-Fri) so far / workdays in the month.
-- Gas tank = one-time jobs (General Service, Crawl, Attic, Repair, TMR Services, Sentricon Install, Electrician Plug In,
--   One Time Pest) sold in the last 180 days, still active and never completed (Pending / No Appointment).
--   1 week of work = the crews' day goals (crew_game day_targets, $20,100/day in Dec 2026) x 5.
create table if not exists public.home_users (email text primary key check (email = lower(email)));
alter table public.home_users enable row level security;
insert into public.home_users (email) values ('nathan@talenttermite.com') on conflict do nothing;

create or replace function public.is_home_user() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.home_users h join auth.users u on lower(u.email) = h.email
                 where u.id = auth.uid() and u.email_confirmed_at is not null)
$$;
grant execute on function public.is_home_user() to authenticated;

create or replace function public.owner_home() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare t date := (now() at time zone 'America/New_York')::date; m0 date := date_trunc('month', t)::date; m1 date := (date_trunc('month', t) + interval '1 month')::date;
  goal numeric; wd int; wd_done int; res jsonb; sold_day date;
begin
  if not public.is_home_user() then raise exception 'not allowed'; end if;
  goal := coalesce((select (value ->> to_char(m0, 'YYYY-MM'))::numeric from public.sched_settings where key = 'monthly_goals'),
                   (select (value ->> 'month_goal')::numeric from public.sched_settings where key = 'goal'), 0);
  select count(*) filter (where true), count(*) filter (where d::date <= t) into wd, wd_done
  from generate_series(m0, m1 - 1, interval '1 day') d where extract(isodow from d) < 6;
  sold_day := (select max(date_added)::date from public.sales_subs where date_added::date <= t);
  select jsonb_build_object(
    'today', t,
    'scheduled_today', (select jsonb_build_object('amount', coalesce(round(sum(est_value)), 0), 'jobs', count(*), 'done', count(*) filter (where status = 1))
                        from public.sched_appt_value where day = t and status in (0, 1)),
    'booked_today', (select jsonb_build_object('day', sold_day, 'amount', coalesce(round(sum(s.value)), 0), 'deals', count(distinct (s.customer_id, s.date_added::date)),
        'items', coalesce(jsonb_agg(jsonb_build_object('customer', coalesce(c.name, 'Customer ' || s.customer_id), 'service', s.service_type, 'amount', round(s.value),
          'rep', e.name) order by s.value desc), '[]'))
      from public.sales_subs s left join public.sched_customers c on c.customer_id = s.customer_id left join public.fr_employees e on e.employee_id = s.sold_by
      where s.date_added::date = sold_day and s.value > 0 and coalesce(s.initial_status, '') <> 'Cancelled'),
    'month', jsonb_build_object('start', m0, 'goal', goal, 'workdays', wd, 'workdays_done', wd_done,
      'done', (select coalesce(round(sum(est_value)), 0) from public.sched_appt_value where day >= m0 and day <= t and status = 1),
      'last_year', (select round(amount) from public.owner_pnl where month = (m0 - interval '1 year')::date and account = 'Total income' and kind = 'total' limit 1)),
    'backlog', (select jsonb_build_object('amount', coalesce(round(sum(value)), 0), 'jobs', count(*), 'oldest', min(date_added)::date,
        'week_goal', coalesce((select round(sum(x.v::numeric) * 5) from public.sched_settings s, jsonb_each_text(s.value -> 'day_targets') x(k, v) where s.key = 'crew_game'),
          case when wd > 0 then round(goal / wd * 5) else 0 end))
      from public.sales_subs where service_id in ('1','1494','1495','14','47','76','60','1479') and active and last_completed is null
        and initial_status in ('Pending', 'No Appointment') and value > 0 and date_added > now() - interval '180 days'),
    'synced_at', (select max(synced_at) from public.sched_appts)
  ) into res;
  return res;
end $$;
grant execute on function public.owner_home() to authenticated;
