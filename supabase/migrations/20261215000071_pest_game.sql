-- Pest tech game (Nathan 2026-12-15: "gamify this screen for techs ... time on site accuracy and leads sent, with sales
-- credit being a byproduct"; approved the preview with: weekly lead goal 5, booked inspection +100, streak MULTIPLIER).
-- Points (bragging rights only, pay is separate):
--   +5 per stop on target (GPS time within the tolerance of FieldRoutes allotted, see pest_time_rule)
--   -4 per rushed stop (under half the allotted time)
--   +25 per counted lead, +100 when a counted lead books (status booked or sold)
--   x streak multiplier on that day's points: 5+ day streak 1.2x, 10+ 1.35x, 20+ 1.5x
--   +50 weekly challenge (5 counted leads AND 80% on target that Mon-Sun week)
-- Streak = consecutive days (with GPS-scored stops) at 80%+ on target. Days with no scored stops (off, rain) pause it;
-- today never breaks it until the day is over.
update public.sched_settings set value = value || jsonb_build_object('game', jsonb_build_object(
  'on_target', 5, 'rushed', -4, 'lead', 25, 'booked', 100,
  'weekly_leads', 5, 'streak_pct', 80, 'challenge_bonus', 50,
  'mult', jsonb_build_array(jsonb_build_array(20, 1.5), jsonb_build_array(10, 1.35), jsonb_build_array(5, 1.2))))
where key = 'pest_game';

-- GPS-scored stops per tech per day (same rules as pest_time_accuracy).
create or replace function public.pest_time_days(d1 date, d2 date)
returns table(tech text, day date, scored int, on_target int, rushed int) language sql stable security definer set search_path = public as $$
  with v as (select fr_appointment_id, sum(minutes) gps_min from job_site_visits
      where day between d1 and d2 and match_kind is distinct from 'later_day' group by 1),
  a as (select g.tech_name, g.day, g.duration allot, v.gps_min
    from gps_fr_appts g join v on v.fr_appointment_id = g.appointment_id
    where g.day between d1 and d2 and g.status = 1 and coalesce(g.duration, 0) > 0
      and g.tech_name in (select tech_name from sched_crews where kind = 'pest')),
  r as (select a.*, (public.pest_time_rule(a.day)->>'tol')::numeric tol, (public.pest_time_rule(a.day)->>'rushed_pct')::numeric rp from a)
  select tech_name, day, count(*)::int, count(*) filter (where abs(gps_min - allot) <= allot * tol / 100)::int,
    count(*) filter (where gps_min < allot * rp / 100)::int
  from r group by tech_name, day $$;
revoke execute on function public.pest_time_days(date, date) from public, anon, authenticated;

-- Points per tech per day, with the streak and multiplier as of that day. Looks back 90 days for the streak.
create or replace function public.pest_game_days(d1 date, d2 date)
returns table(tech text, day date, scored int, on_target int, rushed int, leads int, booked int, base numeric, streak int, mult numeric, pts numeric)
language sql stable security definer set search_path = public as $$
  with g as (select value->'game' g from sched_settings where key = 'pest_game'),
  today as (select (now() at time zone 'America/New_York')::date t),
  td as (select * from public.pest_time_days(d1 - 90, d2)),
  ld as (select tech_name tech, (created_at at time zone 'America/New_York')::date as day, count(*)::int n
    from pest_leads where counts and tech_name is not null group by 1, 2),
  bk as (select tech_name tech, (coalesce(status_at, created_at) at time zone 'America/New_York')::date as day, count(*)::int n
    from pest_leads where counts and status in ('booked', 'sold') and tech_name is not null group by 1, 2),
  k as (select tech, day from td union select tech, day from ld union select tech, day from bk),
  d as (select k.tech, k.day, coalesce(td.scored, 0) scored, coalesce(td.on_target, 0) on_target, coalesce(td.rushed, 0) rushed,
      coalesce(ld.n, 0) leads, coalesce(bk.n, 0) booked
    from k left join td using (tech, day) left join ld using (tech, day) left join bk using (tech, day)
    where k.day between d1 - 90 and d2),
  s as (select d.*,
      (d.scored > 0 and 100.0 * d.on_target / d.scored >= (g.g->>'streak_pct')::numeric) good,
      (d.scored > 0 and 100.0 * d.on_target / d.scored < (g.g->>'streak_pct')::numeric and d.day < today.t) bad
    from d, g, today),
  isl as (select s.*, sum(bad::int) over (partition by tech order by day) grp from s),
  st as (select isl.*, case when good then count(*) filter (where good) over (partition by tech, grp order by day)
                            when bad then 0 end s0 from isl),
  -- days with no scored stops (or today so far below goal) carry the last streak value
  st2 as (select st.*, count(s0) over (partition by tech order by day) grp2 from st),
  st3 as (select st2.*, coalesce(max(s0) over (partition by tech, grp2), 0) streak_now from st2),
  m as (select st3.*,
      coalesce((select (e->>1)::numeric from g, jsonb_array_elements(g.g->'mult') e where st3.streak_now >= (e->>0)::int limit 1), 1) mult,
      st3.on_target * (g.g->>'on_target')::numeric + st3.rushed * (g.g->>'rushed')::numeric
        + st3.leads * (g.g->>'lead')::numeric + st3.booked * (g.g->>'booked')::numeric base
    from st3, g)
  select tech, day, scored, on_target, rushed, leads, booked, base, streak_now::int, mult, round(base * mult)
  from m where day between d1 and d2 $$;
revoke execute on function public.pest_game_days(date, date) from public, anon, authenticated;

-- The game screen. Everyone sees every tech's points, on-target %, leads, booked, sales credit and streak.
-- p_as: office or the lead viewing as a tech (same check as pest_scoreboard_as).
create or replace function public.pest_game(p_from date default null, p_to date default null, p_as text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me pest_techs;
  full_view boolean;
  today date := (now() at time zone 'America/New_York')::date;
  wk date := date_trunc('week', today)::date;
  d1 date := coalesce(p_from, wk);
  d2 date := least(coalesce(p_to, today), today);
  st jsonb := (select value from sched_settings where key = 'pest_game');
  g jsonb := st->'game';
  v_rows jsonb; feed jsonb; badges jsonb; mine jsonb; ch jsonb; days jsonb; alld jsonb;
begin
  select * into me from pest_techs where user_id = auth.uid();
  full_view := public.my_role() in ('admin','manager','office') or coalesce(me.is_lead, false);
  if p_as is not null then
    if not full_view then raise exception 'Only the office or the lead tech can view as a tech.'; end if;
    me := null; me.tech_name := p_as; me.is_lead := false;
  end if;
  if not full_view and me.tech_name is null then raise exception 'You are not set up as a pest tech yet. Ask Nathan to add you.'; end if;

  -- every tech-day once (pest_game_days is the slow part), reused below
  select coalesce(jsonb_agg(to_jsonb(x)), '[]') into alld from public.pest_game_days(least(d1, wk, date '2026-12-01'), today) x;

  -- weekly challenge per tech, for every Mon-Sun week starting in the range (bonus counted in the range)
  with gd as (select * from jsonb_to_recordset(alld) as x(tech text, day date, scored int, on_target int, rushed int, leads int, booked int, base numeric, streak int, mult numeric, pts numeric) where x.day between least(d1, wk) and d2),
  techs as (select tech_name tech from sched_crews where kind = 'pest'),
  w as (select tech, date_trunc('week', day)::date wkd, sum(leads) leads, sum(scored) scored, sum(on_target) on_target
    from gd group by 1, 2),
  wc as (select tech, count(*) filter (where leads >= (g->>'weekly_leads')::int and scored > 0
        and 100.0 * on_target / scored >= (g->>'streak_pct')::numeric and wkd between d1 and d2) wins from w group by 1),
  agg as (select t.tech,
      coalesce(sum(gd.pts) filter (where gd.day between d1 and d2), 0) + coalesce(max(wc.wins), 0) * (g->>'challenge_bonus')::numeric points,
      coalesce(sum(gd.scored) filter (where gd.day between d1 and d2), 0)::int scored,
      coalesce(sum(gd.on_target) filter (where gd.day between d1 and d2), 0)::int on_target,
      coalesce(sum(gd.rushed) filter (where gd.day between d1 and d2), 0)::int rushed,
      coalesce(sum(gd.leads) filter (where gd.day between d1 and d2), 0)::int leads,
      coalesce(sum(gd.booked) filter (where gd.day between d1 and d2), 0)::int booked,
      (select x.streak from jsonb_to_recordset(alld) as x(tech text, day date, scored int, on_target int, rushed int, leads int, booked int, base numeric, streak int, mult numeric, pts numeric) where x.tech = t.tech order by x.day desc limit 1) streak,
      coalesce(max(wc.wins), 0)::int challenge_wins
    from techs t left join gd on gd.tech = t.tech left join wc on wc.tech = t.tech group by t.tech),
  r as (select agg.*,
      case when scored > 0 then round(100.0 * on_target / scored) end on_pct,
      coalesce((public.pest_tech_pay(tech, d1, d2)->>'sales_credit')::numeric, 0) credit,
      coalesce((select (e->>1)::numeric from jsonb_array_elements(g->'mult') e where coalesce(agg.streak, 0) >= (e->>0)::int limit 1), 1) mult
    from agg),
  rk as (select r.*, rank() over (order by points desc, tech) pos, count(*) over () n from r)
  select coalesce(jsonb_agg(jsonb_build_object('tech', tech, 'me', tech = me.tech_name, 'pos', pos, 'of', n,
      'points', round(points), 'on_pct', on_pct, 'scored', scored, 'on_target', on_target, 'rushed', rushed,
      'leads', leads, 'booked', booked, 'credit', credit, 'streak', coalesce(streak, 0), 'mult', mult,
      'challenge_wins', challenge_wins) order by pos), '[]') into v_rows from rk;

  -- my points breakdown + this week's challenge + my last 5 workdays for the streak strip
  if me.tech_name is not null then
    select jsonb_build_object(
      'on_target', coalesce(sum(on_target), 0), 'on_target_pts', coalesce(sum(on_target), 0) * (g->>'on_target')::numeric,
      'rushed', coalesce(sum(rushed), 0), 'rushed_pts', coalesce(sum(rushed), 0) * (g->>'rushed')::numeric,
      'leads', coalesce(sum(leads), 0), 'leads_pts', coalesce(sum(leads), 0) * (g->>'lead')::numeric,
      'booked', coalesce(sum(booked), 0), 'booked_pts', coalesce(sum(booked), 0) * (g->>'booked')::numeric,
      'streak_pts', coalesce(sum(pts - base), 0))
      into mine from jsonb_to_recordset(alld) as x(tech text, day date, scored int, on_target int, rushed int, leads int, booked int, base numeric, streak int, mult numeric, pts numeric) where x.tech = me.tech_name and x.day between d1 and d2;
    select jsonb_build_object('leads', coalesce(sum(leads), 0), 'goal_leads', (g->>'weekly_leads')::int,
      'scored', coalesce(sum(scored), 0), 'on_target', coalesce(sum(on_target), 0),
      'on_pct', case when sum(scored) > 0 then round(100.0 * sum(on_target) / sum(scored)) end,
      'goal_pct', (g->>'streak_pct')::int, 'bonus', (g->>'challenge_bonus')::int,
      'ends', wk + 4)
      into ch from jsonb_to_recordset(alld) as x(tech text, day date, scored int, on_target int, rushed int, leads int, booked int, base numeric, streak int, mult numeric, pts numeric) where x.tech = me.tech_name and x.day >= wk;
    select coalesce(jsonb_agg(jsonb_build_object('day', dd::date,
        'pct', (select case when x.scored > 0 then round(100.0 * x.on_target / x.scored) end from jsonb_to_recordset(alld) as x(tech text, day date, scored int, on_target int, rushed int, leads int, booked int, base numeric, streak int, mult numeric, pts numeric) where x.tech = me.tech_name and x.day = dd::date)) order by dd), '[]')
      into days from generate_series(wk, wk + 4, interval '1 day') dd;

    -- badges (all time)
    with ld as (select * from pest_leads where tech_name = me.tech_name),
    gd as (select * from jsonb_to_recordset(alld) as x(tech text, day date, scored int, on_target int, rushed int, leads int, booked int, base numeric, streak int, mult numeric, pts numeric) where x.tech = me.tech_name),
    wk2 as (select date_trunc('week', day)::date w, sum(scored) s, sum(on_target) o from gd group by 1)
    select jsonb_build_object(
      'first_lead', exists (select 1 from ld where counts),
      'dialed_in', exists (select 1 from wk2 where s >= 10 and 100.0 * o / s >= 90),
      'streak5', coalesce((select max(streak) from gd), 0) >= 5,
      'eagle_eye', exists (select 1 from ld where counts group by date_trunc('month', created_at at time zone 'America/New_York') having count(*) >= 5),
      'first_sale', exists (select 1 from ld where status = 'sold'),
      'week_winner', exists (
        select 1 from (select date_trunc('week', day)::date w, tech, sum(pts) p from jsonb_to_recordset(alld) as x(tech text, day date, scored int, on_target int, rushed int, leads int, booked int, base numeric, streak int, mult numeric, pts numeric) where x.day < wk group by 1, 2) a
        where a.tech = me.tech_name and a.p > 0 and a.p = (select max(p) from (select date_trunc('week', day)::date w2, tech t2, sum(pts) p
          from jsonb_to_recordset(alld) as x(tech text, day date, scored int, on_target int, rushed int, leads int, booked int, base numeric, streak int, mult numeric, pts numeric) where x.day < wk group by 1, 2) b where b.w2 = a.w)),
      'streak20', coalesce((select max(streak) from gd), 0) >= 20,
      'credit10k', coalesce((select sum(sold_amount) from ld where status = 'sold'), 0)
                   * (st->>'sales_credit_pct')::numeric / 100 >= 10000)
      into badges;
  end if;

  -- team wins, last 14 days: sold and booked leads, streak milestones
  with ev as (
    select coalesce(status_at, created_at) at_, 'sold' kind, tech_name tech,
      round(sold_amount * (st->>'sales_credit_pct')::numeric / 100) credit, sold_amount amount, auto_sold what
    from pest_leads where status = 'sold' and coalesce(status_at, created_at) > now() - interval '14 days'
    union all
    select coalesce(status_at, created_at), 'booked', tech_name, null, null, auto_booked
    from pest_leads where status = 'booked' and coalesce(status_at, created_at) > now() - interval '14 days'
    union all
    select (x.day + time '17:00') at time zone 'America/New_York', 'streak', x.tech, null, x.streak, null
    from jsonb_to_recordset(alld) as x(tech text, day date, scored int, on_target int, rushed int, leads int, booked int, base numeric, streak int, mult numeric, pts numeric) where x.day >= today - 14 and x.streak in (5, 10, 20) and x.scored > 0
      and 100.0 * x.on_target / x.scored >= (g->>'streak_pct')::numeric)
  select coalesce(jsonb_agg(jsonb_build_object('at', at_, 'kind', kind, 'tech', tech, 'credit', credit, 'amount', amount, 'what', what)
    order by at_ desc), '[]') into feed from (select * from ev order by at_ desc limit 8) e;

  return jsonb_build_object('from', d1, 'to', d2, 'today', today, 'me', me.tech_name, 'full', full_view and p_as is null,
    'rules', g, 'rows', v_rows, 'mine', mine, 'challenge', ch, 'week_days', days, 'badges', badges, 'feed', feed);
end $$;
revoke execute on function public.pest_game(date, date, text) from public, anon;
grant execute on function public.pest_game(date, date, text) to authenticated;
