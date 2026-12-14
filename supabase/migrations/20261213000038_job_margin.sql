-- Job margin by month (Nathan 2026-12-13, modeled on Heartwood FieldView's Job Reporting). ADMIN ONLY: uses crew loaded pay rates.
-- Revenue  = FieldRoutes invoice subtotal (pre-tax) for the job's crew tickets (read-only copy in pnl_tickets, synced by job-pnl-sync).
-- Labor    = GPS on-site hours per job (job_site_visits) x crew headcount x loaded $/person-hour, plus truck $/hour.
-- Materials= app proposal BOM (when the proposal is linked to the FR job), hand-added costs, or "no materials" products only.
-- A job is counted only when BOTH labor and materials are known. Everything else is listed as left out, with the reason.
-- A job = one FieldRoutes subscription at one customer (one-time crew work); tickets with no subscription stand alone.
-- A job lands in the month its work finished (margin needs the whole job; a multi-day job is not split across months).
-- Crew GPS time at the customer from 3 weeks before to 2 weeks after the invoiced visits counts toward the job (prep and helper days).

-- FieldRoutes invoices + line items for crew jobs (read-only copy, synced by edge fn job-pnl-sync). Admin only.
create table if not exists public.pnl_tickets (
  ticket_id text primary key, appointment_id text, customer_id text, subscription_id text, service_day date,
  total numeric, subtotal numeric, service_charge numeric, balance numeric, invoice_date timestamptz,
  items jsonb not null default '[]', synced_at timestamptz default now());
create index if not exists pnl_tickets_appt on public.pnl_tickets(appointment_id);
alter table public.pnl_tickets enable row level security;
create policy pnl_tickets_admin on public.pnl_tickets for select using (public.my_role() = 'admin');

create or replace function public.pnl_call(body jsonb) returns bigint language sql security definer set search_path = public as $$
  select net.http_post(url := 'https://twfqqacjsthstlywiice.supabase.co/functions/v1/job-pnl-sync', body := body,
    headers := jsonb_build_object('Content-Type','application/json','x-sync-key',(select value from public.app_secrets where key='sched_sync')),
    timeout_milliseconds := 150000) $$;
revoke execute on function public.pnl_call(jsonb) from public, anon, authenticated;

create table if not exists public.pnl_crew_rates (
  crew text primary key,                 -- as in trucks.crew / job_site_visits.crew
  headcount numeric(4,1) not null,       -- people when the whole crew is on one job
  person_rate numeric(8,2) not null,     -- loaded $ per person-hour: gross incl. bonus x 1.0765 + WC + health
  truck_rate numeric(8,2) not null default 10.90,  -- $ per truck-hour on site (fuel, R&M, insurance, depreciation)
  note text, updated_at timestamptz default now());
alter table public.pnl_crew_rates enable row level security;
create policy pnl_crew_rates_admin on public.pnl_crew_rates for all using (public.my_role() = 'admin') with check (public.my_role() = 'admin');
-- finance/loaded_labor_adders_2026-12-13.md: 2026 YTD gross/worked hr (incl. bonus) x 1.0765 + WC class $/hr + health ~$2.75. 401k match not included yet.
insert into public.pnl_crew_rates (crew, headcount, person_rate, note) values
  ('Sonic (Nelson)', 3, 44.18, '$37.90 x 1.0765 + WC 9014 $0.63 + health $2.75'),
  ('Will''s Crew', 3, 53.89, '$45.72 x 1.0765 + WC 5479 $1.92 + health $2.75'),
  ('Wood crew (Kyle)', 3, 44.68, '$36.77 x 1.0765 + WC 5645 $2.35 + health $2.75'),
  ('Burke (floater)', 1, 44.18, 'Sonic rate until Burke''s own is set; WC 9014')
on conflict (crew) do nothing;

-- FieldRoutes products that carry no materials (removal, debris, discounts). A job made only of these needs no materials cost.
create table if not exists public.pnl_product_rules (
  product_id text primary key, description text, no_materials boolean not null default false, note text, updated_at timestamptz default now());
alter table public.pnl_product_rules enable row level security;
create policy pnl_product_rules_admin on public.pnl_product_rules for all using (public.my_role() = 'admin') with check (public.my_role() = 'admin');
insert into public.pnl_product_rules (product_id, description, no_materials) values
  ('9','Removal of Debris',true),('269','R-19 Insulation Removal',true),('113','Vapor Barrier Removal RE',true),('79','Crawlspace Clean-out',true),
  ('139','Demo',true),('70','Discount',true),('189','Service Discount',true),('185','Manager Discount',true),('61','Military Discount',true),
  ('293','Real Estate Agent Discount',true),('108','Preferred Customer Discount',true)
on conflict (product_id) do nothing;

-- Hand-added costs (FieldView's "review" list): materials receipts, electrician, dumpster, commission... per job.
create table if not exists public.pnl_job_costs (
  id bigserial primary key, job_key text not null, kind text not null check (kind in ('materials','other')),
  amount numeric(12,2) not null, note text, added_by uuid default auth.uid(), added_at timestamptz default now(),
  reviewed_by uuid, reviewed_at timestamptz);
create index if not exists pnl_job_costs_job on public.pnl_job_costs(job_key);
alter table public.pnl_job_costs enable row level security;
create policy pnl_job_costs_admin on public.pnl_job_costs for all using (public.my_role() = 'admin') with check (public.my_role() = 'admin');

-- One row per job.
create or replace view public.pnl_job with (security_invoker = true) as
with tk0 as (
  select t.*, nullif(nullif(nullif(t.subscription_id,''),'0'),'-1') as sub, coalesce(a.type_name, '') ilike 'Reservice%' as is_reservice,
         a.type_name, a.tech_name, a.address as appt_address, coalesce(a.serviced_by_name, a.tech_name) as lead
  from pnl_tickets t left join gps_fr_appts a on a.appointment_id = t.appointment_id
), subjobs as (
  select customer_id, sub, sum(subtotal) as revenue, min(service_day) as d1, max(service_day) as d2
  from tk0 where sub is not null and not is_reservice group by 1, 2
), tk as (
  -- Work tickets at one customer within a few weeks are one job: they join the biggest job there (extra days, add-ons, a second
  -- subscription sold the same week). A reservice stays with its own subscription's job (callback cost lands on the job it fixes).
  select t.*, case when t.is_reservice then coalesce(t.sub, 't' || t.ticket_id)
                   else coalesce((select s.sub from subjobs s where s.customer_id = t.customer_id and t.service_day between s.d1 - 21 and s.d2 + 14
                                  order by s.revenue desc, abs(t.service_day - s.d2) limit 1), t.sub, 't' || t.ticket_id) end as sub_key
  from tk0 t
), items as (
  select t.customer_id || ':' || t.sub_key as job_key,
         jsonb_agg(distinct i->>'product_id') as products, string_agg(distinct i->>'description', ', ') as work
  from tk t cross join lateral jsonb_array_elements(t.items) i group by 1
), jobs as (
  select t.customer_id || ':' || t.sub_key as job_key, t.customer_id, t.sub_key,
         sum(t.subtotal) as revenue, sum(t.balance) as balance,
         min(t.service_day) as first_day, max(t.service_day) as last_ticket_day,
         coalesce(max(t.service_day) filter (where not t.is_reservice), max(t.service_day)) as last_work_day,
         array_agg(t.appointment_id) filter (where t.appointment_id is not null) as appts,
         (array_agg(t.type_name order by t.subtotal desc nulls last))[1] as job_type,
         (array_agg(t.lead order by t.subtotal desc nulls last))[1] as lead,
         max(t.appt_address) as appt_address, count(*) as visits_billed,
         count(*) filter (where t.is_reservice) as reservices,
         max(it.products::text)::jsonb as products, max(it.work) as work
  from tk t left join items it on it.job_key = t.customer_id || ':' || t.sub_key
  group by 1, 2, 3
), vis as (   -- each crew visit goes to one job: its own appointment first, else the same customer's job nearest in time (helper crews)
  select distinct on (v.id) v.id, j.job_key, v.day, v.raven_id, v.crew, v.minutes
  from job_site_visits v
  join pnl_crew_rates r on r.crew = v.crew
  join jobs j on j.customer_id = v.fr_customer_id
    and (v.fr_appointment_id = any(j.appts) or v.day between j.first_day - 21 and j.last_ticket_day + 14)
  order by v.id, (v.fr_appointment_id = any(j.appts)) desc, abs(v.day - j.last_ticket_day)
), truck_job_day as (
  select job_key, day, crew, raven_id, sum(minutes) as minutes from vis group by 1, 2, 3, 4
), trucks_out as (   -- how many of a crew's trucks were at jobs that day (Sonic sometimes splits into two trucks)
  select day, crew, count(distinct raven_id) as n from truck_job_day group by 1, 2
), crew_job_day as (
  select d.job_key, d.day, d.crew, max(d.minutes) as minutes, sum(d.minutes) as truck_minutes, count(*) as trucks_here, o.n as trucks_out
  from truck_job_day d join trucks_out o using (day, crew) group by d.job_key, d.day, d.crew, o.n
), labor as (
  select c.job_key,
         round(sum(c.minutes) / 60.0, 2) as crew_hours,
         round(sum(c.minutes / 60.0 * least(r.headcount, r.headcount * c.trucks_here::numeric / c.trucks_out)), 2) as person_hours,
         round(sum(c.minutes / 60.0 * least(r.headcount, r.headcount * c.trucks_here::numeric / c.trucks_out) * r.person_rate + c.truck_minutes / 60.0 * r.truck_rate), 2) as labor_cost,
         max(c.day) as last_crew_day, count(distinct c.day) as crew_days,
         string_agg(distinct c.crew, ', ') as crews
  from crew_job_day c join pnl_crew_rates r using (crew) group by 1
), app as (   -- app proposals linked to the FieldRoutes job (fr_subscription_id is set when the app creates the FR job)
  select p.fr_subscription_id as sub_key, sum(pc.material_cost) as material_cost, sum(pc.other_cost) as other_cost, bool_and(pc.complete) as complete
  from proposals p join proposal_costing pc on pc.proposal_id = p.id
  where p.fr_subscription_id is not null and p.status = 'signed' group by 1
), hand as (
  select job_key, sum(amount) filter (where kind = 'materials') as materials, sum(amount) filter (where kind = 'other') as other,
         count(*) filter (where reviewed_at is null) as unreviewed
  from pnl_job_costs group by 1
)
select j.job_key, j.customer_id, c.name as customer_name, coalesce(c.address, j.appt_address) as address, c.city, j.job_type, j.lead, j.work,
       j.revenue, j.balance, j.first_day, j.last_work_day as last_day,
       date_trunc('month', j.last_work_day)::date as month,   -- month the work finished (a later callback doesn't move the job)
       j.visits_billed, j.reservices, l.crews, l.crew_days, l.crew_hours, l.person_hours, l.labor_cost,
       case when h.materials is not null then 'hand'
            when a.complete then 'app'
            when j.no_materials_only then 'none_needed'
       end as materials_source,
       coalesce(h.materials, case when a.complete then a.material_cost end, case when j.no_materials_only then 0 end) as material_cost,
       coalesce(h.other, 0) + coalesce(case when a.complete then a.other_cost end, 0) as other_cost,
       coalesce(h.unreviewed, 0) as unreviewed_costs,
       case when j.revenue <= 0 then 'no_charge'
            when l.labor_cost is null then 'no_labor'
            when h.materials is null and not coalesce(a.complete, false) and not j.no_materials_only then 'no_materials'
            else 'counted' end as status,
       round(j.revenue - coalesce(l.labor_cost, 0), 2) as labor_margin
from (select j0.*,
             -- every invoice line is a no-materials product (an invoice with no lines does not qualify)
             coalesce(jsonb_array_length(j0.products), 0) > 0 and not exists (
               select 1 from jsonb_array_elements_text(j0.products) p
               where not exists (select 1 from pnl_product_rules r where r.product_id = p and r.no_materials)) as no_materials_only
      from jobs j0) j
left join labor l using (job_key)
left join app a on a.sub_key = j.sub_key
left join hand h using (job_key)
left join sched_customers c on c.customer_id = j.customer_id
-- Crew jobs only: GPS shows a crew truck there, or a crew member is the FieldRoutes tech (pest-route one-offs are left out of this view).
where l.labor_cost is not null
   or j.lead ~* '(Nelson Clement|Mike Johnson|Michael Younger|William Silva|Anthony Williams|Jimmie Ervin|Kyle Wagoner|Zach Trimm|Ed Higgins|Burke Newmiller|Ian Shiner)';

-- Nightly: refresh the last 45 days of crew invoices (balances change as customers pay). Read-only FieldRoutes calls.
create or replace function public.pnl_sync_nightly() returns void language sql security definer set search_path = public as $$
  select public.pnl_call(jsonb_build_object('mode','tickets','from',(current_date - 45)::text,'to',current_date::text)); $$;
revoke execute on function public.pnl_sync_nightly() from public, anon, authenticated;
select cron.schedule('pnl-nightly', '40 10 * * *', 'select public.pnl_sync_nightly()');
