-- Service manager view (Nathan 2026-12-15, for Ian Shiner): out the door + on time, callback causes, crew material use.
-- Read-only rollup over data the app already has (truck GPS, FieldRoutes schedule copy, callback tags, crew material logs).
-- Who sees it: admins, managers, and anyone listed in public.service_managers (Ian is an office login).
-- Material dollars only for admins (costs stay admin-only, Nathan 2026-12-02).

create table if not exists public.service_managers (
  user_id uuid primary key references auth.users(id) on delete cascade,
  added_at timestamptz not null default now()
);
alter table public.service_managers enable row level security;
drop policy if exists service_managers_admin on public.service_managers;
create policy service_managers_admin on public.service_managers for all using (public.my_role() = 'admin') with check (public.my_role() = 'admin');

insert into public.service_managers (user_id)
select u.id from auth.users u where lower(u.email) = 'ian@talenttermite.com'
on conflict do nothing;

insert into public.sched_settings (key, value)
values ('service_view', '{"materials_since": "2026-12-16", "late_after_window_min": 0}'::jsonb)
on conflict (key) do nothing;

create or replace function public.is_service_manager() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() in ('admin', 'manager'), false)
      or exists (select 1 from public.service_managers s join public.profiles p on p.id = s.user_id and p.active where s.user_id = auth.uid())
$$;

