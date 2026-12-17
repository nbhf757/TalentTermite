-- Owner home fixes (Nathan Dec 16 "seems wrong"):
-- 1) Month done counted recurring visits at their full billing charge (an annual
--    commercial contract showed ~$6K per weekly visit; monthly-billed plans showed
--    one month per quarterly visit) and recurring initials at contract value.
--    Now: recurring visit = recurringCharge x frequency / billingFrequency when
--    billed on a schedule; recurring initial = initialServiceTotal.
-- 2) Workdays skip holidays (sched_settings 'holidays').
-- 3) New sales refresh hourly so "New sales" is today, not last night's sync.

insert into public.sched_settings (key, value)
values ('holidays', '["2026-12-25","2027-01-01","2027-05-31","2027-07-05","2027-09-06","2027-11-25","2027-12-24"]'::jsonb)
on conflict (key) do nothing;

create or replace function public.visit_production_value(p_appt text, p_est numeric)
returns numeric language sql stable security definer set search_path to 'public' as $$
  select case
    when s.subscription_id is null or coalesce(s.frequency, 0) = 0 then p_est
    when a.appointment_id = s.raw ->> 'initialAppointmentID'
      then coalesce(nullif(nullif(s.raw ->> 'initialServiceTotal', '')::numeric, 0), 0)
    when s.frequency > 0 and nullif(s.raw ->> 'billingFrequency', '')::int > 0
      then round(coalesce(nullif(s.raw ->> 'recurringCharge', '')::numeric, 0) * s.frequency
                 / (s.raw ->> 'billingFrequency')::int, 2)
    else p_est end
  from public.sched_appts a left join public.sched_subs s on s.subscription_id = a.subscription_id
  where a.appointment_id = p_appt
$$;
revoke all on function public.visit_production_value(text, numeric) from public, anon, authenticated;

create or replace function public.owner_home()
 returns jsonb language plpgsql stable security definer set search_path to 'public'
as $function$
declare t date := (now() at time zone 'America/New_York')::date; m0 date := date_trunc('month', t)::date; m1 date := (date_trunc('month', t) + interval '1 month')::date;
  goal numeric; wd int; wd_done int; res jsonb; sold_day date; hol date[];
begin
  if not public.is_home_user() then raise exception 'not allowed'; end if;
  goal := coalesce((select (value ->> to_char(m0, 'YYYY-MM'))::numeric from public.sched_settings where key = 'monthly_goals'),
                   (select (value ->> 'month_goal')::numeric from public.sched_settings where key = 'goal'), 0);
  hol := coalesce((select array_agg(x::date) from public.sched_settings, jsonb_array_elements_text(value) x where key = 'holidays'), '{}');
  select count(*), count(*) filter (where d::date <= t) into wd, wd_done
  from generate_series(m0, m1 - 1, interval '1 day') d where extract(isodow from d) < 6 and not (d::date = any(hol));
  sold_day := (select max(date_added)::date from public.sales_subs where date_added::date <= t);
  select jsonb_build_object(
    'today', t,
    'scheduled_today', (select jsonb_build_object('amount', coalesce(round(sum(public.visit_production_value(appointment_id, est_value))), 0), 'jobs', count(*), 'done', count(*) filter (where status = 1))
                        from public.sched_appt_value where day = t and status in (0, 1)),
    'booked_today', (select jsonb_build_object('day', sold_day, 'amount', coalesce(round(sum(s.value)), 0), 'deals', count(distinct (s.customer_id, s.date_added::date)),
        'items', coalesce(jsonb_agg(jsonb_build_object('customer', coalesce(c.name, 'Customer ' || s.customer_id), 'service', s.service_type, 'amount', round(s.value),
          'rep', e.name) order by s.value desc), '[]'))
      from public.sales_subs s left join public.sched_customers c on c.customer_id = s.customer_id left join public.fr_employees e on e.employee_id = s.sold_by
      where s.date_added::date = sold_day and s.value > 0 and coalesce(s.initial_status, '') <> 'Cancelled'),
    'month', jsonb_build_object('start', m0, 'goal', goal, 'workdays', wd, 'workdays_done', wd_done,
      'done', (select coalesce(round(sum(public.visit_production_value(appointment_id, est_value))), 0) from public.sched_appt_value where day >= m0 and day <= t and status = 1),
      'last_year', (select round(amount) from public.owner_pnl where month = (m0 - interval '1 year')::date and account = 'Total income' and kind = 'total' limit 1)),
    'backlog', (select jsonb_build_object('amount', coalesce(round(sum(value)), 0), 'jobs', count(*), 'oldest', min(date_added)::date,
        'week_goal', case when wd > 0 then round(goal / wd * 5) else 0 end)
      from public.sales_subs where service_id in ('1','1494','1495','14','47','76','60','1479') and active and last_completed is null
        and initial_status in ('Pending', 'No Appointment') and value > 0 and date_added > now() - interval '180 days'),
    'synced_at', (select max(synced_at) from public.sched_appts)
  ) into res;
  return res;
end $function$;

-- New sales during the day (nightly job still does the full 45-day range + flags + leads)
create or replace function public.sales_sync_today()
 returns bigint language sql security definer set search_path to 'public' as $$
  select public.sales_call(jsonb_build_object('mode','range','from',((now() at time zone 'America/New_York')::date)::text,
    'to',((now() at time zone 'America/New_York')::date + 21)::text));
$$;
revoke all on function public.sales_sync_today() from public, anon, authenticated;
select cron.schedule('sales-today', '20 0,12-23 * * *', 'select public.sales_sync_today()');
