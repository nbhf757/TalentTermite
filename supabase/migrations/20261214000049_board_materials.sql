-- Materials on the Board (Nathan 2026-12-14): materials needed per scheduled job, by day and by week.
-- Source per job: the app proposal's materials list when the FieldRoutes job came from the app (proposals.fr_subscription_id);
-- otherwise the FieldRoutes job's add-ons, mapped to the app price book (price_items.fr_product_id, plus the aliases below)
-- and run through the same recipes (price_item_recipe). Read-only; no costs (costs stay admin-only).
-- FieldRoutes usually books sq ft / ln ft work (vapor barrier, insulation, drains) as quantity 1 with the price on the
-- whole job, so those lines can't be sized: they come back in `unsized` for the office to measure, never guessed.

-- FieldRoutes products the price book doesn't name directly but that use the same materials (DRAFT, Nathan to confirm).
create table if not exists public.fr_material_alias (
  product_id int primary key, price_item_id uuid not null references public.price_items(id), note text);
alter table public.fr_material_alias enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'fr_material_alias' and policyname = 'fr_material_alias_read') then
    create policy fr_material_alias_read on public.fr_material_alias for select using (public.my_role() in ('office', 'manager', 'admin'));
  end if;
  if not exists (select 1 from pg_policies where tablename = 'fr_material_alias' and policyname = 'fr_material_alias_admin') then
    create policy fr_material_alias_admin on public.fr_material_alias for all using (public.my_role() = 'admin') with check (public.my_role() = 'admin');
  end if;
end $$;
insert into public.fr_material_alias (product_id, price_item_id, note)
select a.pid, i.id, a.note from (values
  (334, 'Beam', 'Beam Install - RE'),
  (86, 'Vapor Barrier (10 mil), staked', 'Remove/Replace Vapor Barrier 10 mil'),
  (11, 'Vapor Barrier (10 mil), staked', 'Install Vapor Barrier RE 10 mil'),
  (170, 'Strong Post', 'Strong Posts (older product)'),
  (38, 'Vapor Barrier (45 mil), taped seams', 'GEO ProVapor Barrier 45 mil'),
  (102, 'Screen Crawl Vents', 'Screen Crawl Vents RE'),
  (273, 'Termidor HE Termite Treatment', 'Termite Treatment RE'),
  (278, 'Fungus/Beetle Treatment', 'Fungus/Beetle Treatment RE')
) a(pid, name, note) join public.price_items i on i.name = a.name
on conflict (product_id) do nothing;

create or replace function public.board_materials(d_from date, d_to date)
returns table (job_key text, first_day date, appointment_id text, crew text, customer_name text, city text, subscription_id text,
               source text, rows jsonb, no_recipe jsonb, unsized jsonb)
language sql stable security definer set search_path = public as $$
  with v as (
    select * from sched_appt_value where status in (0, 1) and not coalesce(is_reservice, false)
  ), jobs as (
    select coalesce(job_anchor, appointment_id) as jk, min(day) as first_day from v group by 1
  ), an as (
    select j.jk, j.first_day, a.appointment_id, a.crew, a.customer_name, a.city, a.subscription_id, s.raw
    from jobs j join sched_appt_value a on a.appointment_id = j.jk
    join sched_subs s on s.subscription_id = a.subscription_id and s.frequency = 0
    where j.first_day between d_from and d_to and my_role() in ('office', 'manager', 'admin')
  ), app as (
    select distinct on (an.jk) an.jk, p.bom from an join proposals p on p.fr_subscription_id = an.subscription_id and p.bom is not null
    order by an.jk, p.signed_at desc nulls last
  ), canon as (
    select distinct on (i.fr_product_id) i.fr_product_id as pid, i.id, i.name, i.unit
    from price_items i where i.fr_product_id is not null and i.active
    order by i.fr_product_id, exists (select 1 from price_item_recipe r where r.price_item_id = i.id) desc, i.name
  ), lines as (
    select an.jk, (x->>'productID')::int as pid, btrim(coalesce(x->>'description', 'Item')) as descr,
           coalesce(nullif(x->>'quantity', '')::numeric, 1) as q, coalesce(nullif(x->>'amount', '')::numeric, 0) as amt
    from an, jsonb_array_elements(coalesce(an.raw->'addOns', '[]'::jsonb)) x
    where not exists (select 1 from app where app.jk = an.jk)
  ), mapped as (
    select l.*, coalesce(al.price_item_id, c.id) as item_id, coalesce(ai.unit, c.unit) as unit,
           exists (select 1 from pnl_product_rules r where r.product_id = l.pid::text and r.no_materials) as no_mat
    from lines l left join fr_material_alias al on al.product_id = l.pid left join price_items ai on ai.id = al.price_item_id
    left join canon c on c.pid = l.pid
    where l.amt >= 0
  ), sized as (
    -- sq ft / ln ft work booked as quantity 1 has no size in FieldRoutes
    select m.*, case when m.unit in ('sf', 'lf') and m.q <= 1 then null else m.q end as qty,
           exists (select 1 from price_item_recipe r where r.price_item_id = m.item_id) as has_recipe
    from mapped m where not m.no_mat
  ), mats as (
    select s.jk, mt.name as material, mt.unit, mt.sort_order, sum(s.qty * r.qty_per_unit + r.fixed_qty) as need,
           jsonb_agg(distinct s.descr) as for_items, bool_or(r.draft) as draft
    from sized s join price_item_recipe r on r.price_item_id = s.item_id join materials mt on mt.id = r.material_id
    where s.qty is not null and s.qty > 0
    group by s.jk, mt.name, mt.unit, mt.sort_order
  )
  select an.jk, an.first_day, an.appointment_id, an.crew, an.customer_name, an.city, an.subscription_id,
         case when app.jk is not null then 'app' else 'fieldroutes' end,
         case when app.jk is not null then
           coalesce((select jsonb_agg(jsonb_build_object('material', r->>'material', 'unit', r->>'unit', 'need', coalesce((r->>'need')::numeric, (r->>'order')::numeric),
                       'for_items', coalesce(r->'for_items', '[]'::jsonb), 'draft', coalesce((r->>'draft')::boolean, false)))
                     from jsonb_array_elements(coalesce(app.bom->'rows', '[]'::jsonb)) r), '[]'::jsonb)
         else coalesce((select jsonb_agg(jsonb_build_object('material', m.material, 'unit', m.unit, 'need', round(m.need, 3), 'for_items', m.for_items, 'draft', m.draft)
                         order by m.sort_order, m.material) from mats m where m.jk = an.jk), '[]'::jsonb) end,
         case when app.jk is not null then coalesce(app.bom->'no_recipe', '[]'::jsonb)
         else coalesce((select jsonb_agg(distinct s.descr) from sized s where s.jk = an.jk and not s.has_recipe), '[]'::jsonb) end,
         case when app.jk is not null then '[]'::jsonb
         else coalesce((select jsonb_agg(distinct s.descr) from sized s where s.jk = an.jk and s.has_recipe and s.qty is null), '[]'::jsonb) end
  from an left join app on app.jk = an.jk
  order by an.first_day, an.crew, an.customer_name;
$$;
revoke all on function public.board_materials(date, date) from public, anon;
grant execute on function public.board_materials(date, date) to authenticated;
