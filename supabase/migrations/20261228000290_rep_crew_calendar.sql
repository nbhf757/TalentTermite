-- Sales reps see the crew calendar (John Tessier feedback 2026-12-28): who is booked or done, by crew and day, so they can
-- talk dates when closing and follow up on finished work. No dollar amounts: reps cannot read sched_appts / sched_appt_value
-- (RLS: admin/manager/office), so this definer function returns crew visits with names only.
-- est_value is NOT money here: 1 when the visit carries job $ (used only to keep cancelled jobs on the grid and to sort), else 0.
create or replace function public.crew_calendar_names(d_from date, d_to date)
returns table (
  appointment_id text, day date, status int, status_text text, crew text, crew_kind text, customer_name text, city text,
  type_name text, service_type text, is_reservice boolean, is_initial boolean, subscription_id text, job_days int, est_value int
)
language sql stable security definer set search_path = public as $$
  select v.appointment_id::text, v.day, v.status, v.status_text, v.crew, v.crew_kind, v.customer_name, v.city,
         v.type_name, v.service_type, v.is_reservice, v.is_initial, v.subscription_id::text, v.job_days::int,
         case when coalesce(v.est_value, 0) > 0 then 1 else 0 end
  from sched_appt_value v
  where my_role() in ('admin', 'manager', 'office', 'rep')
    and v.crew_kind = 'crew'
    and v.day between d_from and d_to
    and d_to - d_from <= 31;
$$;
revoke all on function public.crew_calendar_names(date, date) from public, anon;
grant execute on function public.crew_calendar_names(date, date) to authenticated;
