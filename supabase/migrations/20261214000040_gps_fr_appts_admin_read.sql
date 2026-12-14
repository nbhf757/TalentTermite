-- Fix (Dec 14 2026): the Margin page's pnl_job view is security_invoker and reads gps_fr_appts, which had RLS with no policy
-- and no grant, so admins got "permission denied for table gps_fr_appts". Admins only; everyone else still sees nothing.
grant select on public.gps_fr_appts to authenticated;
do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'gps_fr_appts' and policyname = 'gps_fr_appts_admin_read') then
    create policy gps_fr_appts_admin_read on public.gps_fr_appts for select to authenticated using (public.my_role() = 'admin');
  end if; end $$;
