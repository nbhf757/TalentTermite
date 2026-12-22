-- Custom item (Ricky's feedback, Nathan 2026-12-22 "Yes, rep types the price"): one per Work group. The rep writes
-- what will be done and types the whole price; the app prices it from the line's customPrice, never from unit_price.
-- submit-proposal emails Nathan + John for every proposal saved with one. APPLY AT DEPLOY (the live app would list it at $0).
insert into price_items (section, name, description, unit, qty_source, waste_factor, unit_price, warranty_text, active, sort_order, rep_notes, source)
select s, 'Custom item', 'Custom work as described.', 'lump', 'manual', 1, 0, null, true, 990, 'Write what we will do and type the price', 'custom_2026-12-22'
  from unnest(array['foundation', 'moisture', 'pest']) s
 where not exists (select 1 from price_items p where p.name = 'Custom item' and p.section = s);
