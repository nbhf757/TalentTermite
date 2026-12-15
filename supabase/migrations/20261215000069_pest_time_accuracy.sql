-- Time-on-site accuracy scorecard for pest techs (Nathan 2026-12-15): "Score techs by FieldRoutes allotted for an
-- appointment vs GPS ... all techs see each other's scores ... realistic benchmarks based on historical data, that will
-- tighten over the next 90 days."
-- A completed visit with a GPS match is ON TARGET when GPS minutes on site are within the tolerance of the FieldRoutes
-- allotted minutes (appointment duration). History Sep 15-Dec 14 2026 (2,070 GPS-matched visits): team 75% within 50%,
-- 57% within 35%, 42% within 25%. So the window tightens: 50% now, 35% from Jan 15, 25% from Feb 14 2027. Goal 80% on target.
-- RUSHED = under half the allotted time (team 9% today). Visits with no GPS match (no truck stop of 8+ min) are not scored.
update public.sched_settings set value = value || jsonb_build_object('time_accuracy', jsonb_build_object(
  'steps', jsonb_build_array(
    jsonb_build_object('from', '2026-12-15', 'tol', 50),
    jsonb_build_object('from', '2027-01-15', 'tol', 35),
    jsonb_build_object('from', '2027-02-14', 'tol', 25)),
  'goal_pct', 80, 'rushed_pct', 50)) where key = 'pest_game';

-- The tolerance in force on a day, plus the next step.
create or replace function public.pest_time_rule(p_day date) returns jsonb language sql stable security definer set search_path = public as $$
  with s as (select value->'time_accuracy' t from sched_settings where key = 'pest_game'),
  st as (select (e->>'from')::date f, (e->>'tol')::int tol from s, jsonb_array_elements(s.t->'steps') e)
  select jsonb_build_object(
    'tol', coalesce((select tol from st where f <= p_day order by f desc limit 1), (select tol from st order by f limit 1)),
    'next_tol', (select tol from st where f > p_day order by f limit 1),
    'next_from', (select f from st where f > p_day order by f limit 1),
    'goal', (s.t->>'goal_pct')::int, 'rushed_pct', (s.t->>'rushed_pct')::int)
  from s $$;
grant execute on function public.pest_time_rule(date) to authenticated;

-- Per tech between two days: GPS-scored visits, on target (by the tolerance in force on each visit's day), rushed.
create or replace function public.pest_time_accuracy(d1 date, d2 date)
returns table(tech text, scored int, on_target int, pct numeric, rushed int) language sql stable security definer set search_path = public as $$
  with v as (select fr_appointment_id, sum(minutes) gps_min from job_site_visits
      where day between d1 and d2 and match_kind is distinct from 'later_day' group by 1),
  a as (select g.tech_name, g.day, g.duration allot, v.gps_min
    from gps_fr_appts g join v on v.fr_appointment_id = g.appointment_id
    where g.day between d1 and d2 and g.status = 1 and coalesce(g.duration, 0) > 0
      and g.tech_name in (select tech_name from sched_crews where kind = 'pest')),
  r as (select a.*, (public.pest_time_rule(a.day)->>'tol')::numeric tol, (public.pest_time_rule(a.day)->>'rushed_pct')::numeric rp from a)
  select tech_name, count(*)::int, count(*) filter (where abs(gps_min - allot) <= allot * tol / 100)::int,
    round(100.0 * count(*) filter (where abs(gps_min - allot) <= allot * tol / 100) / count(*), 0),
    count(*) filter (where gps_min < allot * rp / 100)::int
  from r group by tech_name $$;
revoke execute on function public.pest_time_accuracy(date, date) from public, anon, authenticated;

-- Scoreboard: time accuracy for every tech, visible to every tech, with its own rank.
do $mig$
declare d text := pg_get_functiondef('public.pest_scoreboard_as(date, date, text)'::regprocedure);
  n int;
begin
  if position('time_pct' in d) > 0 then return; end if;
  d := replace(d, $x$  fu as (select owner_tech tech$x$, $x$  ta as (select * from public.pest_time_accuracy(d1, d2)),
  fu as (select owner_tech tech$x$);
  d := replace(d, $x$coalesce(fu.n, 0) followups,$x$,
    $x$coalesce(fu.n, 0) followups, ta.scored time_scored, ta.on_target time_on, ta.pct time_pct, ta.rushed time_rushed,$x$);
  d := replace(d, $x$left join ld on ld.tech = a.tech$x$, $x$left join ld on ld.tech = a.tech left join ta on ta.tech = a.tech$x$);
  d := replace(d, $x$rank() over (order by leads desc) rank_leads$x$,
    $x$rank() over (order by leads desc) rank_leads, rank() over (order by time_pct desc nulls last) rank_time$x$);
  d := replace(d, $x$'of', x.n$x$,
    $x$'time_pct', x.time_pct, 'time_scored', x.time_scored, 'time_on', x.time_on, 'time_rushed', x.time_rushed, 'rank_time', x.rank_time, 'of', x.n$x$);
  d := replace(d, $x$'me', me.tech_name, 'rows', rows)$x$, $x$'me', me.tech_name, 'time_rule', public.pest_time_rule(today), 'rows', rows)$x$);
  n := (length(d) - length(replace(d, '''rank_time'', x.rank_time', ''))) / length('''rank_time'', x.rank_time');
  if n <> 2 or position('ta as (select' in d) = 0 or position('left join ta on' in d) = 0
     or position('''time_rule''' in d) = 0 or position('ta.pct time_pct' in d) = 0 then
    raise exception 'pest_scoreboard_as did not match (%)', n;
  end if;
  execute d;
end $mig$;
