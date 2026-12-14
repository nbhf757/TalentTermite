-- Agent recruitment lists on the WDIs tab (Nathan 2026-12-14: "Corry agent recruitment list (ones that have done first time
-- inspections tagged with his name) and same thing for Jared"). A recruiter's first-time inspections are booked in FieldRoutes as
-- their own TMR service type ("TMR- Corry Special" 1498, "TMR- Artie Special" 1496). Jared has no type of his own yet: add a row
-- here once the office creates one and his list fills in by itself.
create table if not exists public.wdi_recruiters (type_id text primary key, recruiter text not null, sort int not null default 100);
alter table public.wdi_recruiters enable row level security;
create policy wdi_recruiters_read on public.wdi_recruiters for select using (public.my_role() in ('admin','manager','office'));
create policy wdi_recruiters_admin on public.wdi_recruiters for all using (public.my_role() = 'admin') with check (public.my_role() = 'admin');
insert into public.wdi_recruiters (type_id, recruiter, sort) values ('1498', 'Corry Scott', 1), ('1496', 'Artie Arredondo', 3)
  on conflict (type_id) do nothing;

-- Per recruiter: every agent with one of their special WDIs, and what that agent has sent since (any WDI type).
create or replace function public.wdi_recruitment()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare res jsonb;
begin
  if public.my_role() not in ('admin', 'manager', 'office') then raise exception 'not allowed'; end if;
  with w as (select * from public.wdi_agent_inspections),
  sp as (select w.*, r.recruiter from w join public.wdi_recruiters r on r.type_id = w.type_id),
  agents as (
    select sp.recruiter, sp.flag_id, f.code as agent, f.description as brokerage,
      min(sp.day) as first_special, count(*) as specials,
      (select count(*) from w w2 where w2.flag_id = sp.flag_id and w2.day >= min(sp.day)) as wdis_since,
      (select count(*) from w w2 where w2.flag_id = sp.flag_id and w2.day >= min(sp.day) and w2.type_id not in (select type_id from public.wdi_recruiters)) as regular_since,
      (select count(*) from w w2 where w2.flag_id = sp.flag_id and w2.day < min(sp.day) and w2.day >= min(sp.day) - 365) as before_12,
      (select max(day) from w w2 where w2.flag_id = sp.flag_id) as last_wdi
    from sp join public.fr_flags f on f.flag_id = sp.flag_id
    group by sp.recruiter, sp.flag_id, f.code, f.description),
  untagged as (
    select sp.recruiter, sp.day, sp.customer_id, c.name, c.address, c.city
    from sp left join public.sched_customers c on c.customer_id = sp.customer_id where sp.flag_id is null)
  select jsonb_build_object(
    'recruiters', (select coalesce(jsonb_agg(jsonb_build_object(
        'recruiter', r.recruiter, 'type_id', r.type_id,
        'specials', (select count(*) from sp where sp.type_id = r.type_id),
        'agents', (select coalesce(jsonb_agg(to_jsonb(a) - 'recruiter' order by a.first_special desc, a.agent), '[]') from agents a where a.recruiter = r.recruiter),
        'untagged', (select coalesce(jsonb_agg(to_jsonb(u) - 'recruiter' order by u.day desc), '[]') from untagged u where u.recruiter = r.recruiter)
      ) order by r.sort, r.recruiter), '[]') from public.wdi_recruiters r),
    'flags_checked_through', (select max(checked_at) from public.fr_customer_flags_checked)
  ) into res;
  return res;
end $$;
revoke all on function public.wdi_recruitment() from public, anon;
grant execute on function public.wdi_recruitment() to authenticated;
