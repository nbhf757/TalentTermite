-- FieldRoutes job + add-ons on signing (Nathan 2026-12-11). Each price item names the FieldRoutes product (add-on)
-- it becomes. On signing, submit-proposal creates a one-time subscription (General Service, serviceID 1) with the sold
-- lines as add-ons, when app_settings.fr_job.enabled is true. OFF by default so the office never gets a duplicate job;
-- turn it on once Lindsey stops creating the job by hand.
-- Mapping is a DRAFT matched by name against FieldRoutes' product list (pulled 2026-12-11). Unmapped items go on as
-- "Other Services/Repairs" with the item's name. Recurring plans are their own subscriptions, so they stay unmapped.

alter table price_items add column if not exists fr_product_id int;
alter table proposals add column if not exists fr_subscription_id text;
insert into app_settings (key, value) values ('fr_job', '{"enabled": false, "service_id": 1}') on conflict (key) do nothing;

update price_items i set fr_product_id = m.pid from (values
  ('Attic Insulation R-49 (13 in), removal 10 in or less', 258), ('Attic Insulation R-49 (13 in), removal over 10 in', 311),
  ('Attic Insulation Cap (6 in), install only', 257),
  ('Rim Joist', 261), ('Sill Plate (under 8 ft)', 105), ('Band Board (minimum 3 sections)', 106),
  ('Beam', 14), ('Supplemental Beam (6x6x8)', 129), ('Pier Modification / Shim', 150), ('Pier Modification / Rebuild', 150),
  ('Subfloor Section', 18), ('Subfloor Remove & Replace (top down)', 73), ('Pier Rebuild (no footer)', 343),
  ('Pier Rebuild (with footer)', 121), ('Dumpster Fee (large demo)', 87), ('Strong Post', 307), ('Push Pier', 141),
  ('New Crawl Vent', 85), ('New Crawl Door', 15), ('New Crawl Door Access (cut in)', 15), ('New Crawl Door with Frame / Custom', 281),
  ('Misc Hourly Work', 134), ('Permit', 135),
  ('YCS Wood Cleaner', 326), ('Vapor Barrier (10 mil), staked', 114), ('Vapor Barrier (10 mil), taped seams', 114),
  ('Vapor Barrier (45 mil), taped seams', 77), ('Vapor Barrier Install Only', 10), ('Vapor Barrier Removal Only', 62),
  ('Dehumidifier (with electrician)', 275), ('Dehumidifier (no outlet needed)', 276), ('Dehumidifier Swap (no electrician)', 309),
  ('Vent Covers', 162), ('Sump Pump (with electrician)', 313), ('Sump Pump (no electrician)', 314), ('Additional Sump Pump', 314),
  ('Sump Pump Switch Out (no electrician)', 302), ('French Drain (outside)', 283), ('French Drain (inside)', 67),
  ('Screen Crawl Vents', 80), ('Drip Edge (one story)', 265), ('Custom Drip Edge (one story)', 284), ('Siding Shield', 270),
  ('Full Encapsulation (with foam board insulation)', 310), ('Full Encapsulation (no foam board insulation)', 282),
  ('Crawl Space Insulation Install (R19)', 126), ('Crawl Space Insulation Removal', 269), ('Crawl Space Insulation Removal + Install', 127),
  ('Hourly Work (Moisture)', 134),
  ('Termidor HE Termite Treatment', 13), ('Soil Pre-Treatment', 308), ('Fungus/Beetle Treatment', 136),
  ('DSV Fog (under 1,500 sq ft)', 101), ('DSV Fog (over 1,500 sq ft)', 268), ('Rubber Mulch (termite resistant)', 262),
  ('Exclusion (seal entry point)', 82), ('One-Time Pest Service (not advertised)', 74), ('Vinyl Corner Sealing', 336),
  ('Hourly Work (Pest)', 134)
) as m(name, pid) where i.name = m.name and i.fr_product_id is null;
update price_items set fr_product_id = 7 where name ilike 'Floor Joist%' and fr_product_id is null;
