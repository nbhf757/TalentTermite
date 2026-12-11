-- Material costs are admin-only (Nathan, 2026-12-11).
-- proposals.bom is readable by office/manager (and the rep), so the dollar
-- figures move to an admin-only table and are stripped from proposals.bom.

create table if not exists public.proposal_bom_cost (
  proposal_id uuid primary key references public.proposals(id) on delete cascade,
  est_cost numeric,
  rows jsonb not null default '[]'::jsonb,   -- [{material, unit, order, unit_cost, cost, supplier}]
  updated_at timestamptz not null default now()
);
alter table public.proposal_bom_cost enable row level security;
drop policy if exists bom_cost_admin on public.proposal_bom_cost;
create policy bom_cost_admin on public.proposal_bom_cost for select using (my_role() = 'admin');
revoke all on public.proposal_bom_cost from anon;

create or replace function public.strip_bom_costs() returns trigger
language plpgsql security definer set search_path = public as $$
declare has_cost boolean;
begin
  if new.bom is null or jsonb_typeof(new.bom) <> 'object' then return new; end if;
  has_cost := new.bom ? 'est_cost' or exists (
    select 1 from jsonb_array_elements(coalesce(new.bom->'rows','[]'::jsonb)) r
    where r ? 'cost' or r ? 'unit_cost');
  if not has_cost then return new; end if;
  insert into proposal_bom_cost (proposal_id, est_cost, rows, updated_at)
  values (new.id,
    nullif(new.bom->>'est_cost','')::numeric,
    coalesce((select jsonb_agg(jsonb_build_object('material', r->>'material', 'unit', r->>'unit',
        'order', r->'order', 'unit_cost', r->'unit_cost', 'cost', r->'cost', 'supplier', r->>'supplier'))
      from jsonb_array_elements(coalesce(new.bom->'rows','[]'::jsonb)) r), '[]'::jsonb),
    now())
  on conflict (proposal_id) do update set est_cost = excluded.est_cost, rows = excluded.rows, updated_at = now();
  new.bom := (new.bom - 'est_cost') || jsonb_build_object('rows',
    coalesce((select jsonb_agg(r - 'cost' - 'unit_cost')
      from jsonb_array_elements(coalesce(new.bom->'rows','[]'::jsonb)) r), '[]'::jsonb));
  return new;
end $$;
revoke all on function public.strip_bom_costs() from public, anon, authenticated;

drop trigger if exists proposals_strip_bom_costs on public.proposals;
create trigger proposals_strip_bom_costs before insert or update of bom on public.proposals
  for each row execute function public.strip_bom_costs();

-- Move the costs already stored.
update public.proposals set bom = bom where bom is not null;

-- bom_lines (unused, 0 rows) carries est_cost: admin-only too.
drop policy if exists bom_read on public.bom_lines;
create policy bom_read on public.bom_lines for select using (my_role() = 'admin');
