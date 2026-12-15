-- Nathan's edits to the draft recipes (Materials check doc, 2026-12-15 4:10 PM ET). Still DRAFT until the leads check them.
-- Piers: 4 block (not 6/3) + cap; with footer also 2 bags concrete + mortar mix. Strong posts and supplemental beams sit on
-- drainage rock, not concrete; supplemental beam posts are charged separately (no steel posts in its recipe).
-- Band board: half a 2x8x8 per section. Coveralls are Tyvek suits (~$12) for fungi and fecal jobs; DSV uses reusable cloth
-- (no coveralls). Sentricon stations come by the case; one case covers a home under 400 ln ft.

insert into public.materials (key, name, unit, unit_cost, supplier, sort_order) values
  ('mortar', 'Mortar mix, 80 lb bag', 'bag', null, null, 164),
  ('rock', 'Drainage rock, bag', 'bag', null, null, 166)
on conflict (key) do nothing;
update public.materials set name = 'Tyvek coverall suit', unit_cost = 12.00, supplier = 'Nathan estimate (Dec 2026)' where key = 'coverall';
update public.materials set name = 'Sentricon stations, case (covers a home under 400 ln ft)', unit = 'case', unit_cost = 200.00, supplier = 'Nathan (Dec 2026, per case)' where key = 'sentricon';

with fix(item, mkey, per, fx) as (values
  ('Pier Rebuild (with footer)', 'block', 4, 0),
  ('Pier Rebuild (no footer)', 'block', 4, 0),
  ('Pier Modification / Rebuild', 'block', 4, 0),
  ('Sentricon (no active termites)', 'sentricon', 1, 0),
  ('Sentricon (no active termites, over 400 ln ft)', 'sentricon', 2, 0),
  ('Sentricon Liquid Upgrade (install)', 'sentricon', 1, 0)
)
update public.price_item_recipe r set qty_per_unit = f.per, fixed_qty = f.fx, draft = true
from fix f join public.price_items i on i.name = f.item join public.materials m on m.key = f.mkey
where r.price_item_id = i.id and r.material_id = m.id;

delete from public.price_item_recipe r using public.price_items i, public.materials m
where r.price_item_id = i.id and r.material_id = m.id and (i.name, m.key) in (
  ('Strong Post', 'concrete'), ('Supplemental Beam (6x6x8)', 'concrete'), ('Supplemental Beam (6x6x8)', 'steelpost'),
  ('Band Board (minimum 3 sections)', 'lum210'),
  ('DSV Fog (under 1,500 sq ft)', 'coverall'), ('DSV Fog (over 1,500 sq ft)', 'coverall'));

insert into public.price_item_recipe (price_item_id, material_id, qty_per_unit, fixed_qty, draft)
select i.id, m.id, v.per, v.fx, true from (values
  ('Pier Rebuild (with footer)', 'mortar', 1, 0),
  ('Strong Post', 'rock', 2, 0),
  ('Supplemental Beam (6x6x8)', 'rock', 4, 0),
  ('Band Board (minimum 3 sections)', 'lum28', 0.5, 0)
) v(item, mkey, per, fx)
join public.price_items i on i.name = v.item join public.materials m on m.key = v.mkey
where not exists (select 1 from public.price_item_recipe x where x.price_item_id = i.id and x.material_id = m.id);
