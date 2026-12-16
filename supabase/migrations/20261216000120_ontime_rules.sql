-- New on-time rules (Nathan 2026-12-16): out of the shop by 8:00 AM and at the first job by 9:00 AM.
-- Replaces "first job by 8:30 + 15 min grace". Two checks, half the on-time points each (+5 / -5):
-- both met = +10, one met = 0, both missed = -10. "Left" = first morning depart of the crew's trucks that
-- reached a job that day (same rule as the Service tab). Patches the live function text in place so other
-- threads' recent edits to crew_game / service_view are kept.

update sched_settings
   set value = value || jsonb_build_object('ontime_target', '09:00', 'ontime_grace', 0, 'leave_by', '08:00')
 where key = 'crew_game';

do $$
declare
  f text; n text;
begin
  -- crew_game: send leave_by in rules and the crew's leave time with each first arrival
  f := pg_get_functiondef('public.crew_game(text,date,date)'::regprocedure);
  n := replace(f, $a$'ontime_points', coalesce(s->'ontime_points', '10'::jsonb)),$a$,
                  $a$'ontime_points', coalesce(s->'ontime_points', '10'::jsonb), 'leave_by', coalesce(s->'leave_by', '"08:00"'::jsonb)),$a$);
  n := replace(n, $a$jsonb_build_object('day', o.day, 'crew', o.crew, 'arrive', o.arrive)$a$,
                  $a$jsonb_strip_nulls(jsonb_build_object('day', o.day, 'crew', o.crew, 'arrive', o.arrive, 'left', o.left_at))$a$);
  n := replace(n, $a$to_char(min(j.arrive at time zone 'America/New_York'), 'HH24:MI') arrive
       from job_site_visits j$a$,
                  $a$to_char(min(j.arrive at time zone 'America/New_York'), 'HH24:MI') arrive,
         (select to_char(min(f.depart at time zone 'America/New_York'), 'HH24:MI')
            from trucks t cross join lateral (select x.arrive, x.depart from gps_stops x where x.raven_id = t.raven_id and x.day = j.day order by x.arrive limit 1) f
           where t.name in (select distinct j2.truck from job_site_visits j2 where j2.day = j.day and (j2.crew = g.crew or j2.crew like g.crew || ' (%') and not coalesce(j2.parked_overnight, false))
             and (f.arrive at time zone 'America/New_York')::time < '04:00' and (f.depart at time zone 'America/New_York')::time < '13:00') left_at
       from job_site_visits j$a$);
  if n = f or n !~ 'left_at' or n !~ 'leave_by' then raise exception 'crew_game patch did not apply'; end if;
  execute n;

  -- service_view: pass leave_by to the Service tab
  f := pg_get_functiondef('public.service_view(date,date)'::regprocedure);
  n := replace(f, $a$'rules', jsonb_build_object('ontime_target', coalesce(g->>'ontime_target', '08:30'),$a$,
                  $a$'rules', jsonb_build_object('leave_by', coalesce(g->>'leave_by', '08:00'), 'ontime_target', coalesce(g->>'ontime_target', '09:00'),$a$);
  if n = f then raise exception 'service_view patch did not apply'; end if;
  execute n;
end $$;
