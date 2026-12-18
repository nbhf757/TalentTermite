-- Material purchase costs from Nathan (materials_missing_cost_2026-12-17.csv). Unit fixes he noted:
--  #57 stone is bought by the bag ($6.28), not the ton: recipes go 0.05 ton/lf -> 2 bags/lf (about 50 lb bags, 40 per ton).
--  Drain pipe is Hydroway from Walder, $280 per 150 ft roll: recipe 0.0105 roll/lf (100 ft + 5%) -> 0.007 roll/lf.
--  Cellulose is a 40 lb bag ($14.46): recipe quantities x 25/40.
--  Drip edge metal is $189 per 50 ft roll -> $37.80 per 10 ft piece (unit stays "piece").
-- Left blank (Nathan to answer): 6x6x8 post (CSV had our charge, $625, not cost), Bora-Care, DSV, Termidor per gallon of
-- finished solution (he gave $238.58 per bottle; gallons per bottle needed).
update public.materials m set unit_cost = v.cost, supplier = v.sup, name = coalesce(v.newname, m.name), unit = coalesce(v.newunit, m.unit)
from (values
  ('stone', 6.28, 'Nathan (Dec 2026)', '#57 stone, bag', 'bag'),
  ('drainpipe', 280.00, 'Walder, Hydroway (Nathan, Dec 2026)', '4 in perforated drain pipe with sock (Hydroway), 150 ft roll', null),
  ('pump', 160.00, 'Nathan (Dec 2026)', null, null),
  ('basin', 110.00, 'Nathan (Dec 2026)', null, null),
  ('discharge', 38.78, 'Nathan (Dec 2026)', null, null),
  ('block', 2.41, 'Nathan (Dec 2026)', null, null),
  ('capblock', 2.79, 'Nathan (Dec 2026)', null, null),
  ('mortar', 6.63, 'Nathan (Dec 2026)', null, null),
  ('steelpost', 162.00, 'Nathan (Dec 2026)', null, null),
  ('rock', 6.28, 'Nathan (Dec 2026)', null, null),
  ('liner45', 275.00, 'Nathan (Dec 2026)', null, null),
  ('fabric', 19.99, 'Nathan (Dec 2026)', null, null),
  ('cellulose', 14.46, 'Nathan (Dec 2026)', 'Blown cellulose insulation, 40 lb bag', null),
  ('foam', 34.00, 'Nathan (Dec 2026)', null, null),
  ('supports', 22.00, 'Nathan (Dec 2026)', null, null),
  ('hwcloth', 28.98, 'Nathan (Dec 2026)', null, null),
  ('vent', 38.90, 'Nathan (Dec 2026)', null, null),
  ('metal', 37.80, 'Nathan ($189 per 50 ft roll, Dec 2026)', null, null),
  ('screws', 16.53, 'Nathan (Dec 2026)', null, null),
  ('adhesive', 6.73, 'Nathan (Dec 2026)', null, null),
  ('shims', 2.23, 'Nathan (Dec 2026)', null, null),
  ('mulch', 5.37, 'Nathan (Dec 2026)', null, null),
  ('weed', 18.43, 'Nathan (Dec 2026)', null, null)
) v(key, cost, sup, newname, newunit)
where m.key = v.key;

update public.price_item_recipe r set qty_per_unit = case m.key
    when 'stone' then r.qty_per_unit * 40
    when 'drainpipe' then round(r.qty_per_unit * 100 / 150, 6)
    when 'cellulose' then round(r.qty_per_unit * 25 / 40, 6) end
from public.materials m
where m.id = r.material_id and m.key in ('stone', 'drainpipe', 'cellulose')
  and not exists (select 1 from public.materials x where x.key = 'stone' and x.unit = 'bag' and m.key = 'stone' and r.qty_per_unit >= 1);
