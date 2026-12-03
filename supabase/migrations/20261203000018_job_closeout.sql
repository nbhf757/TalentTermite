-- Job costing, batches 2 and 3 (Nathan 2026-12-02).
-- Batch 2: the crew lead closes out each sold job: who worked and their hours, days on site, materials actually used,
-- extra work, and whether it was a return trip to fix earlier work. This is the measured data the job P&L needs.
-- Batch 3: job_costing view (admins only) puts estimate and actual side by side for the owner dashboard.
-- No pay rates or individual pay here: hours are costed at the single loaded rate in cost_settings.

-- Crew leads get a 'crew' role: they see sold jobs to close out, never prices' costs or margins.
alter table profiles drop constraint if exists profiles_role_check;
alter table profiles add constraint profiles_role_check check (role in ('rep','manager','office','admin','crew'));
alter table invited_users drop constraint if exists invited_users_role_check;
alter table invited_users add constraint invited_users_role_check check (role in ('rep','manager','office','admin','crew'));

create table if not exists job_closeout (
  proposal_id uuid primary key references proposals(id) on delete cascade,
  submitted_by uuid not null references profiles(id) default auth.uid(),
  workers jsonb not null default '[]',          -- [{ name, hours }]
  days_on_site numeric(5,1) not null default 1,
  materials_used jsonb not null default '[]',   -- [{ material_id | null, name, unit, qty }]
  dehumidifier_model text,
  extra_work text,
  extra_hours numeric(6,2) not null default 0,  -- included in workers' hours; shown separately so extra work is visible
  rework boolean not null default false,        -- a return trip to fix or redo earlier work
  rework_of_number int,                          -- the proposal number being fixed, when known
  rework_reason text,
  notes text,
  submitted_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table job_closeout enable row level security;
create policy closeout_rw on job_closeout for all to authenticated
  using (my_role() in ('crew','manager','office','admin')) with check (my_role() in ('crew','manager','office','admin'));

-- Crew leads don't read proposals directly (proposals carry prices and the BOM's costs). These two functions give them
-- just what close-out needs.
create or replace function public.closeout_jobs(days int default 120)
returns table (proposal_id uuid, number int, brand text, customer text, address text, signed_at timestamptz, closed boolean, scope text)
language sql stable security definer set search_path = public as $$
  select p.id, p.number, p.brand,
         trim(coalesce(c.first_name,'') || ' ' || coalesce(c.last_name,'')),
         concat_ws(', ', c.address, c.city),
         p.signed_at, j.proposal_id is not null,
         (select string_agg(l.name, ', ' order by l.sort_order) from proposal_lines l where l.proposal_id = p.id and l.qty > 0)
  from proposals p left join customers c on c.id = p.customer_id left join job_closeout j on j.proposal_id = p.id
  where p.status = 'signed' and p.signed_at > now() - make_interval(days => days)
    and my_role() in ('crew','manager','office','admin')
  order by j.proposal_id is not null, p.signed_at desc;
$$;
revoke execute on function public.closeout_jobs(int) from public, anon;

create or replace function public.closeout_materials(pid uuid)
returns table (material_id uuid, name text, unit text, planned numeric)
language sql stable security definer set search_path = public as $$
  with need as (
    select r.material_id, sum(l.qty * r.qty_per_unit + r.fixed_qty) n
    from proposal_lines l join price_item_recipe r on r.price_item_id = l.price_item_id
    where l.proposal_id = pid and l.qty > 0 group by r.material_id
  )
  select m.id, m.name, m.unit, ceil(round(need.n, 4)) from need join materials m on m.id = need.material_id
  where my_role() in ('crew','manager','office','admin') and need.n > 0
  order by m.sort_order;
$$;
revoke execute on function public.closeout_materials(uuid) from public, anon;

-- Batch 3: estimate vs actual per job. security_invoker, so the base tables' admin-only rules decide who sees costs.
create or replace view public.job_costing with (security_invoker = true) as
with s as (select * from cost_settings limit 1),
actual_mat as (
  select j.proposal_id,
         sum((u->>'qty')::numeric * m.unit_cost) * (1 + (select material_tax_pct from s) / 100) as cost,
         bool_or(m.unit_cost is null) as missing
  from job_closeout j cross join lateral jsonb_array_elements(j.materials_used) u
  left join materials m on m.id = nullif(u->>'material_id','')::uuid
  where coalesce((u->>'qty')::numeric, 0) > 0
  group by j.proposal_id
)
select p.id as proposal_id, p.number, p.brand, p.signed_at, p.fr_ticket_id,
       trim(coalesce(c.first_name,'') || ' ' || coalesce(c.last_name,'')) as customer,
       r.full_name as rep, p.subtotal, p.discount_pct, p.discount_amount, p.total as revenue,
       e.material_cost as est_material_cost, e.person_hours as est_person_hours, e.labor_cost as est_labor_cost,
       e.other_cost as est_other_cost, e.total_cost as est_total_cost, e.margin as est_margin, e.margin_pct as est_margin_pct, e.complete as est_complete,
       j.proposal_id is not null as closed_out, j.submitted_at as closed_out_at, j.days_on_site,
       (select coalesce(sum((w->>'hours')::numeric), 0) from jsonb_array_elements(j.workers) w) as actual_person_hours,
       jsonb_array_length(coalesce(j.workers, '[]')) as crew_size,
       round((select coalesce(sum((w->>'hours')::numeric), 0) from jsonb_array_elements(j.workers) w) * (select labor_cost_per_person_hour from s), 2) as actual_labor_cost,
       round(am.cost, 2) as actual_material_cost, coalesce(am.missing, false) as actual_material_incomplete,
       e.other_cost as actual_other_cost,
       case when j.proposal_id is not null then round(p.total - coalesce(am.cost, 0) - (select coalesce(sum((w->>'hours')::numeric), 0) from jsonb_array_elements(j.workers) w) * (select labor_cost_per_person_hour from s) - coalesce(e.other_cost, 0), 2) end as actual_margin,
       j.extra_work, j.extra_hours, j.rework, j.rework_of_number, j.rework_reason
from proposals p
join proposal_costing e on e.proposal_id = p.id
left join customers c on c.id = p.customer_id
left join profiles r on r.id = p.rep_id
left join job_closeout j on j.proposal_id = p.id
left join actual_mat am on am.proposal_id = p.id
where p.status = 'signed';
