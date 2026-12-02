-- Material costs and recipes are owner/admin data: reps and office must not read them (job-costing plan, 2026-12-02).
-- The BOM is built server-side with the service role, so nothing in the rep app needs these.
alter policy mat_read on materials using (my_role() = 'admin');
alter policy recipe_read on price_item_recipe using (my_role() = 'admin');
