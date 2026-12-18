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
