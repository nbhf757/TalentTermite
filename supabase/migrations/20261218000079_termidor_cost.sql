-- Termidor HE finished-solution cost (Nathan Dec 18 2026: "Use the Termidor HE label. We dilute to 0.125%").
-- Label: 0.125% = 1.6 fl oz concentrate per gallon, so a 79 oz bottle makes ~49.4 gal.
-- Target Specialty $238.58 per bottle / 49.4 gal = $4.83 per finished gallon (pre-tax). Applied live Dec 18.
update materials
   set unit_cost = round(238.58/49.4, 2),
       supplier  = 'Target Specialty: $238.58 per 79 oz bottle; HE label 0.125% = 1.6 fl oz/gal (~49.4 gal finished)'
 where key = 'termidor';

-- Nathan's price sheet re-upload Dec 18: Bora-Care $89.06/gal, DSV $35.59/gal (concentrate, pre-tax). Applied live.
update materials set unit_cost = 89.06, supplier = 'Nathan price sheet Dec 18 2026' where key = 'boracare';
update materials set unit_cost = 35.59, supplier = 'Nathan price sheet Dec 18 2026' where key = 'dsv';

-- John Dec 18: Edmondson drain job (appt 1060358) used 2 in PVC, not 9 rolls of perforated pipe; stone was 10 bags.
-- New catalog item (no cost yet; Home Depot price pending) and the crew row moved onto it (qty 9 read as 10 ft sticks).
insert into materials (key, name, unit, unit_cost, active, sort_order, supplier)
values ('pvc2', '2 in PVC pipe, 10 ft stick', 'piece', null, true, 121,
        'Added Dec 18 2026: Vanguard used it on Edmondson drain (per John); needs a Home Depot price')
on conflict (key) do nothing;
update crew_material_use set material_id = (select id from materials where key = 'pvc2')
 where appointment_id = '1060358' and material_id = (select id from materials where key = 'drainpipe');
