-- Split a multi-day job's $ across its days (Nathan 2026-12-13). A job's extra days in FieldRoutes are either more visits on
-- the same subscription, or stand-alone visits (subscription -1) for the same customer with the same kind of work.
-- Each booked or done crew visit of the job within 14 days of its first visit gets an equal share (a helper crew on the same
-- day counts as its own share). Add-on visits (electrician, dehumidifier, QA, Sentricon) and reservices are not job days.
create or replace view public.sched_appt_value with (security_invoker = true) as
with base as (
  select a.*, coalesce(c.crew, 'Other') crew, coalesce(c.kind, 'other') crew_kind, a.type_name ilike 'Reservice%' is_reservice,
    case
      when a.type_name ilike 'Reservice%' then 0::numeric
      when s.subscription_id is null then 0::numeric
      when a.appointment_id = s.raw->>'initialAppointmentID' then coalesce(nullif(nullif(s.raw->>'contractValue','')::numeric,0), nullif(nullif(s.raw->>'initialServiceTotal','')::numeric,0), 0)
      when s.frequency <> 0 then coalesce(nullif(s.raw->>'recurringCharge','')::numeric, 0)
      else 0::numeric end raw_value,
    s.raw->>'serviceType' service_type, s.frequency,
    case when a.type_name ~* '^General Service' then 'GS' when a.type_name ~* '^TMR Services' then 'TMRS' else a.type_name end work
  from public.sched_appts a
  left join public.sched_subs s on s.subscription_id = a.subscription_id
  left join public.sched_crews c on c.tech_name = a.tech_name),
jobs as (
  select appointment_id anchor, customer_id, day, work, subscription_id, raw_value
  from base where frequency = 0 and raw_value > 0 and status in (0, 1)),
parts as (
  -- each visit joins the nearest job of the same customer and kind of work
  select distinct on (b.appointment_id) b.appointment_id, j.anchor
  from jobs j join base b on b.customer_id = j.customer_id and b.work = j.work and b.status in (0, 1) and not b.is_reservice
    and (b.appointment_id = j.anchor or b.subscription_id = j.subscription_id or b.subscription_id in ('-1', '0', ''))
    and abs(b.day - j.day) <= 14
    and (b.appointment_id = j.anchor or b.appointment_id not in (select anchor from jobs))
  order by b.appointment_id, (b.appointment_id = j.anchor) desc, abs(b.day - j.day)),
shares as (
  select p.appointment_id, p.anchor, j.raw_value / count(*) over (partition by p.anchor) share, count(*) over (partition by p.anchor) days
  from parts p join jobs j using (anchor))
select b.appointment_id, b.day, b.status, b.status_text, b.customer_id, b.customer_name, b.address, b.city, b.lat, b.lng, b.route_id, b.tech_id,
  b.tech_name, b.type_id, b.type_name, b.is_initial, b.subscription_id, b.ticket_id, b.duration, b.start_time, b.end_time, b.reservice_reason_id,
  b.cancellation_reason_id, b.date_cancelled, b.date_added, b.date_updated, b.raw, b.synced_at, b.crew, b.crew_kind, b.is_reservice,
  round(coalesce(sh.share, b.raw_value), 2) est_value, b.service_type,
  coalesce(sh.days, 1)::int job_days, sh.anchor job_anchor
from base b left join shares sh using (appointment_id);
