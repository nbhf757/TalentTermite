-- FieldRoutes billing as the home tab's month number (Nathan Dec 16: FR "Billing by Service Type" = $292,761.14 / 2,080 invoices;
-- fr_invoices active tickets by invoiceDate match it to the cent). Edge fn fr-billing v1 (read-only: ticket/search + ticket/get).
-- Table + fn already live (backfilled Dec 1-16). APPLY THE REST ONLY ON NATHAN'S GO (nothing live overnight Dec 16).

create table if not exists public.fr_invoices (
  ticket_id text primary key, customer_id text, subscription_id text, appointment_id text, service_id text,
  invoice_date timestamptz, date_created timestamptz, active boolean, total numeric, subtotal numeric, tax numeric,
  service_charge numeric, production_value numeric, balance numeric, items jsonb, synced_at timestamptz default now());
create index if not exists fr_invoices_date on public.fr_invoices (invoice_date);
alter table public.fr_invoices enable row level security;
revoke all on public.fr_invoices from anon, authenticated;

create or replace function public.fr_billing_call(p_from date, p_to date)
 returns bigint language sql security definer set search_path to 'public' as $$
  select net.http_post(url := 'https://twfqqacjsthstlywiice.supabase.co/functions/v1/fr-billing',
    headers := jsonb_build_object('content-type','application/json','x-sync-key',(select value from public.app_secrets where key='sched_sync')),
    body := jsonb_build_object('mode','sync','from',p_from::text,'to',p_to::text), timeout_milliseconds := 120000);
$$;
revoke all on function public.fr_billing_call(date, date) from public, anon, authenticated;
-- hourly: last 3 days; nightly: whole current month + last 10 days of the prior month (voids, edits)
select cron.schedule('fr-billing-hourly', '40 0,12-23 * * *',
  $c$select public.fr_billing_call(((now() at time zone 'America/New_York')::date - 2), ((now() at time zone 'America/New_York')::date + 1))$c$);
select cron.schedule('fr-billing-nightly', '25 9 * * *',
  $c$select public.fr_billing_call((date_trunc('month', (now() at time zone 'America/New_York')::date) - interval '10 days')::date, ((now() at time zone 'America/New_York')::date + 1))$c$);

-- owner_home: month.done = FR billing (active invoices dated this month); production estimate kept as month.production
do $$ declare d text := pg_get_functiondef('public.owner_home'::regproc); begin
  d := replace(d, $r$'done', (select coalesce(round(sum(public.visit_production_value(appointment_id, est_value))), 0) from public.sched_appt_value where day >= m0 and day <= t and status = 1),$r$,
    $r$'done', (select coalesce(round(sum(total)), 0) from public.fr_invoices where active and invoice_date >= m0 and invoice_date < t + 1),
      'production', (select coalesce(round(sum(public.visit_production_value(appointment_id, est_value))), 0) from public.sched_appt_value where day >= m0 and day <= t and status = 1),
      'billing_synced_at', (select max(synced_at) from public.fr_invoices),$r$);
  if d not like '%fr_invoices%' then raise exception 'owner_home patch did not apply'; end if;
  execute d;
end $$;
