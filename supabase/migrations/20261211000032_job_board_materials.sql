-- Job board (Nathan 2026-12-11): no separate Materials stage; each job card shows the job's materials list instead.
-- job_materials returns what to order per job (material, unit, quantity, for which items) without any costs,
-- so office users never see costs (costs stay admin-only). Office, managers and admins only.
update job_progress set stage = 'sold' where stage = 'materials';

create or replace function public.job_materials(pids uuid[])
returns table (proposal_id uuid, rows jsonb, no_recipe jsonb, draft boolean)
language sql stable security definer set search_path = public as $$
  select p.id,
         coalesce((select jsonb_agg(jsonb_build_object('material', r->>'material', 'unit', r->>'unit',
                     'order', (r->>'order')::numeric, 'for_items', coalesce(r->'for_items', '[]'::jsonb)))
                   from jsonb_array_elements(coalesce(p.bom->'rows', '[]'::jsonb)) r), '[]'::jsonb),
         coalesce(p.bom->'no_recipe', '[]'::jsonb),
         coalesce((p.bom->>'has_draft')::boolean, false)
  from proposals p
  where p.id = any(pids) and p.bom is not null and my_role() in ('office', 'manager', 'admin');
$$;
revoke all on function public.job_materials(uuid[]) from public, anon;
grant execute on function public.job_materials(uuid[]) to authenticated;
