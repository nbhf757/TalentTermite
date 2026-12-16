-- Crew bonus: split a shared job's dollars by the items each crew did (Nathan 2026-12-16, picked "Split by items each crew did").
-- A job (sched_appt_value job_anchor) worked by ONE crew: that crew gets its completed days, as before.
-- A job worked by 2+ crews: each item on the ticket gets a value (signed app proposal line total; else the price book price
-- for the FieldRoutes product x quantity, at least the item's minimum; unmatched items get the job's average item value),
-- scaled so the items add up to the sold price. An item goes to the crew whose lead tapped it done on the job card
-- (crew_checkoffs.did on a done or part-done day; split if two crews tapped it). Untapped item value falls back to an even split
-- by completed day, and the job is listed as "tap your items" on the bonus page.

drop function if exists public.crew_job_item_values(text);
-- Takes the anchor visit's fields + job total so it never reads the sched_appt_value view per job (slow).
create or replace function public.crew_job_item_values(p_appt text, p_sub text, p_type text, p_total numeric)
returns table(item text, value numeric, priced boolean)
language sql stable security definer set search_path = public as $$
  with a as (select p_appt appointment_id, p_sub subscription_id, p_type type_name, p_appt anchor),
  tot as (select p_total t),
  names as (select unnest(public.crew_visit_lines_for(a.appointment_id, a.subscription_id, a.type_name, a.anchor)) item from a),
  prop as (
    select l.name item, sum(l.line_total) w from a join sched_subs s on s.subscription_id::text = a.subscription_id
      join proposals p on p.fr_subscription_id::text = s.subscription_id::text and p.signed_at is not null
      join proposal_lines l on l.proposal_id = p.id group by 1),
  addon as (
    select trim(x->>'description') item,
      -- per sq ft / ln ft items: FieldRoutes quantities are often missing (1), so those get the job's average item value instead
      sum(case when pi.unit in ('sf', 'lf') and coalesce(nullif(x->>'quantity', '')::numeric, 0) < 10 then null
        else greatest(coalesce(pi.unit_price, 0) * greatest(coalesce(nullif(x->>'quantity', '')::numeric, 1), 1), coalesce(pi.min_price, 0)) end) w
    from a join sched_subs s on s.subscription_id::text = a.subscription_id
      cross join jsonb_array_elements(coalesce(s.raw->'addOns', '[]'::jsonb)) x
      left join lateral (select p.unit_price, p.min_price, p.unit from price_items p
        where p.active and coalesce(p.unit_price, 0) > 0
          and (p.fr_product_id = nullif(x->>'productID', '')::int
               or p.id in (select f.price_item_id from fr_material_alias f where f.product_id = nullif(x->>'productID', '')::int))
        order by p.fr_product_id = nullif(x->>'productID', '')::int desc limit 1) pi on true
    group by 1),
  w as (select n.item, coalesce(nullif(p.w, 0), nullif(d.w, 0)) w from names n left join prop p on p.item = n.item left join addon d on d.item = n.item),
  w2 as (select item, coalesce(w, (select avg(w) from w where w is not null), 1) w, w is not null priced from w)
  select item, round((select t from tot) * w / nullif(sum(w) over (), 0), 2), priced from w2 $$;
revoke execute on function public.crew_job_item_values(text, text, text, numeric) from public, anon, authenticated;

