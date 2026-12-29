-- Board > Pipeline: stop showing sold jobs as "needs a date" when the work is booked or done (Nathan 2026-12-24).
-- FieldRoutes books the extra days of a job as standalone visits (subscription -1). When the job's own visit was cancelled or
-- a no-show, those days were the only sign of the work and the pipeline ignored them. Now every standalone crew visit of the
-- same kind of work is counted on the customer's job, so next_day is also the first day of a multi-day job, not the last.
-- Also: a visit whose day passed without being marked done in FieldRoutes counts as in progress, not as "needs a date".
create or replace view public.job_pipeline with (security_invoker = true) as
with t as (select (now() at time zone 'America/New_York')::date today),
subs as (
  select s.subscription_id, s.customer_id, s.raw->>'initialStatusText' st, s.raw->>'serviceType' service_type, s.raw->>'initialAppointmentID' own_appt,
    greatest(coalesce(nullif(s.raw->>'contractValue','')::numeric,0), coalesce(nullif(s.raw->>'initialServiceTotal','')::numeric,0)) sold_value,
    coalesce(nullif(s.raw->>'leadDateClosed','')::date, s.date_added::date) sold_date,
    nullif(nullif(s.raw->>'lastCompleted',''),'0000-00-00')::date last_done,
    case when s.raw->>'serviceType' ~* '^General Service' then 'GS' when s.raw->>'serviceType' ~* '^TMR Services' then 'TMRS' else s.raw->>'serviceType' end work
  from public.sched_subs s
  where s.frequency = 0 and s.active
    and coalesce(s.raw->>'serviceType','') !~* 'inspection|one time pest'
    -- $110 "TMR Crawlspace / TMR Slab" subscriptions are WDI letters for real estate, not crew jobs
    and not (coalesce(s.raw->>'serviceType','') ~* '^TMR +(crawlspace|slab)$'
             and greatest(coalesce(nullif(s.raw->>'contractValue','')::numeric,0), coalesce(nullif(s.raw->>'initialServiceTotal','')::numeric,0)) < 250)
    and (s.raw->>'initialStatusText' <> 'Completed' or nullif(nullif(s.raw->>'lastCompleted',''),'0000-00-00')::date >= current_date - 45)),
-- Standalone crew visits, each given to one job: the job sched_appt_value already split it with, else (for a job whose own
-- visit is not live) the customer's open job of the same kind of work.
loose as (
  select distinct on (a.appointment_id) a.appointment_id, s.subscription_id
  from public.sched_appt_value a
  join subs s on s.customer_id = a.customer_id
    and s.work = case when a.type_name ~* '^General Service' then 'GS' when a.type_name ~* '^TMR Services' then 'TMRS' else a.type_name end
  left join public.sched_appts o on o.appointment_id = s.own_appt
  where coalesce(a.subscription_id, '') in ('-1', '0', '') and a.status in (0, 1) and not a.is_reservice and a.crew_kind = 'crew'
    and (a.job_anchor = s.own_appt or (a.job_anchor is null and s.st <> 'Completed' and a.day >= s.sold_date))
  order by a.appointment_id, (a.job_anchor = s.own_appt) desc nulls last, abs(a.day - coalesce(o.day, s.sold_date)), s.sold_value desc),
v as (
  select a.subscription_id job, a.day, a.status, a.crew, a.tech_name from public.sched_appt_value a where not a.is_reservice and a.subscription_id not in ('-1', '0', '')
  union all
  select l.subscription_id, a.day, a.status, a.crew, a.tech_name from loose l join public.sched_appt_value a using (appointment_id)),
ap as (
  select v.job subscription_id,
    min(v.day) filter (where v.status = 0 and v.day >= t.today) next_day,
    count(*) filter (where v.status = 0 and v.day >= t.today) pending_visits,
    count(*) filter (where v.status = 1) done_visits,
    min(v.day) filter (where v.status = 1) worked_from,
    max(v.day) filter (where v.status = 1) worked_to,
    max(v.day) filter (where v.status = 0 and v.day < t.today and v.day >= t.today - 14) not_closed_day,
    (array_agg(v.crew order by v.day) filter (where v.status = 0 and v.day >= t.today))[1] next_crew,
    (array_agg(v.tech_name order by v.day) filter (where v.status = 0 and v.day >= t.today))[1] next_tech
  from v cross join t group by 1),
