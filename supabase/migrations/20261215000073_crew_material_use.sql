-- Crew leads log materials used (Nathan 2026-12-15: "an easy way for them to log material usage ... quick and tied to the actual
-- work in the job that they're doing"). Purpose: real materials per job for job margin instead of the revenue x % estimate.
-- The lead sees the job's own work items (same lines as the "what did you do" chips), each with the materials its recipe
-- plans, prefilled with what's left of the plan. One tap = "used what was planned"; +/- to change; "+ add" for anything else.
-- No dollars ever reach the crew: materials and recipes stay admin-only; these functions return names, units and counts.

create table if not exists public.crew_material_use (
  id bigserial primary key,
  appointment_id text not null,
  job_key text not null,                         -- the multi-day job's first visit (job_anchor), else the visit itself
  crew text not null,
  day date not null,
  for_item text,                                  -- the job's work item it was used for
  material_id uuid references public.materials(id),
  other_name text,                                -- something not in the materials list
  unit text,
  qty numeric(10,2) not null check (qty > 0),
  by_user uuid default auth.uid(),
  at timestamptz not null default now(),
  check (material_id is not null or nullif(trim(other_name), '') is not null)
);
create index if not exists crew_material_use_appt on public.crew_material_use(appointment_id);
create index if not exists crew_material_use_job on public.crew_material_use(job_key);
alter table public.crew_material_use enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'crew_material_use' and policyname = 'crew_material_use_office_read') then
    create policy crew_material_use_office_read on public.crew_material_use for select using (public.my_role() in ('office', 'manager', 'admin'));
  end if;
end $$;
revoke all on public.crew_material_use from anon;

-- The work items of a visit's job with their planned materials (no costs). Items: the signed app proposal's lines for the
-- visit's (or the multi-day job's first visit's) FieldRoutes subscription; else that subscription's FieldRoutes add-ons mapped
-- to the price book (fr_material_alias / price_items.fr_product_id), like board_materials. sq ft / ln ft work FieldRoutes
-- booked as quantity 1 has no size, so its plan is null (the lead types what they used).
create or replace function public.crew_visit_material_items(p_appointment text)
returns table (item text, sort bigint, material_id uuid, material text, unit text, planned numeric, msort int)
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
    union all  -- single-purpose visits (Sentricon install, dehumidifier service, ...) are their own one item
    select trim(a.type_name), 0::bigint, null::uuid, null::numeric, null::text from a where not exists (select 1 from prop) and not exists (select 1 from fr))
  select i.item, i.sort, m.id, m.name, m.unit,
         case when r.price_item_id is null then null when i.qty is null and r.fixed_qty = 0 then null
              else ceil(round(coalesce(i.qty, 0) * r.qty_per_unit + r.fixed_qty, 4)) end,
         m.sort_order
  from items i
  left join price_item_recipe r on r.price_item_id = i.price_item_id
  left join materials m on m.id = r.material_id and m.active is not false
$$;
revoke execute on function public.crew_visit_material_items(text) from public, anon, authenticated;

-- Everything the lead's "Materials used" sheet needs for one visit: the job's items with planned materials, what this visit
-- logged, what other days of the same job logged (so the prefill is what's left of the plan), and the material list for "+ add".
create or replace function public.crew_visit_materials(p_appointment text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  a record;
  me text := (select crew from crew_leads where user_id = auth.uid());
  office boolean := public.my_role() in ('admin', 'manager', 'office');
begin
  select appointment_id, crew, coalesce(job_anchor, appointment_id) job_key into a from sched_appt_value where appointment_id = p_appointment;
  if a is null then raise exception 'That visit is not on the schedule.'; end if;
  if not office and (me is null or me <> a.crew) then raise exception 'That visit is not on your crew''s schedule.'; end if;
  return jsonb_build_object(
    'items', coalesce((select jsonb_agg(jsonb_build_object('item', x.item, 'materials', x.mats) order by x.sort, x.item) from (
        select item, min(sort) sort,
               coalesce(jsonb_agg(jsonb_build_object('id', material_id, 'name', material, 'unit', unit, 'planned', planned) order by msort, material)
                        filter (where material_id is not null), '[]'::jsonb) mats
        from public.crew_visit_material_items(p_appointment) group by item) x), '[]'::jsonb),
    'logged', coalesce((select jsonb_agg(jsonb_build_object('for_item', u.for_item, 'id', u.material_id, 'name', coalesce(m.name, u.other_name),
                          'unit', coalesce(m.unit, u.unit), 'qty', u.qty) order by u.id)
                        from crew_material_use u left join materials m on m.id = u.material_id where u.appointment_id = p_appointment), '[]'::jsonb),
    'other_days', coalesce((select jsonb_agg(jsonb_build_object('id', o.material_id, 'qty', o.q)) from (
                          select material_id, sum(qty) q from crew_material_use
                          where job_key = a.job_key and appointment_id <> p_appointment and material_id is not null group by 1) o), '[]'::jsonb),
    'catalog', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'unit', m.unit) order by m.sort_order, m.name)
                         from materials m where m.active is not false), '[]'::jsonb));
end $$;
revoke execute on function public.crew_visit_materials(text) from public, anon;
grant execute on function public.crew_visit_materials(text) to authenticated;

-- Save what one visit used (replaces that visit's list). p_rows: [{for_item, id | name, unit, qty}]. Same who/when rules as check-offs.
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
  insert into crew_material_use (appointment_id, job_key, crew, day, for_item, material_id, other_name, unit, qty)
  select p_appointment, a.job_key, a.crew, a.day, nullif(trim(r->>'for_item'), ''),
         m.id, case when m.id is null then nullif(trim(r->>'name'), '') end,
         case when m.id is null then nullif(trim(r->>'unit'), '') end,
         round((r->>'qty')::numeric, 2)
  from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) r
  left join materials m on m.id = nullif(r->>'id', '')::uuid
  where coalesce(nullif(r->>'qty', '')::numeric, 0) > 0
    and (m.id is not null or nullif(trim(r->>'name'), '') is not null);
end $$;
revoke execute on function public.crew_log_materials(text, jsonb) from public, anon;
grant execute on function public.crew_log_materials(text, jsonb) to authenticated;
