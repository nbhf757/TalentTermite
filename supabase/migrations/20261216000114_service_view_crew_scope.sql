-- Applied live 2026-12-16.
-- Ian's Service page shows only the two big crews (Nathan 2026-12-16): Vanguard and Damage Control, no pest techs.
-- Nathan, John, Lindsey, Hunter, Jonathan (and the BEG login) still see everything.
-- service_managers.crews: null = everything; a list = only those crews (pest techs hidden).
-- service_managers.start_here: Service is the first tab and the start view (Ian). Others get Service after Crews.
alter table public.service_managers add column if not exists crews text[];
alter table public.service_managers add column if not exists start_here boolean not null default false;
update public.service_managers set crews = array['Vanguard', 'Damage Control'], start_here = true
  where user_id = (select id from public.profiles where email = 'ian@talenttermite.com');

-- The full rollup keeps its body; it is now only called through service_view below.
alter function public.service_view(date, date) rename to service_view_all;
revoke execute on function public.service_view_all(date, date) from public, anon, authenticated;

create or replace function public.service_access() returns jsonb
language sql stable security definer set search_path = public as $$
  select case
    when public.my_role() in ('admin', 'manager') then jsonb_build_object('crews', null, 'start_here', false)
    else (select jsonb_build_object('crews', to_jsonb(s.crews), 'start_here', s.start_here)
          from public.service_managers s join public.profiles p on p.id = s.user_id and p.active where s.user_id = auth.uid())
  end
$$;
grant execute on function public.service_access() to authenticated;

create or replace function public.service_view(p_from date default null, p_to date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  out jsonb := public.service_view_all(p_from, p_to);
  lim text[];
  m jsonb;
begin
  if public.my_role() not in ('admin', 'manager') then
    select s.crews into lim from public.service_managers s where s.user_id = auth.uid();
  end if;
  if lim is null then return out; end if;
  m := out->'materials';
  return out || jsonb_build_object(
    'crews_only', to_jsonb(lim),
    'doors', (select coalesce(jsonb_agg(x), '[]') from jsonb_array_elements(out->'doors') x where x->>'kind' = 'crew' and x->>'who' = any(lim)),
    'windows', (select coalesce(jsonb_agg(x), '[]') from jsonb_array_elements(out->'windows') x where x->>'kind' = 'crew' and x->>'who' = any(lim)),
    'late', (select coalesce(jsonb_agg(x), '[]') from jsonb_array_elements(out->'late') x where x->>'kind' = 'crew' and x->>'who' = any(lim)),
    'callbacks', (select coalesce(jsonb_agg(x), '[]') from jsonb_array_elements(out->'callbacks') x
                  where coalesce(x->>'owner', x->>'ran_by') = any(lim) and x->>'ran_by' <> 'Pest'),
    'jobs_done', (select coalesce(jsonb_object_agg(k, v), '{}') from jsonb_each(out->'jobs_done') e(k, v) where k = any(lim)),
    'materials', m || jsonb_build_object(
      'by_crew', (select coalesce(jsonb_agg(x), '[]') from jsonb_array_elements(m->'by_crew') x where x->>'crew' = any(lim)),
      'unlogged', (select coalesce(jsonb_agg(x), '[]') from jsonb_array_elements(m->'unlogged') x where x->>'crew' = any(lim)),
      'used', (select coalesce(jsonb_agg(x), '[]') from jsonb_array_elements(m->'used') x where x->>'crew' = any(lim)),
      'planned_only', (select coalesce(jsonb_agg(x), '[]') from jsonb_array_elements(m->'planned_only') x where x->>'crew' = any(lim))));
end $$;
grant execute on function public.service_view(date, date) to authenticated;
