-- "Suggested recipe" from crew logs (Nathan 2026-12-15): each log row now remembers the price-book item it was for and that
-- item's quantity on the job, so the Materials editor can show what crews actually used per unit (or per job) next to the recipe.
-- crew_visit_material_items_v2 is the one definition; the old name stays as a thin wrapper.

alter table public.crew_material_use add column if not exists price_item_id uuid references public.price_items(id);
alter table public.crew_material_use add column if not exists item_qty numeric;

create or replace function public.crew_visit_material_items_v2(p_appointment text)
returns table (item text, sort bigint, material_id uuid, material text, unit text, planned numeric, msort int, price_item_id uuid, item_qty numeric)
language sql stable security definer set search_path = public as $$
  with a as (select v.appointment_id, v.subscription_id::text sub, v.type_name, v.job_anchor from sched_appt_value v where v.appointment_id = p_appointment),
  subs as (
    select 1 ord, s.* from a join sched_subs s on s.subscription_id::text = a.sub
    union all
    select 2, s.* from a join sched_appts f on f.appointment_id = a.job_anchor join sched_subs s on s.subscription_id = f.subscription_id
    where a.job_anchor is not null and a.job_anchor <> a.appointment_id),
  prop as (
    select l.name item, l.sort_order::bigint sort, l.price_item_id, l.qty, l.unit
    from proposals p join proposal_lines l on l.proposal_id = p.id
    where p.id = (select p2.id from subs s join proposals p2 on p2.fr_subscription_id::text = s.subscription_id::text and p2.signed_at is not null
                  order by s.ord, p2.signed_at desc limit 1)
      and coalesce(l.line_total, 0) >= 0 and trim(coalesce(l.name, '')) <> '' and l.name !~* 'discount'),
  canon as (
    select distinct on (i.fr_product_id) i.fr_product_id pid, i.id, i.unit
    from price_items i where i.fr_product_id is not null and i.active
    order by i.fr_product_id, exists (select 1 from price_item_recipe r where r.price_item_id = i.id) desc, i.name),
  frsub as (select s.raw from subs s where jsonb_array_length(coalesce(s.raw->'addOns', '[]'::jsonb)) > 0 order by s.ord limit 1),
  fr as (
    select trim(x->>'description') item, min((x->>'addOnID')::bigint) sort,
           coalesce(al.price_item_id, c.id) price_item_id,
           sum(coalesce(nullif(x->>'quantity', '')::numeric, 1)) qty, coalesce(ai.unit, c.unit) unit
    from frsub, jsonb_array_elements(frsub.raw->'addOns') x
    left join fr_material_alias al on al.product_id = (x->>'productID')::int
    left join price_items ai on ai.id = al.price_item_id
    left join canon c on c.pid = (x->>'productID')::int
    where trim(coalesce(x->>'description', '')) <> '' and x->>'description' !~* 'discount'
      and coalesce(nullif(x->>'amount', '')::numeric, 0) >= 0
      and not exists (select 1 from pnl_product_rules r where r.product_id = x->>'productID' and r.no_materials)
    group by 1, 3, 5),
  items as (
    select item, sort, price_item_id, qty, unit from prop
    union all
    select item, sort, price_item_id, case when unit in ('sf', 'lf') and qty <= 1 then null else qty end, unit from fr where not exists (select 1 from prop)
    union all  -- single-purpose visits are their own one item (visit type map gives the price item)
    select trim(a.type_name), 0::bigint, t.price_item_id, t.qty, null::text from a
    left join visit_type_material_item t on t.type_name = trim(a.type_name)
    where not exists (select 1 from prop) and not exists (select 1 from fr))
  select i.item, i.sort, m.id, m.name, m.unit,
         case when r.price_item_id is null then null when i.qty is null and r.fixed_qty = 0 then null
              else ceil(round(coalesce(i.qty, 0) * r.qty_per_unit + r.fixed_qty, 4)) end,
         m.sort_order, i.price_item_id, i.qty
  from items i
  left join price_item_recipe r on r.price_item_id = i.price_item_id
  left join materials m on m.id = r.material_id and m.active is not false
