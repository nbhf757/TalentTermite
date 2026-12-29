-- Lindsey (app feedback, Dec 23 2026): untagged Specials should drop off the list once the agent tag is added in FieldRoutes. LIVE Dec 23 2026.
-- Before: a customer's tags were re-read once a day and only for 21 days after the WDI, so an older Special never left the list.
-- Now: untagged Specials (any age) and other untagged WDIs from the last 60 days are re-read hourly in the workday;
-- every other untagged WDI is re-read nightly, whatever its age. Tagged customers keep the old rule. Read-only against FieldRoutes.
create or replace function public.wdi_flag_todo(p_limit int default 1500)
returns table (customer_id text) language sql stable security definer set search_path = public as $$
  with c as (
    select w.customer_id, max(w.day) as last_day, bool_or(w.flag_id is null) as untagged,
      bool_or(w.type_id in (select r.type_id from public.wdi_recruiters r)) as special
    from public.wdi_agent_inspections w where w.customer_id <> '' group by w.customer_id)
  select c.customer_id from c
  left join public.fr_customer_flags_checked k on k.customer_id = c.customer_id
  where k.checked_at is null
     or (c.untagged and (c.special or c.last_day >= current_date - 60) and k.checked_at < now() - interval '50 minutes')
     or ((c.untagged or c.last_day >= current_date - 21) and k.checked_at < now() - interval '20 hours')
  order by k.checked_at nulls first, c.last_day desc
  limit p_limit
$$;
revoke all on function public.wdi_flag_todo(int) from public, anon, authenticated;
grant execute on function public.wdi_flag_todo(int) to service_role;

-- 7:50 AM to 6:50 PM ET (8:50 to 7:50 in summer), Monday to Saturday.
select cron.schedule('wdi-flags-hourly', '50 12-23 * * 1-6', $$select public.sales_call('{"mode":"flags","limit":1500}'::jsonb)$$);
