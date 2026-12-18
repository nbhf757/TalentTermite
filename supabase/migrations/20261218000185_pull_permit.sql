-- Pull Permit (Nathan 2026-12-18): piers, any beam work or a Strong Post on any proposal add a $500 "Pull Permit" line
-- automatically (app/src/lib/permit.ts). The existing $800 "Permit" item becomes it, keeping FieldRoutes product 135.
-- permit_required = true puts "Permit in hand" on the job board for every job that has it.
update price_items
   set name = 'Pull Permit', unit_price = 500, permit_required = true,
       description = 'Pull the building permit and schedule the inspections for the structural work.',
       updated_at = now()
 where name = 'Permit' and section = 'foundation';
