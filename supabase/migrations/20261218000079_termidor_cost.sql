-- Termidor HE finished-solution cost (Nathan Dec 18 2026: "Use the Termidor HE label. We dilute to 0.125%").
-- Label: 0.125% = 1.6 fl oz concentrate per gallon, so a 79 oz bottle makes ~49.4 gal.
-- Target Specialty $238.58 per bottle / 49.4 gal = $4.83 per finished gallon (pre-tax). Applied live Dec 18.
update materials
   set unit_cost = round(238.58/49.4, 2),
       supplier  = 'Target Specialty: $238.58 per 79 oz bottle; HE label 0.125% = 1.6 fl oz/gal (~49.4 gal finished)'
 where key = 'termidor';
