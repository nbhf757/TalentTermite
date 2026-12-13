-- Job pipeline + calendar (Nathan 2026-12-13, Heartwood-style Production Board). READ-ONLY from FieldRoutes.
-- sched_tickets: invoice total/balance for one-time jobs completed recently (filled by schedule-sync mode 'tickets').
create table if not exists public.sched_tickets (
  ticket_id text primary key, customer_id text, subscription_id text, appointment_id text, service_day date,
  total numeric, balance numeric, invoice_date timestamptz, date_created timestamptz, synced_at timestamptz default now());
alter table public.sched_tickets enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'sched_tickets' and policyname = 'sched_tickets_read') then
    create policy sched_tickets_read on public.sched_tickets for select to authenticated using (public.my_role() in ('admin','manager','office'));
  end if; end $$;

-- One row per sold one-time job (crew work, not inspections), with its stage:
-- unscheduled -> scheduled -> in_progress -> unpaid -> paid. Completed jobs show for 45 days.
create or replace view public.job_pipeline with (security_invoker = true) as
with subs as (
  select s.subscription_id, s.customer_id, s.raw->>'initialStatusText' st, s.raw->>'serviceType' service_type,
    greatest(coalesce(nullif(s.raw->>'contractValue','')::numeric,0), coalesce(nullif(s.raw->>'initialServiceTotal','')::numeric,0)) sold_value,
    coalesce(nullif(s.raw->>'leadDateClosed','')::date, s.date_added::date) sold_date,
    nullif(nullif(s.raw->>'lastCompleted',''),'0000-00-00')::date last_done
  from public.sched_subs s
  where s.frequency = 0 and s.active
    and coalesce(s.raw->>'serviceType','') !~* 'inspection|one time pest'
    -- $110 "TMR Crawlspace / TMR Slab" subscriptions are WDI letters for real estate, not crew jobs
    and not (coalesce(s.raw->>'serviceType','') ~* '^TMR +(crawlspace|slab)$'
             and greatest(coalesce(nullif(s.raw->>'contractValue','')::numeric,0), coalesce(nullif(s.raw->>'initialServiceTotal','')::numeric,0)) < 250)
    and (s.raw->>'initialStatusText' <> 'Completed' or nullif(nullif(s.raw->>'lastCompleted',''),'0000-00-00')::date >= current_date - 45)),
ap as (
  select a.subscription_id,
    min(a.day) filter (where a.status = 0 and a.day >= (now() at time zone 'America/New_York')::date) next_day,
    count(*) filter (where a.status = 0 and a.day >= (now() at time zone 'America/New_York')::date) pending_visits,
    count(*) filter (where a.status = 1) done_visits,
    (array_agg(a.crew order by a.day) filter (where a.status = 0 and a.day >= (now() at time zone 'America/New_York')::date))[1] next_crew,
    (array_agg(a.tech_name order by a.day) filter (where a.status = 0 and a.day >= (now() at time zone 'America/New_York')::date))[1] next_tech
  from public.sched_appt_value a where not a.is_reservice group by 1),
tk as (select subscription_id, sum(total) total, sum(balance) balance, max(invoice_date) invoice_date from public.sched_tickets group by 1)
select s.subscription_id, s.customer_id, c.name customer_name, c.address, c.city, c.lat, c.lng, s.service_type, s.sold_date,
  coalesce(nullif(tk.total,0), s.sold_value) value, s.st fr_status, ap.next_day, ap.next_crew, ap.next_tech,
  coalesce(ap.done_visits,0) done_visits, coalesce(ap.pending_visits,0) pending_visits, s.last_done, tk.total invoice_total, tk.balance,
  case
    when s.st = 'Completed' and coalesce(ap.pending_visits,0) = 0 then case when tk.balance is null or tk.balance > 0.5 then 'unpaid' else 'paid' end
    when ap.next_day = (now() at time zone 'America/New_York')::date or (coalesce(ap.done_visits,0) > 0 and coalesce(ap.pending_visits,0) > 0) then 'in_progress'
    when ap.next_day is not null then 'scheduled'
    else 'unscheduled' end stage,
  -- 5 steps: sold, scheduled, done, invoiced, paid
  1 + (ap.next_day is not null or s.st = 'Completed')::int + (s.st = 'Completed')::int + (tk.total is not null)::int
    + (tk.balance is not null and tk.balance <= 0.5)::int steps_done
from subs s left join ap using (subscription_id) left join tk using (subscription_id)
left join public.sched_customers c on c.customer_id = s.customer_id;

-- Nightly: refresh invoices for jobs completed in the last 60 days (runs after the subscription pool).
create or replace function public.sched_sync_nightly() returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.sched_call(jsonb_build_object('mode','pool','since', (current_date - 120)::text));
  perform public.sched_call(jsonb_build_object('mode','weather'));
  perform public.sched_call(jsonb_build_object('mode','tickets','since', (current_date - 60)::text));
end $$;
revoke execute on function public.sched_sync_nightly() from public, anon, authenticated;
