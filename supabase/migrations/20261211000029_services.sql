-- Service-level costing, Phase 0 (Nathan 2026-12-11: "Yes, build the 12 services").
-- INTERNAL ONLY: the customer's proposal is unchanged (packages + one total). Services are a reporting label between
-- the price items and the departments (sections), so cost and margin can be shown per service:
-- price item -> service -> department. Mapping is a DRAFT for Nathan and John to correct in the price editor later.

create table if not exists services (
  key text primary key,
  name text not null,
  department text not null,          -- foundation / moisture / pest / attic / recurring / general
  sort_order int not null default 0
);
alter table services enable row level security;
create policy services_read on services for select to authenticated using (my_role() is not null);
create policy services_admin on services for all to authenticated using (my_role() = 'admin') with check (my_role() = 'admin');

insert into services (key, name, department, sort_order) values
  ('encapsulation',   'Encapsulation',                 'moisture',   10),
  ('vapor_barrier',   'Vapor barrier',                 'moisture',   20),
  ('dehumidifier',    'Dehumidifier',                  'moisture',   30),
  ('crawl_insulation','Crawl space insulation',        'moisture',   40),
  ('drainage',        'Drainage, sump and water control','moisture', 50),
  ('beams_piers',     'Beams, piers and posts',        'foundation', 60),
  ('joists_subfloor', 'Joists, sill, band and subfloor','foundation',70),
  ('doors_vents',     'Crawl doors and vents',         'foundation', 80),
  ('termite',         'Termite',                       'pest',       90),
  ('fungus_wood',     'Fungus and wood treatment',     'pest',      100),
  ('attic',           'Attic',                         'attic',     110),
  ('pest_mosquito',   'Pest and mosquito',             'pest',      120),
  ('general',         'General labor, permits and fees','general',  130)
on conflict (key) do update set name = excluded.name, department = excluded.department, sort_order = excluded.sort_order;

alter table price_items add column if not exists service text references services(key);
alter table proposal_lines add column if not exists service text references services(key);

-- Draft mapping by item name (live price book, 2026-12-11).
update price_items set service = case
  when name ilike 'Full Encapsulation%' or name = 'Encapsulation Warranty' then 'encapsulation'
  when name ilike 'Vapor Barrier%' then 'vapor_barrier'
  when name ilike 'Dehumidifier%' then 'dehumidifier'
  when name ilike 'Crawl Space Insulation%' then 'crawl_insulation'
  when name ilike '%Sump Pump%' or name ilike 'French Drain%' or name ilike '%Drip Edge%' or name = 'Siding Shield' then 'drainage'
  when name ilike '%Beam%' or name ilike 'Pier %' or name in ('Strong Post','Push Pier') then 'beams_piers'
  when name ilike '%Joist%' or name ilike 'Band Board%' or name ilike 'Subfloor%' or name ilike 'Sill Plate%' then 'joists_subfloor'
  when name ilike 'New Crawl%' or name in ('Vent Covers','Screen Crawl Vents') then 'doors_vents'
  when name ilike 'Termidor%' or name = 'Soil Pre-Treatment' or name ilike 'Rubber Mulch%' or name ilike 'Sentricon%' or name = 'Termite Warranty' then 'termite'
  when name = 'YCS Wood Cleaner' or name = 'Fungus/Beetle Treatment' or name ilike 'DSV Fog%' then 'fungus_wood'
  when section = 'attic' then 'attic'
  when name ilike 'Exclusion%' or name ilike 'One-Time Pest%' or name = 'Vinyl Corner Sealing' or name ilike 'Mosquito%'
    or name ilike 'Talent %' or name = 'Hourly Work (Pest)' then 'pest_mosquito'
  else 'general'
end
where service is null;

-- Each saved line keeps the service its item had when sold (so later re-mapping never rewrites history silently).
update proposal_lines l set service = i.service from price_items i where i.id = l.price_item_id and l.service is null;

create or replace function public.proposal_line_service() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.service is null and new.price_item_id is not null then
    select service into new.service from price_items where id = new.price_item_id;
  end if;
  if new.service is null then new.service := 'general'; end if;
  return new;
end $$;
create trigger proposal_lines_service before insert on proposal_lines for each row execute function public.proposal_line_service();

-- Estimated revenue, cost and margin per service on each proposal (admin-only through the base tables' rules).
-- Revenue: the proposal total spread over its lines by list-price share, so discounts land on every service.
-- Known gap: when a customer declines a whole package by email, its lines stay on the proposal; the shares
-- are then taken over all lines. Materials use the line's own recipe quantity (not rounded to whole units per job).
create or replace view public.proposal_service_estimate with (security_invoker = true) as
with s as (select * from cost_settings limit 1),
lines as (
  select l.proposal_id, l.id as line_id, coalesce(l.service, 'general') as service, l.qty, l.line_total, l.price_item_id,
         sum(l.line_total) over (partition by l.proposal_id) as lines_sum
  from proposal_lines l where l.qty > 0
),
mat as (
  select ln.line_id, sum((ln.qty * r.qty_per_unit + r.fixed_qty) * m.unit_cost) as cost, bool_or(m.unit_cost is null) as missing
  from lines ln join price_item_recipe r on r.price_item_id = ln.price_item_id join materials m on m.id = r.material_id
  group by ln.line_id
)
select ln.proposal_id, p.number, p.status, p.signed_at, ln.service, sv.name as service_name, sv.department,
       round(sum(case when ln.lines_sum > 0 then ln.line_total / ln.lines_sum * p.total else 0 end), 2) as revenue,
       round(sum(coalesce(mt.cost, 0)) * (1 + (select material_tax_pct from s) / 100), 2) as material_cost,
       round(sum(ln.qty * coalesce(e.person_hours_per_unit, 0) + coalesce(e.person_hours_fixed, 0)), 2) as person_hours,
       round(sum(ln.qty * coalesce(e.person_hours_per_unit, 0) + coalesce(e.person_hours_fixed, 0)) * (select labor_cost_per_person_hour from s), 2) as labor_cost,
       round(sum(ln.qty * coalesce(e.other_cost_per_unit, 0)), 2) as other_cost,
       bool_or(coalesce(mt.missing, false) or e.price_item_id is null) as incomplete
from lines ln
join proposals p on p.id = ln.proposal_id
left join services sv on sv.key = ln.service
left join mat mt on mt.line_id = ln.line_id
left join price_item_estimate e on e.price_item_id = ln.price_item_id
group by ln.proposal_id, p.number, p.status, p.signed_at, ln.service, sv.name, sv.department;

-- Margin per service across all signed work (for the owner view / dashboard).
create or replace view public.service_margin_estimate with (security_invoker = true) as
select service, service_name, department, count(distinct proposal_id) as jobs,
       sum(revenue) as revenue, sum(material_cost + labor_cost + other_cost) as est_cost,
       sum(revenue) - sum(material_cost + labor_cost + other_cost) as est_margin,
       case when sum(revenue) > 0 then round(100 * (sum(revenue) - sum(material_cost + labor_cost + other_cost)) / sum(revenue), 1) end as est_margin_pct,
       bool_or(incomplete) as any_incomplete
from proposal_service_estimate where status = 'signed'
group by service, service_name, department;