create or replace function public.service_view(p_from date default null, p_to date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  today date := (now() at time zone 'America/New_York')::date;
  d1 date := coalesce(p_from, today - ((extract(isodow from today)::int) - 1));
  d2 date := least(coalesce(p_to, today), today);
  g jsonb := (select value from sched_settings where key = 'crew_game');
  sv jsonb := coalesce((select value from sched_settings where key = 'service_view'), '{}'::jsonb);
  mat_since date := greatest(d1, coalesce((sv->>'materials_since')::date, d1));
  admin boolean := public.my_role() = 'admin';
  tax numeric := coalesce((select material_tax_pct from cost_settings limit 1), 0) / 100;
  out jsonb;
begin
  if not public.is_service_manager() then raise exception 'The service view is for the service manager. Ask Nathan for access.'; end if;
  if d2 - d1 > 92 then d1 := d2 - 92; end if;

  with people as (
    select c.crew who, 'crew' kind, t.raven_id from sched_crews c
      join trucks t on t.active and (t.crew = c.crew or t.crew like c.crew || ' (%') where c.kind = 'crew'
    union all
    select c.tech_name, 'pest', t.raven_id from sched_crews c join trucks t on t.active and t.usual_driver = c.tech_name where c.kind = 'pest'),
  work as (
    select a.day, case when c.kind = 'crew' then c.crew else c.tech_name end who, c.kind, count(*) appts
    from sched_appts a join sched_crews c on c.tech_name = a.tech_name
    where c.kind in ('crew', 'pest') and a.status in (0, 1) and a.day between d1 and d2 and extract(isodow from a.day) < 6
    group by 1, 2, 3),
  firststop as (
    select p.who, s.day, s.arrive, s.depart
    from people p join lateral (
      select distinct on (x.day) x.day, x.arrive, x.depart from gps_stops x
      where x.raven_id = p.raven_id and x.day between d1 and d2 order by x.day, x.arrive) s on true),
  leaves as (
    select who, day, min(depart) left_at from firststop
    where (arrive at time zone 'America/New_York')::time < '04:00' and (depart at time zone 'America/New_York')::time < '13:00'
    group by 1, 2),
  arrive as (
    select w.day, w.who, min(j.arrive) first_arrive
    from work w join job_site_visits j on j.day = w.day and not coalesce(j.parked_overnight, false)
      and (j.crew = w.who or (w.kind = 'crew' and j.crew like w.who || ' (%'))
    group by 1, 2),
  gpsdays as (select distinct p.who, d.day from people p join gps_truck_days d on d.raven_id = p.raven_id and d.day between d1 and d2),
  doors as (
    select w.day, w.who, w.kind, w.appts,
      to_char(l.left_at at time zone 'America/New_York', 'HH24:MI') left_at,
      to_char(a.first_arrive at time zone 'America/New_York', 'HH24:MI') first_arrive,
      exists (select 1 from gpsdays x where x.who = w.who and x.day = w.day) has_gps
    from work w left join leaves l on l.who = w.who and l.day = w.day left join arrive a on a.who = w.who and a.day = w.day
    where w.who in (select who from people)),  -- leaves out people with no truck GPS (e.g. Ian's own visits)
  win as (
    select a.appointment_id, a.day, case when c.kind = 'crew' then c.crew else c.tech_name end who, c.kind, a.customer_name, a.address,
      a.start_time::time ws, case when a.end_time::time <= a.start_time::time then a.start_time::time + interval '1 hour' else a.end_time::time end we,
      (select min(j.arrive) from job_site_visits j where j.fr_appointment_id = a.appointment_id and not coalesce(j.parked_overnight, false)) arr
    from sched_appts a join sched_crews c on c.tech_name = a.tech_name
    where c.kind in ('crew', 'pest') and a.status = 1 and a.day between d1 and d2
      and a.end_time is not null and a.end_time <> '20:00:00' and a.start_time is not null
      and not (c.kind = 'crew' and a.start_time = '08:00:00')  -- crews' 8:00 starts are placeholders; the 8:30 first-job rule covers them
      and (c.kind = 'pest' or c.crew in (select who from people))),
  winx as (
    select w.*, round(extract(epoch from ((w.arr at time zone 'America/New_York')::time - w.we)) / 60) late_min from win w where w.arr is not null),
  cb as (
    select l.appointment_id, l.day, l.type_name, l.tech_name, l.crew ran_by, l.customer_id, l.customer_name, l.address, l.city, l.notes, l.cause, l.tag_note,
      public.crew_callback_owner(l.customer_id, l.day, l.crew) own,
      (select x.type_name from sched_appts x where x.customer_id = l.customer_id and x.type_name not ilike 'Reservice%' and x.status = 1 and x.day < l.day order by x.day desc limit 1) orig_type
    from callback_list l where l.day between d1 and d2),
  jobsdone as (
    select case when c.kind = 'pest' then 'Pest' else c.crew end grp, count(*) n
    from sched_appts a join sched_crews c on c.tech_name = a.tech_name
    where (c.kind = 'pest' or c.crew in (select jsonb_object_keys(g->'shares'))) and a.status = 1 and a.type_name not ilike 'Reservice%'
      and a.day between d1 and d2 group by 1),
  crews as (select jsonb_object_keys(g->'shares') crew),
  donev as (
    select a.appointment_id, a.day, c.crew, a.customer_name, a.type_name,
      exists (select 1 from crew_material_visits v where v.appointment_id = a.appointment_id) logged
    from sched_appts a join sched_crews c on c.tech_name = a.tech_name join crews k on k.crew = c.crew
    where a.status = 1 and a.type_name not ilike 'Reservice%' and a.day between mat_since and d2),
  used as (
    select u.crew, coalesce(m.name, nullif(trim(u.other_name), ''), 'Unnamed') material, coalesce(m.unit, u.unit) unit, m.id is null uncosted,
      sum(u.qty) qty, case when admin then round(sum(u.qty * m.unit_cost * (1 + tax)), 2) end cost, count(distinct u.appointment_id) visits
    from crew_material_use u left join materials m on m.id = u.material_id
    where u.day between d1 and d2 group by 1, 2, 3, 4),
  planned as (
    select v.crew, p.material, p.unit, sum(p.planned) planned
    from crew_material_visits v cross join lateral public.crew_visit_material_items_v2(v.appointment_id) p
    where v.day between d1 and d2 and p.material is not null and p.planned is not null group by 1, 2, 3)
  select jsonb_build_object(
    'from', d1, 'to', d2, 'today', today, 'admin', admin, 'materials_since', mat_since,
    'rules', jsonb_build_object('ontime_target', coalesce(g->>'ontime_target', '08:30'), 'ontime_grace', coalesce((g->>'ontime_grace')::int, 15),
                                'late_after_window_min', coalesce((sv->>'late_after_window_min')::int, 0)),
    'gps_synced', (select to_char(max(t.synced_at) at time zone 'America/New_York', 'YYYY-MM-DD HH24:MI') from gps_truck_days t where t.day = today),
    'doors', (select coalesce(jsonb_agg(jsonb_strip_nulls(to_jsonb(d)) order by d.kind, d.who, d.day), '[]') from doors d),
    'windows', (select coalesce(jsonb_agg(jsonb_build_object('who', x.who, 'kind', x.kind, 'kept', x.kept, 'missed', x.missed, 'no_gps', x.no_gps) order by x.kind, x.who), '[]') from (
        select w.who, w.kind,
          count(*) filter (where x.late_min is not null and x.late_min <= coalesce((sv->>'late_after_window_min')::int, 0)) kept,
          count(*) filter (where x.late_min > coalesce((sv->>'late_after_window_min')::int, 0)) missed,
          count(*) filter (where x.late_min is null) no_gps
        from win w left join winx x on x.appointment_id = w.appointment_id group by 1, 2) x),
    'late', (select coalesce(jsonb_agg(jsonb_build_object('id', x.appointment_id, 'day', x.day, 'who', x.who, 'kind', x.kind, 'customer', x.customer_name, 'address', x.address,
        'window', to_char(x.ws, 'HH24:MI') || '-' || to_char(x.we, 'HH24:MI'), 'arrive', to_char(x.arr at time zone 'America/New_York', 'HH24:MI'), 'late_min', x.late_min)
        order by x.day desc, x.late_min desc), '[]')
      from winx x where x.late_min > coalesce((sv->>'late_after_window_min')::int, 0)),
    'callbacks', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', c.appointment_id, 'day', c.day, 'type', c.type_name, 'tech', c.tech_name, 'ran_by', c.ran_by,
        'customer', c.customer_name, 'address', concat_ws(', ', c.address, c.city), 'notes', nullif(trim(c.notes), ''), 'cause', c.cause, 'note', c.tag_note,
        'owner', c.own->>'crew', 'owner_day', c.own->>'day', 'owner_how', c.own->>'how', 'orig_type', c.orig_type)) order by c.day desc), '[]') from cb c),
    'jobs_done', (select coalesce(jsonb_object_agg(grp, n), '{}') from jobsdone),
    'materials', jsonb_build_object(
      'by_crew', (select coalesce(jsonb_agg(jsonb_build_object('crew', k.crew, 'done', coalesce(x.done, 0), 'logged', coalesce(x.logged, 0)) order by k.crew), '[]')
                  from crews k left join (select crew, count(*) done, count(*) filter (where logged) logged from donev group by 1) x on x.crew = k.crew),
      'unlogged', (select coalesce(jsonb_agg(jsonb_build_object('id', d.appointment_id, 'day', d.day, 'crew', d.crew, 'customer', d.customer_name, 'type', d.type_name)
                   order by d.day desc, d.crew), '[]') from donev d where not d.logged),
      'used', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('crew', u.crew, 'material', u.material, 'unit', u.unit, 'qty', u.qty, 'cost', u.cost,
                   'uncosted', u.uncosted, 'visits', u.visits,
                   'planned', (select p.planned from planned p where p.crew = u.crew and p.material = u.material)))
                   order by u.crew, u.material), '[]') from used u),
      'planned_only', (select coalesce(jsonb_agg(jsonb_build_object('crew', p.crew, 'material', p.material, 'unit', p.unit, 'planned', p.planned)), '[]')
                   from planned p where not exists (select 1 from used u where u.crew = p.crew and u.material = p.material)))
  ) into out;
  return out;
end $$;

revoke all on function public.service_view(date, date) from public, anon;
grant execute on function public.service_view(date, date) to authenticated;
grant execute on function public.is_service_manager() to authenticated;