$$;
revoke execute on function public.crew_visit_material_items_v2(text) from public, anon, authenticated;

create or replace function public.crew_visit_material_items(p_appointment text)
returns table (item text, sort bigint, material_id uuid, material text, unit text, planned numeric, msort int)
language sql stable security definer set search_path = public as $$
  select item, sort, material_id, material, unit, planned, msort from public.crew_visit_material_items_v2(p_appointment) $$;
revoke execute on function public.crew_visit_material_items(text) from public, anon, authenticated;

create or replace function public.crew_log_materials(p_appointment text, p_rows jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  a record;
  me text := (select crew from crew_leads where user_id = auth.uid());
  office boolean := public.my_role() in ('admin', 'manager', 'office');
  back int := coalesce((select (value->>'checkoff_days_back')::int from sched_settings where key = 'crew_game'), 3);
  today date := (now() at time zone 'America/New_York')::date;
begin
  select appointment_id, day, crew, coalesce(job_anchor, appointment_id) job_key into a from sched_appt_value where appointment_id = p_appointment;
  if a is null then raise exception 'That visit is not on the schedule.'; end if;
  if not office and (me is null or me <> a.crew) then raise exception 'That visit is not on your crew''s schedule.'; end if;
  if not office and (a.day > today or a.day < today - back) then raise exception 'You can log materials for today and the last % days.', back; end if;
  delete from crew_material_use where appointment_id = p_appointment;
  insert into crew_material_use (appointment_id, job_key, crew, day, for_item, material_id, other_name, unit, qty, price_item_id, item_qty)
  select p_appointment, a.job_key, a.crew, a.day, nullif(trim(r->>'for_item'), ''),
         m.id, case when m.id is null then nullif(trim(r->>'name'), '') end,
         case when m.id is null then nullif(trim(r->>'unit'), '') end,
         round((r->>'qty')::numeric, 2), it.price_item_id, it.item_qty
  from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) r
  left join materials m on m.id = nullif(r->>'id', '')::uuid
  left join lateral (select distinct x.price_item_id, x.item_qty from public.crew_visit_material_items_v2(p_appointment) x
                     where x.item = trim(r->>'for_item') and x.price_item_id is not null limit 1) it on true
  where coalesce(nullif(r->>'qty', '')::numeric, 0) > 0
    and (m.id is not null or nullif(trim(r->>'name'), '') is not null);
  insert into crew_material_visits (appointment_id, job_key, crew, day) values (p_appointment, a.job_key, a.crew, a.day)
  on conflict (appointment_id) do update set by_user = auth.uid(), at = now();
end $$;
revoke execute on function public.crew_log_materials(text, jsonb) from public, anon;
grant execute on function public.crew_log_materials(text, jsonb) to authenticated;

-- What crews actually used, per price-book item and material (admin only). A job counts once per item (days summed); a job
-- that logged the item but not this material counts as 0 for it. per_unit = total used / total item quantity (jobs with a size).
create or replace function public.recipe_suggestions()
returns table (price_item_id uuid, material_id uuid, jobs int, per_unit numeric, per_job numeric)
language sql stable security definer set search_path = public as $$
  with u as (select * from crew_material_use where price_item_id is not null and public.my_role() = 'admin'),
  jobs as (select job_key, price_item_id, max(item_qty) item_qty from u group by 1, 2),
  mats as (select distinct price_item_id, material_id from u where material_id is not null),
  per as (
    select j.job_key, j.price_item_id, j.item_qty, m.material_id,
           coalesce((select sum(x.qty) from u x where x.job_key = j.job_key and x.price_item_id = j.price_item_id and x.material_id = m.material_id), 0) q
    from jobs j join mats m on m.price_item_id = j.price_item_id)
  select price_item_id, material_id, count(*)::int,
         round(sum(q) filter (where item_qty > 0) / nullif(sum(item_qty) filter (where item_qty > 0), 0), 4),
         round(avg(q), 2)
  from per group by 1, 2 $$;
revoke execute on function public.recipe_suggestions() from public, anon;
grant execute on function public.recipe_suggestions() to authenticated;