tk as (select subscription_id, sum(total) total, sum(balance) balance, max(invoice_date) invoice_date from public.sched_tickets group by 1),
j as (
  select s.*, ap.next_day, ap.next_crew, ap.next_tech, coalesce(ap.done_visits, 0) done_visits, coalesce(ap.pending_visits, 0) pending_visits,
    ap.worked_from, ap.worked_to, ap.not_closed_day, tk.total, tk.balance,
    -- The job's own visit was cancelled after crews worked it on standalone visits, and nothing is booked: treat it as done.
    -- (A no-show means the crew still owes a visit, so that one does need a date.)
    (s.st = 'Cancelled' and coalesce(ap.done_visits, 0) > 0 and coalesce(ap.pending_visits, 0) = 0 and ap.not_closed_day is null) worked_not_closed
  from subs s left join ap using (subscription_id) left join tk using (subscription_id))
select j.subscription_id, j.customer_id, c.name customer_name, c.address, c.city, c.lat, c.lng, j.service_type, j.sold_date,
  coalesce(nullif(j.total,0), j.sold_value) value, j.st fr_status, j.next_day, j.next_crew, j.next_tech,
  j.done_visits, j.pending_visits, case when j.worked_not_closed then j.worked_to else j.last_done end last_done, j.total invoice_total, j.balance,
  case
    when (j.st = 'Completed' or j.worked_not_closed) and j.pending_visits = 0 then case when j.balance is null or j.balance > 0.5 then 'unpaid' else 'paid' end
    when j.next_day = t.today or (j.done_visits > 0 and j.pending_visits > 0) then 'in_progress'
    when j.next_day is not null then 'scheduled'
    when j.not_closed_day is not null then 'in_progress'
    else 'unscheduled' end stage,
  -- 5 steps: sold, scheduled, done, invoiced, paid
  1 + (j.next_day is not null or j.not_closed_day is not null or j.st = 'Completed' or j.worked_not_closed)::int + (j.st = 'Completed' or j.worked_not_closed)::int
    + (j.total is not null)::int + (j.balance is not null and j.balance <= 0.5)::int steps_done,
  j.worked_from, j.worked_to,
  -- Something for the office to straighten out in FieldRoutes.
  case when j.worked_not_closed then 'worked_not_closed'
       when j.st <> 'Completed' and j.next_day is null and j.not_closed_day is not null then 'visit_not_closed' end flag,
  j.not_closed_day
from j cross join t
left join public.sched_customers c on c.customer_id = j.customer_id;

-- Days vs goal > fill list: same rule, so a job crews already worked is not offered as work to fill a short day.
create or replace view public.sched_fill_list with (security_invoker = true) as
 SELECT s.subscription_id, s.customer_id, c.name AS customer_name, c.address, c.city, c.lat, c.lng, c.phone,
    (s.raw ->> 'serviceType') AS service_type, (s.raw ->> 'initialStatusText') AS why,
    COALESCE(NULLIF(NULLIF(s.raw ->> 'contractValue', '')::numeric, 0), NULLIF(s.raw ->> 'initialServiceTotal', '')::numeric, 0) AS value,
    s.date_added::date AS sold_on
   FROM public.sched_subs s
     LEFT JOIN public.sched_customers c ON c.customer_id = s.customer_id
  WHERE s.frequency = 0 AND s.active AND s.date_added >= now() - '120 days'::interval
    AND (s.raw ->> 'initialStatusText') = ANY (ARRAY['No Appointment', 'Cancelled', 'No Show', 'Rescheduled'])
    AND COALESCE(NULLIF(NULLIF(s.raw ->> 'contractValue', '')::numeric, 0), NULLIF(s.raw ->> 'initialServiceTotal', '')::numeric, 0) >= 200
    AND NOT EXISTS (SELECT 1 FROM public.sched_appts a WHERE a.customer_id = s.customer_id AND a.status = 0 AND a.day >= CURRENT_DATE)
    AND NOT EXISTS (SELECT 1 FROM public.job_pipeline p WHERE p.subscription_id = s.subscription_id AND p.stage <> 'unscheduled');
