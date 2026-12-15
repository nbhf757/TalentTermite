-- DRAFT recipes for the crew work items that had none (Nathan 2026-12-15: "yeah do that"). Ranked by crew visits in the last
-- 90 days: wood decay fungi treatment, dehumidifier maintenance, Sentricon installs, exclusion, DSV, piers, strong posts,
-- supplemental beams, band board, fecal removal, YCS, screens, 45 mil liner, sump switch-outs.
-- Every recipe is draft = true (shows * on the Board and proposals) until a lead confirms it in Price book > Materials.
-- Prices: finance/material_unit_costs_2026-11.csv (Walder, Target Specialty, Home Depot invoices). Unpriced = null (office fills in).

-- 1. Materials the list was missing.
insert into public.materials (key, name, unit, unit_cost, supplier, sort_order) values
  ('timbor', 'Tim-bor (by the lb)', 'lb', 3.74, 'Target Specialty ($93.60 / 25 lb pail, Dec 2026)', 205),
  ('ycs', 'YCS Pro Cleaner, 1 gal', 'gal', 31.00, 'Walder (Nov 2026)', 206),
  ('dsv', 'DSV disinfectant, concentrate', 'gal', null, null, 207),
  ('coverall', 'Disposable coverall with hood', 'each', 3.18, 'Target Specialty ($79.50 / 25, Dec 2026)', 208),
  ('vacbag', 'Insul-Vac heavy duty bag', 'each', 1.30, 'Walder ($13 / 10, Nov 2026)', 209),
  ('sentricon', 'Sentricon station (Recruit HD)', 'each', null, null, 195),
  ('xcluder', 'Xcluder fill fabric, 4 in x 10 ft', 'piece', 30.35, 'Target Specialty ($151.73 / 5, Dec 2026)', 285),
  ('gunfoam', 'Gun foam sealant, 24 oz can', 'can', 9.00, 'Walder (DAP Touch n Seal, Nov 2026)', 286),
  ('hwcloth', 'Hardware cloth 1/4 in, 2 x 10 ft roll', 'roll', null, null, 287),
  ('block', 'Concrete block, 8 x 8 x 16', 'each', null, null, 161),
  ('capblock', 'Solid cap block, 4 x 8 x 16', 'each', null, null, 162),
  ('concrete', '80 lb concrete mix', 'bag', 6.28, 'Home Depot (Nov 2026)', 163),
  ('shims', 'Composite shims, pack', 'pack', null, null, 164),
  ('steelpost', 'Adjustable steel post (Strong Post)', 'each', null, null, 165),
  ('lum66', '6 x 6 x 8 treated post', 'each', null, null, 145),
  ('filter', 'Dehumidifier filter, MERV 8', 'each', 26.00, 'Walder (Aprilaire 5881, Nov 2026)', 45)
on conflict (key) do nothing;

-- 2. FieldRoutes products with no price-book item get a hidden, materials-only item (inactive: never offered on proposals).
insert into public.price_items (section, name, unit, unit_price, active, source, description)
select v.section, v.name, 'lump', 0, false, 'materials_only', 'FieldRoutes item; used only to plan and log materials'
from (values
  ('pest', 'Wood Decay Fungi Treatment (FieldRoutes)'),
  ('pest', 'Crawlspace / Attic Exclusion (FieldRoutes)'),
  ('pest', 'Sanitation and Fecal Removal (FieldRoutes)')
) v(section, name)
where not exists (select 1 from public.price_items i where i.name = v.name);

insert into public.fr_material_alias (product_id, price_item_id, note)
select a.pid, i.id, a.note from (values
  (12, 'Wood Decay Fungi Treatment (FieldRoutes)', 'Treatment for Wood Decay Fungi'),
  (65, 'Crawlspace / Attic Exclusion (FieldRoutes)', 'Crawlspace - Exclusion'),
  (63, 'Crawlspace / Attic Exclusion (FieldRoutes)', 'Attic - Exclusion'),
  (23, 'Sanitation and Fecal Removal (FieldRoutes)', 'Sanitation and Fecal Removal'),
  (64, 'Sanitation and Fecal Removal (FieldRoutes)', 'Rodent Fecal-Matter Removal'),
  (118, 'Sentricon (no active termites)', 'Sentricon Install - RE'),
  (324, 'Band Board (minimum 3 sections)', 'Band Board Repair/Replace')
) a(pid, name, note) join public.price_items i on i.name = a.name
on conflict (product_id) do nothing;

