-- Job costing, batch 1 (Nathan 2026-12-02): estimated material + labor + other direct cost and margin on every proposal.
-- Owner data: all tables here are admin-only. Reps and office never see costs or margin.
-- Labor is in PERSON-hours at a loaded rate (crew of 3 at about $116/hr = $38.70 per person-hour). Pay stays out of the app.
-- John Tessier owns the hour estimates; the seeded numbers are DRAFT starting points for him to correct.

-- Settings (one row)
create table if not exists cost_settings (
  id boolean primary key default true check (id),
  labor_cost_per_person_hour numeric(8,2) not null default 38.70,
  material_tax_pct numeric(5,2) not null default 6.00,      -- VA sales tax on materials bought pre-tax
  margin_flag_pct numeric(5,2) not null default 45.00,      -- flag proposals estimated below this margin
  updated_at timestamptz not null default now()
);
insert into cost_settings default values on conflict do nothing;
alter table cost_settings enable row level security;
create policy cost_settings_admin on cost_settings for all to authenticated using (my_role() = 'admin') with check (my_role() = 'admin');

-- Labor and other direct cost per price item
create table if not exists price_item_estimate (
  price_item_id uuid primary key references price_items(id) on delete cascade,
  person_hours_per_unit numeric(10,4) not null default 0,
  person_hours_fixed numeric(10,2) not null default 0,       -- per job (setup, cleanup, travel)
  other_cost_per_unit numeric(10,2),                          -- subcontractor, dumpster, disposal...
  other_cost_note text,                                       -- set when an outside cost applies; missing cost then flags the estimate
  draft boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table price_item_estimate enable row level security;
create policy estimate_admin on price_item_estimate for all to authenticated using (my_role() = 'admin') with check (my_role() = 'admin');

-- Result per proposal
create table if not exists proposal_costing (
  proposal_id uuid primary key references proposals(id) on delete cascade,
  revenue numeric(12,2) not null,
  material_cost numeric(12,2) not null,
  person_hours numeric(10,2) not null,
  labor_cost numeric(12,2) not null,
  other_cost numeric(12,2) not null,
  total_cost numeric(12,2) not null,
  margin numeric(12,2) not null,
  margin_pct numeric(6,2),
  complete boolean not null,
  missing jsonb not null default '[]',
  computed_at timestamptz not null default now()
);
alter table proposal_costing enable row level security;
create policy costing_admin on proposal_costing for select to authenticated using (my_role() = 'admin');

-- FieldRoutes ticket (the office enters it when the job is booked) ties revenue, discounts and reservices back to the job.
alter table proposals add column if not exists fr_ticket_id text;

create or replace function public.compute_proposal_costing(pid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  s cost_settings; rev numeric; mat numeric; hrs numeric; oth numeric; miss jsonb;
begin
  select * into s from cost_settings limit 1;
  select coalesce(total, 0) into rev from proposals where id = pid;
  if rev is null then return; end if;

  -- Materials: add up per material across the job, round up to whole purchase units (same as the materials list).
  with need as (
    select r.material_id, sum(l.qty * r.qty_per_unit + r.fixed_qty) as n
    from proposal_lines l join price_item_recipe r on r.price_item_id = l.price_item_id
    where l.proposal_id = pid and l.qty > 0 group by r.material_id
  )
  select coalesce(sum(ceil(round(need.n, 4)) * m.unit_cost), 0) * (1 + s.material_tax_pct / 100),
         coalesce(jsonb_agg(jsonb_build_object('kind', 'material_cost', 'name', m.name)) filter (where m.unit_cost is null and need.n > 0), '[]')
    into mat, miss
  from need join materials m on m.id = need.material_id;

  select coalesce(sum(l.qty * e.person_hours_per_unit + e.person_hours_fixed), 0),
         coalesce(sum(l.qty * coalesce(e.other_cost_per_unit, 0)), 0),
         miss
           || coalesce(jsonb_agg(jsonb_build_object('kind', 'hours', 'name', l.name)) filter (where e.price_item_id is null), '[]')
           || coalesce(jsonb_agg(jsonb_build_object('kind', 'other_cost', 'name', l.name, 'note', e.other_cost_note))
                filter (where e.other_cost_note is not null and e.other_cost_per_unit is null), '[]')
    into hrs, oth, miss
  from proposal_lines l left join price_item_estimate e on e.price_item_id = l.price_item_id
  where l.proposal_id = pid and l.qty > 0;

  insert into proposal_costing as c (proposal_id, revenue, material_cost, person_hours, labor_cost, other_cost, total_cost, margin, margin_pct, complete, missing, computed_at)
  values (pid, rev, round(mat, 2), round(hrs, 2), round(hrs * s.labor_cost_per_person_hour, 2), round(oth, 2),
          round(mat + hrs * s.labor_cost_per_person_hour + oth, 2),
          round(rev - (mat + hrs * s.labor_cost_per_person_hour + oth), 2),
          case when rev > 0 then round(100 * (rev - (mat + hrs * s.labor_cost_per_person_hour + oth)) / rev, 1) end,
          jsonb_array_length(miss) = 0, miss, now())
  on conflict (proposal_id) do update set revenue = excluded.revenue, material_cost = excluded.material_cost, person_hours = excluded.person_hours,
    labor_cost = excluded.labor_cost, other_cost = excluded.other_cost, total_cost = excluded.total_cost, margin = excluded.margin,
    margin_pct = excluded.margin_pct, complete = excluded.complete, missing = excluded.missing, computed_at = now();
end $$;
revoke execute on function public.compute_proposal_costing(uuid) from public, anon, authenticated;

create or replace function public.recompute_all_costing() returns void
language plpgsql security definer set search_path = public as $$
declare p uuid;
begin
  for p in select id from proposals where status <> 'lost' loop perform compute_proposal_costing(p); end loop;
end $$;
revoke execute on function public.recompute_all_costing() from public, anon, authenticated;

-- Recompute whenever a proposal's lines are saved (the server deletes and re-inserts them on every save) ...
create or replace function public.costing_after_lines() returns trigger
language plpgsql security definer set search_path = public as $$
declare p uuid;
begin
  -- Never let costing break a proposal save.
  for p in select distinct proposal_id from new_lines loop
    begin perform compute_proposal_costing(p);
    exception when others then raise warning 'costing failed for %: %', p, sqlerrm; end;
  end loop;
  return null;
end $$;
create trigger proposal_lines_costing after insert on proposal_lines
  referencing new table as new_lines for each statement execute function public.costing_after_lines();

-- ... and whenever costs, recipes, hour estimates or settings change.
create or replace function public.costing_after_cost_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  begin perform recompute_all_costing();
  exception when others then raise warning 'costing recompute failed: %', sqlerrm; end;
  return null;
end $$;
create trigger materials_costing after insert or update or delete on materials for each statement execute function public.costing_after_cost_change();
create trigger recipe_costing after insert or update or delete on price_item_recipe for each statement execute function public.costing_after_cost_change();
create trigger estimate_costing after insert or update or delete on price_item_estimate for each statement execute function public.costing_after_cost_change();
create trigger settings_costing after update on cost_settings for each statement execute function public.costing_after_cost_change();

-- Real November 2026 unit costs, pre-tax (finance/material_unit_costs_2026-11.csv). Tax is added from cost_settings.
update materials set unit_cost = 98.00, supplier = 'Target Specialty (Nov 2026)' where name like '10 mil vapor barrier, 12 x 100%';
update materials set unit_cost = 20.00, supplier = 'Walder (WFP Pro Tape, Nov 2026)' where name like 'Seam tape, 4 in x 180%';
update materials set unit_cost = 7.00, supplier = 'Walder (Nov 2026)' where name like 'Ground stakes, box of 100%';
update materials set unit_cost = 1238.00, supplier = 'Walder inv 43944 (Nov 2026)' where name = 'Aprilaire E070 dehumidifier';
update materials set unit_cost = 89.00, supplier = 'Walder (Aprilaire 4856 pump; line not priced)' where name = 'Condensate pump and line kit';
update materials set unit_cost = 15.00, supplier = 'Walder (WFP recessed 8x16, Nov 2026)' where name = 'Crawl vent cover';
update materials set unit_cost = 122.00, supplier = 'Walder (WFP 16x32, Nov 2026)' where name = 'Crawl space door';
update materials set unit_cost = 37.58, supplier = 'Home Depot (Oct/Nov 2026)' where name = '2 x 10 x 16 treated lumber';
update materials set unit_cost = 12.48, supplier = 'Home Depot (Oct/Nov 2026)' where name = '2 x 8 x 8 treated lumber';
update materials set unit_cost = 41.20, supplier = 'Home Depot (23/32 RTD, Oct/Nov 2026)' where name like '3/4 in tongue-and-groove plywood%';
update materials set unit_cost = 28.10, supplier = 'Walder (JM batts $0.57/sf, Nov 2026)' where name like 'R-19 batt insulation%';
