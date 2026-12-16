-- Job margin: sales cost per job (Nathan 2026-12-15: "Sales and commission costs in the job margin").
-- Each crew job's FieldRoutes subscription has a seller (soldBy). Cost = job revenue x that rep's rates x payroll tax load:
--   commission_pct = 2026 commissions paid (Commonwealth payroll, YTD through the 12/4/2026 check) / 2026 FieldRoutes sold $
--                    (sales_rep_sold, Jan 1-Nov 28, cancelled-and-never-done left out);
--   base_pct       = the rep's salary + bonus + draw over the same sold $, only for homeowner sales reps (WDI inspectors'
--                    salary pays for inspections, not crew-job sales).
-- Admin-editable on the Margin page. A seller with no row (crew leads, office, former staff) costs $0 and is shown as such.
create table if not exists public.pnl_rep_rates (
  employee_id text primary key, name text not null,
  commission_pct numeric(6,3) not null default 0 check (commission_pct between 0 and 100),
  base_pct numeric(6,3) not null default 0 check (base_pct between 0 and 100),
  payroll_load numeric(6,4) not null default 1.0765,   -- employer FICA on commission and pay
  note text, updated_at timestamptz default now());
alter table public.pnl_rep_rates enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'pnl_rep_rates' and policyname = 'pnl_rep_rates_admin') then
    create policy pnl_rep_rates_admin on public.pnl_rep_rates for all using (public.my_role() = 'admin') with check (public.my_role() = 'admin');
  end if; end $$;
revoke all on public.pnl_rep_rates from anon;
insert into public.pnl_rep_rates (employee_id, name, commission_pct, base_pct, note) values
  ('10382','Ricky Schmitt',22.92,1.53,'Commissions $265,516 + salary/bonus $17,711 YTD on $1,158,319 sold'),
  ('10045','Tyler Jackson',10.56,3.76,'Commissions $86,413 + salary/bonus $30,776 YTD on $818,445 sold'),
  ('10691','Bishop Pearce',11.71,3.91,'Commissions $57,846 + salary/bonus $19,330 YTD on $493,882 sold'),
  ('10663','Jared Creech',12.92,4.32,'Commissions $62,757 + salary/bonus/draw $20,970 YTD on $485,667 sold'),
  ('10006','Chuck Roach',1.63,0,'WDI inspector: commissions $2,227 YTD on $136,582 sold; salary is inspection pay'),
  ('10701','William Rodriguez',0.10,0,'WDI inspector: commissions $139 YTD on $135,245 sold'),
  ('10708','Cody Weagly',0,0,'WDI inspector: no commissions YTD')