-- 3. Single-purpose visits (no add-ons) map by visit type, e.g. a "Sentricon Install" or "Dehumidifier Maintenance" visit.
create table if not exists public.visit_type_material_item (
  type_name text primary key, price_item_id uuid not null references public.price_items(id), qty numeric not null default 1);
alter table public.visit_type_material_item enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'visit_type_material_item' and policyname = 'vtmi_admin') then
    create policy vtmi_admin on public.visit_type_material_item for all using (public.my_role() = 'admin') with check (public.my_role() = 'admin');
  end if;
end $$;
insert into public.visit_type_material_item (type_name, price_item_id)
select t.type_name, i.id from (values
  ('Sentricon Install', 'Sentricon (no active termites)'),
  ('Dehumidifier Maintenance', 'Dehumidifier Maintenance')
) t(type_name, name) join public.price_items i on i.name = t.name
on conflict (type_name) do nothing;

-- 4. The recipes (per unit of the item, plus fixed per job). All DRAFT.
insert into public.price_item_recipe (price_item_id, material_id, qty_per_unit, fixed_qty, draft)
select i.id, m.id, r.per, r.fx, true from (values
  ('Wood Decay Fungi Treatment (FieldRoutes)', 'timbor', 0, 8),        -- ~8 lb Tim-bor for a typical crawl
  ('Wood Decay Fungi Treatment (FieldRoutes)', 'coverall', 0, 2),
  ('Dehumidifier Maintenance', 'filter', 1, 0),
  ('Sentricon (no active termites)', 'sentricon', 20, 0),              -- stations per home; over 400 ln ft below
  ('Sentricon (no active termites, over 400 ln ft)', 'sentricon', 30, 0),
  ('Sentricon Liquid Upgrade (install)', 'sentricon', 20, 0),
  ('Crawlspace / Attic Exclusion (FieldRoutes)', 'xcluder', 1, 0),
  ('Crawlspace / Attic Exclusion (FieldRoutes)', 'gunfoam', 1, 0),
  ('Crawlspace / Attic Exclusion (FieldRoutes)', 'hwcloth', 0.5, 0),
  ('Exclusion (seal entry point)', 'xcluder', 0.5, 0),
  ('Exclusion (seal entry point)', 'gunfoam', 0.5, 0),
  ('DSV Fog (under 1,500 sq ft)', 'dsv', 0, 1),
  ('DSV Fog (under 1,500 sq ft)', 'coverall', 0, 2),
  ('DSV Fog (over 1,500 sq ft)', 'dsv', 0, 2),
  ('DSV Fog (over 1,500 sq ft)', 'coverall', 0, 2),
  ('Sanitation and Fecal Removal (FieldRoutes)', 'vacbag', 0, 3),
  ('Sanitation and Fecal Removal (FieldRoutes)', 'coverall', 0, 2),
  ('Sanitation and Fecal Removal (FieldRoutes)', 'dsv', 0, 1),
  ('Pier Rebuild (with footer)', 'block', 6, 0),
  ('Pier Rebuild (with footer)', 'capblock', 1, 0),
  ('Pier Rebuild (with footer)', 'concrete', 2, 0),
  ('Pier Rebuild (no footer)', 'block', 6, 0),
  ('Pier Rebuild (no footer)', 'capblock', 1, 0),
  ('Pier Modification / Rebuild', 'block', 3, 0),
  ('Pier Modification / Rebuild', 'capblock', 1, 0),
  ('Pier Modification / Shim', 'shims', 1, 0),
  ('Strong Post', 'steelpost', 1, 0),
  ('Strong Post', 'concrete', 2, 0),
  ('Supplemental Beam (6x6x8)', 'lum66', 1, 0),
  ('Supplemental Beam (6x6x8)', 'steelpost', 2, 0),
  ('Supplemental Beam (6x6x8)', 'concrete', 4, 0),
  ('Band Board (minimum 3 sections)', 'lum210', 0.5, 0),              -- one section ~8 ft = half a 2x10x16
  ('Band Board (minimum 3 sections)', 'screws', 0.2, 0),
  ('YCS Wood Cleaner', 'ycs', 0.005, 0),                              -- ~200 sq ft per gallon
  ('Screen Crawl Vents', 'hwcloth', 0.25, 0),
  ('Vapor Barrier (45 mil), taped seams', 'liner45', 0.000958, 0),
  ('Vapor Barrier (45 mil), taped seams', 'tape', 0.0006, 0),
  ('Vapor Barrier (45 mil), taped seams', 'stakes', 0.000667, 0),
  ('Sump Pump Switch Out (no electrician)', 'pump', 1, 0)
) r(item, mkey, per, fx)
join public.price_items i on i.name = r.item
join public.materials m on m.key = r.mkey
where not exists (select 1 from public.price_item_recipe x where x.price_item_id = i.id and x.material_id = m.id);

