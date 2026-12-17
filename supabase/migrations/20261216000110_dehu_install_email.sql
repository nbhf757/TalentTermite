-- Dehumidifier install email (Nathan 2026-12-16). After a job with a dehumidifier install is completely done, the customer
-- gets an email from office@ signed by Lindsey: the AprilAire owner's manual attached, easy warranty registration steps,
-- and our recurring programs. Built only from data the app already syncs from FieldRoutes (read-only):
--   pnl_tickets (nightly, ticket line items) and sched_appts (every 30 min, -10/+30 days).
--
-- How an install is recognised (any one, per Nathan):
--   1. a ticket line "Dehumidifier Install ..." or "Dehumidifier Swap" (installs are a line on the TMR / General Service job)
--   2. a completed "Dehumidifier Install ..." appointment (in case a service type is added later)
--   3. a completed "Electrician Plug In" appointment (only booked for a new dehumidifier)
--   4. a completed "Dehumidifier Maintenance" appointment on the same day as a completed job appointment, or a
--      "Dehumidifier Maintenance" ticket line on a job ticket (the maintenance plan starts with the install)
-- "Whole job complete" = the customer has no pending job appointment (General Service*, TMR Services, Electrician Plug In,
-- Dehumidifier Install*) from 21 days before the install on. Recurring visits, QA inspections and reservices don't block.

create table if not exists public.dehu_install_emails (
  id bigint generated always as identity primary key,
  customer_id text not null,
  install_day date not null,
  job_done_day date,
  signals text[] not null default '{}',
  to_email text,
  status text not null check (status in ('sent', 'would_send', 'no_email', 'failed', 'test')),
  note text,
  graph_message_id text,
  created_at timestamptz not null default now()
);
create index if not exists dehu_install_emails_customer on public.dehu_install_emails (customer_id, created_at desc);
alter table public.dehu_install_emails enable row level security;
-- Office and admins can read the log in the app later; only the edge function (service role) writes.
create policy dehu_install_emails_read on public.dehu_install_emails for select to authenticated
  using (public.my_role() in ('admin', 'manager', 'office'));

-- Settings. live=false until Nathan's combined deploy: the daily run only logs 'would_send' and emails nobody.
-- start_date: jobs finished before this day are never emailed (no back-mailing old installs on go-live).
insert into public.sched_settings (key, value) values ('dehu_email', jsonb_build_object(
  'live', false,
  'start_date', '2026-12-17',
  'max_age_days', 30,
  'repeat_days', 180,
  'test_to', jsonb_build_array('nathan@talenttermite.com'),
  'bcc', jsonb_build_array(),
  'manual_ref', 'dev'
)) on conflict (key) do nothing;

insert into public.app_secrets (key, value) values ('dehu_email', encode(extensions.gen_random_bytes(24), 'hex'))
  on conflict (key) do nothing;

create or replace view public.dehu_install_ready with (security_invoker = true) as
with job_appt as (
  select a.* from sched_appts a
  where a.type_name ~* '^(General Service|TMR Services|Electrician Plug In|Dehumidifier Install)'
), sig as (
  select t.customer_id, t.service_day as d, 'line: ' || (i->>'description') as why
    from pnl_tickets t cross join lateral jsonb_array_elements(t.items) i
   where (i->>'description') ~* '^dehumidifier (install|swap)'
  union all
  select a.customer_id, a.day, 'appt: ' || a.type_name
    from sched_appts a where a.status = 1 and a.type_name ~* '^(Dehumidifier Install|Electrician Plug In)'
  union all
  select m.customer_id, m.day, 'appt: Dehumidifier Maintenance with job'
    from sched_appts m
   where m.status = 1 and m.type_name ~* '^Dehumidifier Maintenance'
     and exists (select 1 from job_appt j where j.customer_id = m.customer_id and j.status = 1 and abs(j.day - m.day) <= 1)
  union all
  select t.customer_id, t.service_day, 'line: Dehumidifier Maintenance on job ticket'
    from pnl_tickets t
    join sched_appts a on a.appointment_id = t.appointment_id
   where a.type_name ~* '^(General Service|TMR Services)'
     and exists (select 1 from jsonb_array_elements(t.items) i where (i->>'description') ~* '^dehumidifier maintenance')
), per_customer as (
  select customer_id, max(d) as install_day, array_agg(distinct why) as signals
    from sig where d >= current_date - 60 group by customer_id
)
select p.customer_id, c.name as customer_name, c.address, c.city, nullif(trim(c.email), '') as email,
       p.install_day, p.signals,
       (select max(j.day) from job_appt j where j.customer_id = p.customer_id and j.status = 1
          and j.day between p.install_day - 21 and p.install_day + 21) as job_done_day,
       (select count(*) from job_appt j where j.customer_id = p.customer_id and j.status = 0
          and j.day >= p.install_day - 21) as pending_job_appts
  from per_customer p
  left join sched_customers c on c.customer_id = p.customer_id;

comment on view public.dehu_install_ready is
  'Customers with a recent dehumidifier install; pending_job_appts = 0 means the whole job is done. Used by edge fn dehu-install-email.';

-- Weekdays 10:15 AM ET (after the night syncs). The function itself decides live vs. log-only from sched_settings.
create or replace function public.dehu_email_fire() returns bigint language sql security definer set search_path = public as $$
  select net.http_post(url := 'https://twfqqacjsthstlywiice.supabase.co/functions/v1/dehu-install-email',
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-sync-key', (select value from app_secrets where key = 'dehu_email')),
    timeout_milliseconds := 120000) $$;
revoke all on function public.dehu_email_fire() from public, anon, authenticated;

select cron.schedule('dehu-install-email', '15 15 * * 1-5', 'select public.dehu_email_fire()');

-- Public bucket for files customers get a link to (the AprilAire manual, the logo used in the email).
-- The edge function copies them in from the repo (docs/dehu/, app/public/) on first use.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('customer-docs', 'customer-docs', true, 52428800, array['application/pdf', 'image/png'])
  on conflict (id) do nothing;
