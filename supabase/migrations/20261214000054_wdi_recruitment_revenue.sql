-- Recruitment lists: WDI revenue per agent (Nathan 2026-12-14: "total count of WDI revenue (exclude the inspection fee) for the agents
-- on each of their lists. So we can see new WDI revenue brought in").
-- Revenue = FieldRoutes subscriptions (contract value, else initial total) added on the customer of one of the agent's WDIs since their
-- first special, from 7 days before to 120 days after that WDI. Left out: the inspection fee itself (every TMR inspection type, the
-- specials, Annual Inspection 1012/1497) and sales cancelled before any work was done.
create or replace function public.wdi_recruit_revenue(p_flag_id text, p_from date)
returns table (revenue numeric, jobs bigint) language sql stable security definer set search_path = public as $$
  with w as (select customer_id, day from public.wdi_agent_inspections where flag_id = p_flag_id and day >= p_from),
  s as (
    select distinct s.subscription_id, s.value from public.sales_subs s join w on w.customer_id = s.customer_id
    where s.date_added::date between w.day - 7 and w.day + 120
      and s.service_id not in ('4','5','21','34','35','49','62','1496','1498','1012','1497')
      and coalesce(s.value, 0) > 0
      and not (s.initial_status = 'Cancelled' and s.last_completed is null))
  select coalesce(sum(value), 0), count(*) from s
$$;
revoke all on function public.wdi_recruit_revenue(text, date) from public, anon, authenticated;

create or replace function public.wdi_recruitment()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare res jsonb;
begin
  if public.my_role() not in ('admin', 'manager', 'office') then raise exception 'not allowed'; end if;
  with w as (select * from public.wdi_agent_inspections),
  sp as (select w.*, r.recruiter from w join public.wdi_recruiters r on r.type_id = w.type_id),
  agents0 as (
    select sp.recruiter, sp.flag_id, f.code as agent, f.description as brokerage,
      min(sp.day) as first_special, count(*) as specials,
      (select count(*) from w w2 where w2.flag_id = sp.flag_id and w2.day >= min(sp.day)) as wdis_since,
      (select count(*) from w w2 where w2.flag_id = sp.flag_id and w2.day >= min(sp.day) and w2.type_id not in (select type_id from public.wdi_recruiters)) as regular_since,
      (select count(*) from w w2 where w2.flag_id = sp.flag_id and w2.day < min(sp.day) and w2.day >= min(sp.day) - 365) as before_12,
      (select max(day) from w w2 where w2.flag_id = sp.flag_id) as last_wdi
    from sp join public.fr_flags f on f.flag_id = sp.flag_id
    group by sp.recruiter, sp.flag_id, f.code, f.description),
  agents as (select a.*, rv.revenue, rv.jobs from agents0 a cross join lateral public.wdi_recruit_revenue(a.flag_id, a.first_special) rv),
  untagged as (
    select sp.recruiter, sp.day, sp.customer_id, c.name, c.address, c.city
    from sp left join public.sched_customers c on c.customer_id = sp.customer_id where sp.flag_id is null)
  select jsonb_build_object(
    'recruiters', (select coalesce(jsonb_agg(jsonb_build_object(
        'recruiter', r.recruiter, 'type_id', r.type_id,
        'specials', (select count(*) from sp where sp.type_id = r.type_id),
        'revenue', (select coalesce(sum(a.revenue), 0) from agents a where a.recruiter = r.recruiter),
        'jobs', (select coalesce(sum(a.jobs), 0) from agents a where a.recruiter = r.recruiter),
        'agents', (select coalesce(jsonb_agg(to_jsonb(a) - 'recruiter' order by a.first_special desc, a.agent), '[]') from agents a where a.recruiter = r.recruiter),
        'untagged', (select coalesce(jsonb_agg(to_jsonb(u) - 'recruiter' order by u.day desc), '[]') from untagged u where u.recruiter = r.recruiter)
      ) order by r.sort, r.recruiter), '[]') from public.wdi_recruiters r),
    'flags_checked_through', (select max(checked_at) from public.fr_customer_flags_checked)
  ) into res;
  return res;
end $$;