-- 5. The crew sheet: a single-purpose visit uses its visit type's mapped item (qty from the map) for planned materials.
create or replace function public.crew_visit_material_items(p_appointment text)
returns table (item text, sort bigint, material_id uuid, material text, unit text, planned numeric, msort int)
language sql stable security definer set search_path = public as $$
  with a as (select v.appointment_id, v.subscription_id::text sub, v.type_name, v.job_anchor from sched_appt_value v where v.appointment_id = p_appointment),
  subs as (
    select 1 ord, s.* from a join sched_subs s on s.subscription_id::text = a.sub
    union all
    select 2, s.* from a join sched_appts f on f.appointment_id = a.job_anchor join sched_subs s on s.subscription_id = f.subscription_id
    where a.job_anchor is not null and a.job_anchor <> a.appointment_id),
  prop as (
    select l.name item, l.sort_order::bigint sort, l.price_item_id, l.qty, l.unit
    from proposals p join proposal_lines l on l.proposal_id = p.id
    where p.id = (select p2.id from subs s join proposals p2 on p2.fr_subscription_id::text = s.subscription_id::text and p2.signed_at is not null
                  order by s.ord, p2.signed_at desc limit 1)
      and coalesce(l.line_total, 0) >= 0 and trim(coalesce(l.name, '')) <> '' and l.name !~* 'discount'),
  canon as (
    select distinct on (i.fr_product_id) i.fr_product_id pid, i.id, i.unit
    from price_items i where i.fr_product_id is not null and i.active
    order by i.fr_product_id, exists (select 1 from price_item_recipe r where r.price_item_id = i.id) desc, i.name),
  frsub as (select s.raw from subs s where jsonb_array_length(coalesce(s.raw->'addOns', '[]'::jsonb)) > 0 order by s.ord limit 1),
  fr as (
    select trim(x->>'description') item, min((x->>'addOnID')::bigint) sort,
           coalesce(al.price_item_id, c.id) price_item_id,
           sum(coalesce(nullif(x->>'quantity', '')::numeric, 1)) qty, coalesce(ai.unit, c.unit) unit
    from frsub, jsonb_array_elements(frsub.raw->'addOns') x
    left join fr_material_alias al on al.product_id = (x->>'productID')::int
    left join price_items ai on ai.id = al.price_item_id
    left join canon c on c.pid = (x->>'productID')::int
    where trim(coalesce(x->>'description', '')) <> '' and x->>'description' !~* 'discount'
      and coalesce(nullif(x->>'amount', '')::numeric, 0) >= 0
      and not exists (select 1 from pnl_product_rules r where r.product_id = x->>'productID' and r.no_materials)
    group by 1, 3, 5),
  items as (
    select item, sort, price_item_id, qty, unit from prop
    union all
    select item, sort, price_item_id, case when unit in ('sf', 'lf') and qty <= 1 then null else qty end, unit from fr where not exists (select 1 from prop)
    union all  -- single-purpose visits (Sentricon install, dehumidifier service, ...) are their own one item
    select trim(a.type_name), 0::bigint, t.price_item_id, t.qty, null::text from a
    left join visit_type_material_item t on t.type_name = trim(a.type_name)
    where not exists (select 1 from prop) and not exists (select 1 from fr))
  select i.item, i.sort, m.id, m.name, m.unit,
         case when r.price_item_id is null then null when i.qty is null and r.fixed_qty = 0 then null
              else ceil(round(coalesce(i.qty, 0) * r.qty_per_unit + r.fixed_qty, 4)) end,
         m.sort_order
  from items i
  left join price_item_recipe r on r.price_item_id = i.price_item_id
  left join materials m on m.id = r.material_id and m.active is not false
$$;
revoke execute on function public.crew_visit_material_items(text) from public, anon, authenticated;
