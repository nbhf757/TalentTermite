-- Price update from Nathan's ArcSite product export (2026-12-04). Applied live; previous prices kept in
-- price_items_backup_20261204. app/src/data/fallback_prices.json updated to match.
create table if not exists price_items_backup_20261204 as select * from price_items;
alter table price_items_backup_20261204 enable row level security;
with u(name, price) as (values
 ('Dehumidifier (no outlet needed)', 3165), ('Dehumidifier (with electrician)', 3985), ('Dehumidifier Swap (no electrician)', 1990),
 ('Sump Pump (no electrician)', 2850), ('Full Encapsulation (with foam board insulation)', 16.50), ('Full Encapsulation (no foam board insulation)', 10.80),
 ('Vapor Barrier (10 mil), taped seams', 1.65), ('Custom Drip Edge (one story)', 16.50))
update price_items p set unit_price = u.price, source = 'arcsite_2026-12-04', updated_at = now() from u where p.name = u.name;
update price_items set unit_price = 3.60, active = true, rep_notes = 'GEO Pro 45 mil with hydro-wicking fibers that move water from wet areas to dry.', source = 'arcsite_2026-12-04', updated_at = now() where name = 'Vapor Barrier (45 mil), taped seams';
update price_items set initial_price = 200, recurring_price = 59, unit_price = 59, source = 'arcsite_2026-12-04', updated_at = now() where name = 'Talent Plus';
update price_items set initial_price = 225, recurring_price = 89, unit_price = 89, source = 'arcsite_2026-12-04', updated_at = now() where name = 'Talent Premium';
-- 18 new items (YCS wood cleaner, sump switch out, exclusion, vinyl corner sealing, mosquito one-time, Solar Snap x2,
-- supplemental beam, rim joist, pier mod shim/rebuild, pier rebuild no/with footer, strong post, push pier,
-- crawl door cut-in, permit, Sentricon liquid upgrade) were inserted live with source 'arcsite_2026-12-04';
-- see fallback_prices.json for their full rows.
-- Nathan 2026-12-04: joists priced by size (11 items 'Floor Joist <size>', recipes/estimates copied from Floor Joist);
-- band board 'Band Board (minimum 3 sections)' $75 each, min $225 (Nathan correction). Old 'Floor Joist' and the two
-- band board items deactivated (applied live).
