-- Interior spot treatment and wall foam (Ricky Schmitt feedback 2026-12-28; Nathan 2026-12-29: "$275 stand alone, but allow
-- reps to modify pricing for just those two"). The app lets reps change the price on these two only (pricing.ts REP_PRICED).
insert into public.price_items (section, name, description, unit, qty_source, waste_factor, unit_price, warranty_text, active, sort_order, source, service, re_only, permit_required)
select 'pest', v.name, v.description, 'lump', 'manual', 1, 275, null, true, v.sort_order, 'nathan_2026-12-29', 'termite', false, false
from (values
  ('Interior Termite Spot Treatment', 'Treat the active termite area inside the home. This treats the spots treated only; it is not a whole-home termite treatment.', 15),
  ('Termite Wall Foam Treatment', 'Inject termite foam into the wall voids where termites are active, to reach termites inside the walls. This treats the walls treated only.', 16)
) as v(name, description, sort_order)
where not exists (select 1 from public.price_items p where p.name = v.name);
