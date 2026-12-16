-- Crew bonus: days on a non-crew route (e.g. Ian's) (Nathan 2026-12-16: "Ian does some work himself").
-- Such a day keeps its even share as Ian's (not crew production) unless a crew truck's GPS shows that crew at the house
-- that day; then that crew gets the day. Every scheduled day counts in the even split again.
create or replace function public.crew_job_credit(p_from date, p_to date)
returns table(anchor text, crew text, customer text, credit numeric, shared boolean, untapped numeric, crews text[], ids text[])
language sql stable security definer set search_path = public as $$
  with crews as (select jsonb_object_keys(value->'shares') crew from sched_settings where key = 'crew_game'),
  v0 as materialized (select x.*, coalesce(x.job_anchor, x.appointment_id) anc from sched_appt_value x
        where not x.is_reservice and x.status in (0, 1) and x.day between p_from - 30 and p_to + 30),
  -- effective crew: the scheduled crew if it's a bonus crew, else a bonus crew whose truck GPS was at the house that day
  v as materialized (select v0.*, case when v0.crew in (select crew from crews) then v0.crew when v0.crew_kind in ('pest', 'wdi') then null else (
      select k.crew from job_site_visits g join crews k on g.crew = k.crew or g.crew like k.crew || ' (%'
      where g.day = v0.day and not coalesce(g.parked_overnight, false)
        and (g.fr_appointment_id = v0.appointment_id or g.fr_customer_id = v0.customer_id)
      group by k.crew order by sum(g.minutes) desc limit 1) end eff from v0),
  jobs as (select anc from v where status = 1 and day between p_from and p_to and eff is not null group by 1),
  jv as materialized (select v.* from v join jobs using (anc)),
  tot as (select anc, sum(est_value) total, count(*) n from jv group by 1),
  jc as (select anc, array_agg(distinct eff) filter (where eff is not null) cs from jv group by 1),
  single as (select v.anc, v.eff crew, max(v.customer_name) customer, sum(v.est_value) credit
    from jv v join jc on jc.anc = v.anc where cardinality(jc.cs) = 1 and v.eff is not null and v.status = 1 and v.day between p_from and p_to group by 1, 2),
  multi as (select jc.anc, a.subscription_id::text sub, a.type_name, t.total
    from jc join jv a on a.appointment_id = jc.anc join tot t on t.anc = jc.anc where cardinality(jc.cs) > 1),
  items as materialized (select m.anc, i.item, i.value from multi m cross join lateral public.crew_job_item_values(m.anc, m.sub, m.type_name, m.total) i),
  taps as (select v.anc, v.eff crew, d.item, max(v.day) tday
    from jv v join multi m on m.anc = v.anc join crew_checkoffs c on c.appointment_id = v.appointment_id and c.result in ('done', 'partial')
    cross join unnest(c.did) d(item) where v.eff is not null and v.day <= p_to group by 1, 2, 3),
  tapped as (select i.anc, t.crew, i.item, t.tday, i.value / count(*) over (partition by i.anc, i.item) val
    from items i join taps t on t.anc = i.anc and t.item = i.item),
  rest as (select i.anc, sum(i.value) - coalesce((select sum(t.val) from tapped t where t.anc = i.anc), 0) left_over from items i group by 1),
  even as (select v.anc, v.eff crew, sum(r.left_over / t.n) val from jv v join rest r on r.anc = v.anc join tot t on t.anc = v.anc
    where v.eff is not null and v.status = 1 and v.day between p_from and p_to group by 1, 2),
  mc as (select anc, crew, sum(val) credit from (select anc, crew, val from tapped where tday between p_from and p_to union all select anc, crew, val from even) z group by 1, 2)
  select anc, crew, customer, round(credit, 2), false, 0::numeric, null::text[], null::text[] from single
  union all
  select mc.anc, mc.crew, (select max(customer_name) from jv where jv.anc = mc.anc), round(mc.credit, 2), true,
    round(greatest((select left_over from rest r where r.anc = mc.anc), 0), 2), (select cs from jc where jc.anc = mc.anc),
    (select array_agg(x.appointment_id order by x.day) from jv x where x.anc = mc.anc and x.eff = mc.crew)
  from mc $$;
revoke execute on function public.crew_job_credit(date, date) from public, anon, authenticated;