-- Production credit per crew for completed work in [p_from, p_to], one row per (job, crew). ids = that crew's visits on the job.
drop function if exists public.crew_job_credit(date, date);
create or replace function public.crew_job_credit(p_from date, p_to date)
returns table(anchor text, crew text, customer text, credit numeric, shared boolean, untapped numeric, crews text[], ids text[])
language sql stable security definer set search_path = public as $$
  with crews as (select jsonb_object_keys(value->'shares') crew from sched_settings where key = 'crew_game'),
  v as materialized (select x.*, coalesce(x.job_anchor, x.appointment_id) anc from sched_appt_value x
        where not x.is_reservice and x.status in (0, 1) and x.day between p_from - 30 and p_to + 30),
  jobs as (select anc from v where status = 1 and day between p_from and p_to and crew in (select crew from crews) group by 1),
  -- the job's whole sold price (every scheduled day, any route) ...
  tot as (select anc, sum(est_value) total, count(*) n_all from v join jobs using (anc) group by 1),
  -- ... is shared only among the bonus crews: days on other routes (e.g. Ian's) don't take a slice
  jv as materialized (select v.* from v join jobs using (anc) where v.crew in (select crew from crews)),
  jc as (select anc, array_agg(distinct crew) cs from jv group by 1),
  -- single-crew jobs: completed days in the window, as before
  nd as (select anc, count(*) n from jv group by 1),
  single as (select v.anc, v.crew, max(v.customer_name) customer, sum(v.est_value * t.n_all / d.n) credit
    from jv v join jc on jc.anc = v.anc join tot t on t.anc = v.anc join nd d on d.anc = v.anc
    where cardinality(jc.cs) = 1 and v.status = 1 and v.day between p_from and p_to group by 1, 2),
  multi as (select jc.anc, a.subscription_id::text sub, a.type_name, t.total
    from jc join v a on a.appointment_id = jc.anc join tot t on t.anc = jc.anc where cardinality(jc.cs) > 1),
  items as materialized (select m.anc, i.item, i.value from multi m cross join lateral public.crew_job_item_values(m.anc, m.sub, m.type_name, m.total) i),
  taps as (select v.anc, v.crew, d.item, 1 part, max(v.day) tday
    from jv v join multi m on m.anc = v.anc join crew_checkoffs c on c.appointment_id = v.appointment_id and c.result in ('done', 'partial')
    cross join unnest(c.did) d(item) where v.day <= p_to group by 1, 2, 3),
  tapped as (select i.anc, t.crew, i.item, t.tday, i.value * t.part / count(*) over (partition by i.anc, i.item) val
    from items i join taps t on t.anc = i.anc and t.item = i.item),
  rest as (select i.anc, sum(i.value) - coalesce((select sum(t.val) from tapped t where t.anc = i.anc), 0) left_over from items i group by 1),
  even as (select v.anc, v.crew, sum(r.left_over / d.n) val from jv v join rest r on r.anc = v.anc join nd d on d.anc = v.anc
    where v.status = 1 and v.day between p_from and p_to group by 1, 2),
  mc as (select anc, crew, sum(val) credit from (select anc, crew, val from tapped where tday between p_from and p_to union all select anc, crew, val from even) z group by 1, 2)
  select anc, crew, customer, round(credit, 2), false, 0::numeric, null::text[], null::text[] from single
  union all
  select mc.anc, mc.crew, (select max(customer_name) from jv where jv.anc = mc.anc), round(mc.credit, 2), true,
    round(greatest((select left_over from rest r where r.anc = mc.anc), 0), 2), (select cs from jc where jc.anc = mc.anc),
    (select array_agg(x.appointment_id order by x.day) from jv x where x.anc = mc.anc and x.crew = mc.crew)
  from mc where mc.crew in (select crew from crews) $$;
revoke execute on function public.crew_job_credit(date, date) from public, anon, authenticated;

-- crew_bonus: production = this crew's job credit; list shared jobs (with this crew's visit ids) so the lead can tap items.
do $$ declare d text := pg_get_functiondef('public.crew_bonus(text,date)'::regprocedure);
  o1 text := 'select coalesce(sum(est_value) filter (where not is_reservice), 0), count(*)';
  o2 text := '''tier'', v_tier, ''next'', v_next,';
begin
  if position(o1 in d) = 0 or position(o2 in d) = 0 then raise exception 'pattern not found'; end if;
  d := replace(d, o1, 'select coalesce((select sum(credit) from public.crew_job_credit(m1, m2) k where k.crew = me), 0), count(*)');
  d := replace(d, o2, '''tier'', v_tier, ''next'', v_next,
    ''shared_jobs'', (select coalesce(jsonb_agg(jsonb_build_object(''customer'', k.customer, ''credit'', round(k.credit), ''untapped'', round(k.untapped), ''ids'', to_jsonb(k.ids),
        ''with'', (select jsonb_agg(c) from unnest(k.crews) c where c <> me)) order by k.untapped desc), ''[]'')
      from public.crew_job_credit(m1, m2) k where k.crew = me and k.shared),');
  execute d;
end $$;
