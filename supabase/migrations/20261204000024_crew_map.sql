-- Rep's crew marks on the drawing (damage, repairs, drain lines...), drawn on the materials list (Nathan 2026-12-04).
alter table public.proposals add column if not exists crew_map jsonb;
