-- Crew logins can't read the price book or customers (Nathan 2026-12-14: lock the price book). Reps keep read access because
-- quoting needs prices; the Prices screen stays admin-only. Applied live Dec 14.
alter policy price_read on public.price_items using (public.my_role() in ('rep','manager','office','admin'));
alter policy services_read on public.services using (public.my_role() in ('rep','manager','office','admin'));
alter policy rules_read on public.suggestion_rules using (public.my_role() in ('rep','manager','office','admin'));
alter policy cust_rw on public.customers using (public.my_role() in ('rep','manager','office','admin')) with check (public.my_role() in ('rep','manager','office','admin'));
