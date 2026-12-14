-- Job margin: estimated materials by work family (Nathan picked "Estimate by job type, flagged", 2026-12-13).
-- FieldRoutes invoice lines carry no usable cost, so every crew job with GPS labor gets materials = revenue x its family's %.
-- Hand-added costs and app-costed proposals still win over the estimate. Rates are admin-editable and checked against
-- QuickBooks "Supplies and Materials" each month (see the reconciliation on the Margin page).
create table if not exists public.pnl_material_rates (
  family text primary key, label text not null, sort int not null default 0,
  pct numeric(5,2) not null check (pct >= 0 and pct <= 100), note text, updated_at timestamptz default now());
alter table public.pnl_material_rates enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'pnl_material_rates' and policyname = 'pnl_material_rates_admin') then
    create policy pnl_material_rates_admin on public.pnl_material_rates for all using (public.my_role() = 'admin') with check (public.my_role() = 'admin');
  end if; end $$;
insert into public.pnl_material_rates (family, label, sort, pct) values
  -- sort = which family a mixed job counts as (main work first: a crawl job with a few Sentricon stations is encapsulation).
  -- Check Dec 14 2026: Aug-Nov estimate $256K on $1.39M counted crew revenue (18%) vs QuickBooks Supplies and Materials
  -- $340K for the whole company; less ~$45K pest/termite chemical and scaled to the crew revenue GPS covers, that is ~$260K.
  ('encap_dehu','Crawl encapsulation or vapor barrier with dehumidifier',1,22),
  ('structural','Structural wood repair (joists, sill, beams, piers, subfloor)',2,20),
  ('attic','Attic insulation',3,22),
  ('drainage','Drainage, dry well, drip edge',4,15),
  ('vapor_barrier','Vapor barrier and crawl moisture (no dehumidifier)',5,12),
  ('sentricon','Sentricon install',6,25),
  ('exclusion','Exclusion, vents, doors, sanitation',7,8),
  ('treatment','Fungus, beetle and termite treatment',8,5),
  ('other','Other or unknown work',9,15),
  ('dehu_service','Dehumidifier service and warranty visits',10,3)
on conflict (family) do nothing;

alter table public.pnl_product_rules add column if not exists family text references public.pnl_material_rates(family);
insert into public.pnl_product_rules (product_id, family) values
  ('7','structural'),
  ('18','structural'),
  ('14','structural'),
  ('334','structural'),
  ('105','structural'),
  ('121','structural'),
  ('170','structural'),
  ('106','structural'),
  ('150','structural'),
  ('324','structural'),
  ('261','structural'),
  ('129','structural'),
  ('73','structural'),
  ('19','structural'),
  ('151','structural'),
  ('164','structural'),
  ('143','structural'),
  ('245','structural'),
  ('275','encap_dehu'),
  ('71','encap_dehu'),
  ('309','encap_dehu'),
  ('310','encap_dehu'),
  ('11','vapor_barrier'),
  ('86','vapor_barrier'),
  ('114','vapor_barrier'),
  ('38','vapor_barrier'),
  ('303','vapor_barrier'),
  ('72','vapor_barrier'),
  ('98','vapor_barrier'),
  ('127','vapor_barrier'),
  ('126','vapor_barrier'),
  ('311','attic'),
  ('258','attic'),
  ('83','attic'),
  ('283','drainage'),
  ('329','drainage'),
  ('284','drainage'),
  ('118','sentricon'),
  ('279','sentricon'),
  ('82','exclusion'),
  ('65','exclusion'),
  ('63','exclusion'),
  ('15','exclusion'),
  ('281','exclusion'),
  ('162','exclusion'),
  ('80','exclusion'),
  ('102','exclusion'),
  ('85','exclusion'),
  ('23','exclusion'),
  ('101','exclusion'),
  ('268','exclusion'),
  ('64','exclusion'),
  ('104','exclusion'),
  ('326','exclusion'),
  ('336','exclusion'),
  ('12','treatment'),
  ('278','treatment'),
  ('136','treatment'),
  ('17','treatment'),
  ('273','treatment'),
  ('13','treatment'),
  ('100','treatment'),
  ('89','treatment'),
  ('157','treatment'),
  ('158','treatment'),
  ('103','treatment'),
  ('74','treatment'),
  ('134','other')
on conflict (product_id) do update set family = excluded.family where pnl_product_rules.family is null;

-- QuickBooks Supplies and Materials by month (typed in from the P&L; read-only QBO), for the estimate check.
create table if not exists public.pnl_qbo_materials (
  month date primary key, supplies_materials numeric(12,2) not null, total_income numeric(12,2), note text, updated_at timestamptz default now());
alter table public.pnl_qbo_materials enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'pnl_qbo_materials' and policyname = 'pnl_qbo_materials_admin') then
    create policy pnl_qbo_materials_admin on public.pnl_qbo_materials for all using (public.my_role() = 'admin') with check (public.my_role() = 'admin');
  end if; end $$;
insert into public.pnl_qbo_materials (month, supplies_materials, total_income) values
  ('2026-06-01',110412.56,633839),('2026-07-01',89066.17,557412),('2026-08-01',80296.25,572176),
  ('2026-09-01',92712.90,551467),('2026-10-01',51868.16,525365),('2026-11-01',115023.54,509246)
on conflict (month) do nothing;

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
            when mf.pct is not null and l.labor_cost is not null and j.revenue > 0 then 'estimate'
       end as materials_source,
       coalesce(h.materials, case when a.complete then a.material_cost end, case when j.no_materials_only then 0 end,
                case when l.labor_cost is not null and j.revenue > 0 then round(j.revenue * mf.pct / 100, 2) end) as material_cost,
       coalesce(h.other, 0) + coalesce(case when a.complete then a.other_cost end, 0) as other_cost,
       coalesce(h.unreviewed, 0) as unreviewed_costs,
       case when j.revenue <= 0 then 'no_charge'
            when l.labor_cost is null then 'no_labor'
            when h.materials is null and not coalesce(a.complete, false) and not j.no_materials_only and mf.pct is null then 'no_materials'
            else 'counted' end as status,
       round(j.revenue - coalesce(l.labor_cost, 0), 2) as labor_margin,
       mf.family as material_family, mf.label as material_family_label, mf.pct as material_pct
from (select j0.*,
             -- every invoice line is a no-materials product (an invoice with no lines does not qualify)
             coalesce(jsonb_array_length(j0.products), 0) > 0 and not exists (
               select 1 from jsonb_array_elements_text(j0.products) p
               where not exists (select 1 from pnl_product_rules r where r.product_id = p and r.no_materials)) as no_materials_only
      from jobs j0) j
left join labor l using (job_key)
left join app a on a.sub_key = j.sub_key
left join hand h using (job_key)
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
-- Crew jobs only: GPS shows a crew truck there, or a crew member is the FieldRoutes tech (pest-route one-offs are left out of this view).
where l.labor_cost is not null
   or j.lead ~* '(Nelson Clement|Mike Johnson|Michael Younger|William Silva|Anthony Williams|Jimmie Ervin|Kyle Wagoner|Zach Trimm|Ed Higgins|Burke Newmiller|Ian Shiner)';