on conflict (employee_id) do nothing;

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
), crewlog as (   -- crew lead material logs (Nathan 2026-12-15): a log belongs to the job whose billed visits include the visit or its multi-day job's first visit
  select distinct on (u.id) j.job_key, u.appointment_id, u.qty, m.unit_cost, u.material_id
  from crew_material_use u left join materials m on m.id = u.material_id
  join jobs j on u.appointment_id = any(j.appts) or u.job_key = any(j.appts)
  order by u.id, (u.appointment_id = any(j.appts)) desc
), crewvis as (
  select distinct on (v.appointment_id) j.job_key, v.appointment_id
  from crew_material_visits v join jobs j on v.appointment_id = any(j.appts) or v.job_key = any(j.appts)
  order by v.appointment_id, (v.appointment_id = any(j.appts)) desc
), crew as (
  select cv.job_key, count(*) as logged_visits,
         coalesce((select round(sum(cl.qty * cl.unit_cost) * (1 + coalesce((select material_tax_pct from cost_settings limit 1), 0) / 100), 2)
                   from crewlog cl where cl.job_key = cv.job_key), 0) as cost,
         (select count(*) from crewlog cl where cl.job_key = cv.job_key and cl.unit_cost is null) as uncosted
  from crewvis cv group by 1
)
select j.job_key, j.customer_id, c.name as customer_name, coalesce(c.address, j.appt_address) as address, c.city, j.job_type, j.lead, j.work,
       j.revenue, j.balance, j.first_day, j.last_work_day as last_day,
       date_trunc('month', j.last_work_day)::date as month,   -- month the work finished (a later callback doesn't move the job)
       j.visits_billed, j.reservices, l.crews, l.crew_days, l.crew_hours, l.person_hours, l.labor_cost,
       case when h.materials is not null then 'hand'
            when cr.job_key is not null then 'crew'
            when a.complete then 'app'
            when j.no_materials_only then 'none_needed'
            when mf.pct is not null and l.labor_cost is not null and j.revenue > 0 then 'estimate'
       end as materials_source,
       coalesce(h.materials, cr.cost, case when a.complete then a.material_cost end, case when j.no_materials_only then 0 end,
                case when l.labor_cost is not null and j.revenue > 0 then round(j.revenue * mf.pct / 100, 2) end) as material_cost,
       coalesce(h.other, 0) + coalesce(case when a.complete then a.other_cost end, 0) as other_cost,
       coalesce(h.unreviewed, 0) as unreviewed_costs,
       case when j.revenue <= 0 then 'no_charge'
            when l.labor_cost is null then 'no_labor'
            when h.materials is null and cr.job_key is null and not coalesce(a.complete, false) and not j.no_materials_only and mf.pct is null then 'no_materials'
            else 'counted' end as status,
       round(j.revenue - coalesce(l.labor_cost, 0), 2) as labor_margin,
       mf.family as material_family, mf.label as material_family_label, mf.pct as material_pct,
       cr.logged_visits as crew_logged_visits, cr.uncosted as crew_uncosted_items,
       -- Sales cost (Nathan 2026-12-15): the FieldRoutes seller of the job's subscription x that rep's rates, with payroll tax.
       ss.sold_by, coalesce(rr.name, fe.name) as rep_name,
       round(case when j.revenue > 0 then j.revenue * coalesce(rr.commission_pct, 0) / 100 * coalesce(rr.payroll_load, 1) else 0 end, 2) as commission_cost,
       round(case when j.revenue > 0 then j.revenue * coalesce(rr.base_pct, 0) / 100 * coalesce(rr.payroll_load, 1) else 0 end, 2) as rep_pay_cost,
       case when ss.sold_by is null then 'no_seller' when rr.employee_id is null then 'no_rate' else 'rate' end as sales_source
from (select j0.*,
             -- every invoice line is a no-materials product (an invoice with no lines does not qualify)
             coalesce(jsonb_array_length(j0.products), 0) > 0 and not exists (
               select 1 from jsonb_array_elements_text(j0.products) p
               where not exists (select 1 from pnl_product_rules r where r.product_id = p and r.no_materials)) as no_materials_only
      from jobs j0) j
left join labor l using (job_key)
left join app a on a.sub_key = j.sub_key
left join hand h using (job_key)
left join crew cr on cr.job_key = j.job_key
-- Estimated materials (Nathan 2026-12-13): the job's invoice lines pick a work family; the main work wins (lowest sort),
-- so a crawl encapsulation that also got a few Sentricon stations is costed as encapsulation. No family on the lines -> fall back to the job type.
left join lateral (
  select m.family, m.label, m.pct from pnl_material_rates m
  where m.family = coalesce(
    (select r.family from jsonb_array_elements_text(j.products) p join pnl_product_rules r on r.product_id = p
       join pnl_material_rates m2 on m2.family = r.family where r.family is not null order by m2.sort limit 1),
    case when j.job_type ilike '%attic%' then 'attic' when j.job_type ilike '%crawl%' then 'vapor_barrier'
         when j.job_type ilike 'TMR%' then 'structural' when j.job_type ilike 'Sentricon%' then 'sentricon'
         when j.job_type ilike 'Dehumidifier%' or j.job_type ilike 'Encapsulation Warranty%' then 'dehu_service' else 'other' end)
) mf on true
left join sched_customers c on c.customer_id = j.customer_id
left join sales_subs ss on ss.subscription_id = j.sub_key
left join pnl_rep_rates rr on rr.employee_id = ss.sold_by
left join fr_employees fe on fe.employee_id = ss.sold_by
-- Crew jobs only: GPS shows a crew truck there, or a crew member is the FieldRoutes tech (pest-route one-offs are left out of this view).
where l.labor_cost is not null
   or j.lead ~* '(Nelson Clement|Mike Johnson|Michael Younger|William Silva|Anthony Williams|Jimmie Ervin|Kyle Wagoner|Zach Trimm|Ed Higgins|Burke Newmiller|Ian Shiner)';
