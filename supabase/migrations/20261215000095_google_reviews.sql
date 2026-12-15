-- Google review shout-outs + an attributable review link (Nathan 2026-12-15: "search google reviews and see if anyone
-- in their crew is shouted out" / "quickly send a customer a review link that's attributable"; then "a similar review
-- or shout out for the pest technicians"). APPLIED live Dec 15 4:30 PM ET (Nathan: "credit the team for reviews found in windsor"); app UI held with PR 67.
--
-- Reviews come from Google Business Profile (both locations) through Windsor.ai, nightly (edge fn review-sync).
-- Google review links can't carry a tag, so a review is credited, in this order:
--   1. link: the customer opened our tracked review link (review-link?t=...) within 14 days before the review, and the
--      reviewer's last name matches the customer, or the review came within 3 hours of the click
--   2. visit: the reviewer's last name matches a customer a crew or pest tech serviced (completed) in the 14 days before
--   3. named: the review names exactly one crew or pest tech (first names from settings / pest techs)
-- 4-5 star reviews only. Each credited review = +25 behavior points (crews: on the crew; pest: on the tech), which the
-- streak multiplier applies to. Revenue points are never touched.

insert into public.sched_settings (key, value) values ('reviews', jsonb_build_object(
  'points', 25, 'min_stars', 4, 'window_days', 14, 'link_click_hours', 3,
  'review_url', jsonb_build_object(
    'foundation', 'https://search.google.com/local/writereview?placeid=ChIJCx4NgaPruokRCAb0hWRdeIw',
    'pest', 'https://search.google.com/local/writereview?placeid=ChIJKSYy72bruokR6kSP896rVD8'),
  'crew_names', jsonb_build_object(
    'Vanguard', jsonb_build_array('Nelson', 'Michael'),
    'Sonic', jsonb_build_array('William', 'Will', 'Anthony', 'Jimmie', 'Jimmy'),
    'Wood crew', jsonb_build_array('Kyle', 'Zach', 'Zack', 'Ed', 'Eddie'),
    'Burke (floater)', jsonb_build_array('Burke'))))
on conflict (key) do update set value = excluded.value;

create table if not exists public.gbp_reviews (
  review_id text primary key,
  location text,                       -- 'Talent Pest Control' / 'Talent Foundation Solutions'
  created_at timestamptz not null,
  reviewer text,
  stars int,
  comment text,
  synced_at timestamptz not null default now()
);
alter table public.gbp_reviews enable row level security;

-- One tracked link per appointment (reused when asked again).
create table if not exists public.review_asks (
  token text primary key,
  appointment_id text not null unique,
  kind text not null check (kind in ('crew', 'pest')),
  who text not null,                   -- crew label, or the pest tech's name
  customer_id text,
  customer_name text,
  location text not null default 'foundation',
  created_by uuid,
  created_at timestamptz not null default now(),
  clicks int not null default 0,
  first_click_at timestamptz
);
alter table public.review_asks enable row level security;

create table if not exists public.review_credits (
  review_id text primary key references public.gbp_reviews on delete cascade,
  kind text not null,
  who text not null,
  appointment_id text,
  how text not null,                   -- link / visit / named
  named text,                          -- the name the review used, if any
  day date not null,
  stars int,
  reviewer_first text,
  comment text
);
alter table public.review_credits enable row level security;

create or replace function public.review_match() returns int language plpgsql security definer set search_path = public as $$
declare st jsonb := (select value from sched_settings where key = 'reviews'); n int;
begin
  delete from review_credits where true;
  with r as (
    select g.*, (g.created_at at time zone 'America/New_York')::date rday,
      lower(regexp_replace((regexp_split_to_array(trim(g.reviewer), '\s+'))[array_length(regexp_split_to_array(trim(g.reviewer), '\s+'), 1)], '[^a-zA-Z]', '', 'g')) lname
    from gbp_reviews g where g.stars >= (st->>'min_stars')::int and g.created_at > now() - interval '180 days'),
  names as (
    select 'crew' kind, c.key who, n.value #>> '{}' nm from jsonb_each(st->'crew_names') c, jsonb_array_elements(c.value) n
    union all
    select 'pest', tech_name, split_part(tech_name, ' ', 1) from sched_crews where kind = 'pest'),
  named as (
    select r.review_id, min(n.kind) kind, min(n.who) who, min(n.nm) nm, count(distinct n.who) k
    from r join names n on r.comment ~* ('\m' || n.nm || '\M') group by r.review_id),
  link as (
    select distinct on (r.review_id) r.review_id, a.kind, a.who, a.appointment_id
    from r join review_asks a on a.first_click_at between r.created_at - make_interval(days => (st->>'window_days')::int) and r.created_at
      and ((length(r.lname) >= 3 and a.customer_name ilike '%' || r.lname || '%')
        or a.first_click_at > r.created_at - make_interval(hours => (st->>'link_click_hours')::int))
    order by r.review_id, a.first_click_at desc),
  visit as (
    select distinct on (r.review_id) r.review_id, case c.kind when 'pest' then 'pest' else 'crew' end kind,
      case c.kind when 'pest' then s.tech_name else c.crew end who, s.appointment_id::text appointment_id
    from r join sched_appts s on s.status = 1 and s.day between r.rday - (st->>'window_days')::int and r.rday
      and length(r.lname) >= 3 and s.customer_name ilike '%' || r.lname || '%'
    join sched_crews c on c.tech_name = s.tech_name and c.kind in ('crew', 'pest') and c.crew <> 'Ian'
    order by r.review_id, s.day desc)
  insert into review_credits (review_id, kind, who, appointment_id, how, named, day, stars, reviewer_first, comment)
  select r.review_id,
    coalesce(l.kind, v.kind, nd.kind), coalesce(l.who, v.who, nd.who), coalesce(l.appointment_id, v.appointment_id),
    case when l.review_id is not null then 'link' when v.review_id is not null then 'visit' else 'named' end,
    case when nd.k = 1 then nd.nm end, r.rday, r.stars, split_part(trim(r.reviewer), ' ', 1), left(r.comment, 400)
  from r left join link l using (review_id) left join visit v using (review_id) left join named nd on nd.review_id = r.review_id
  where l.review_id is not null or v.review_id is not null or nd.k = 1;
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.review_match() from public, anon, authenticated;

-- Shout-outs for the crew and pest games (everyone in the app sees them, like the leaderboards). Reviews are public on
-- Google anyway; only the reviewer's first name is returned.
create or replace function public.review_shoutouts(p_from date, p_to date) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('points', (select (value->>'points')::int from sched_settings where key = 'reviews'),
    'rows', coalesce(jsonb_agg(jsonb_build_object('day', day, 'kind', kind, 'who', who, 'how', how, 'named', named,
      'stars', stars, 'first', reviewer_first, 'comment', comment) order by day desc), '[]'))
  from review_credits where day between p_from and p_to and public.my_role() is not null $$;
revoke execute on function public.review_shoutouts(date, date) from public, anon;
grant execute on function public.review_shoutouts(date, date) to authenticated;

-- Pest game: credited reviews add to the tech's day points (before the streak multiplier). Same as migration 71's
-- pest_game_days plus the rv CTE. CHECK AT SHIP TIME that the live function still matches migration 71 (md5 of
-- pg_get_functiondef was aa22b89e5d9b63602d454477c28bde55 on Dec 15) before applying.
create or replace function public.pest_game_days(d1 date, d2 date)
returns table(tech text, day date, scored int, on_target int, rushed int, leads int, booked int, base numeric, streak int, mult numeric, pts numeric)
language sql stable security definer set search_path = public as $$
  with g as (select value->'game' g from sched_settings where key = 'pest_game'),
  rp as (select coalesce((select (value->>'points')::numeric from sched_settings where key = 'reviews'), 0) p),
  today as (select (now() at time zone 'America/New_York')::date t),
  td as (select * from public.pest_time_days(d1 - 90, d2)),
  ld as (select tech_name tech, (created_at at time zone 'America/New_York')::date as day, count(*)::int n
    from pest_leads where counts and tech_name is not null group by 1, 2),
  bk as (select tech_name tech, (coalesce(status_at, created_at) at time zone 'America/New_York')::date as day, count(*)::int n
    from pest_leads where counts and status in ('booked', 'sold') and tech_name is not null group by 1, 2),
  rv as (select who tech, day, count(*)::int n from review_credits where kind = 'pest' group by 1, 2),
  k as (select tech, day from td union select tech, day from ld union select tech, day from bk union select tech, day from rv),
  d as (select k.tech, k.day, coalesce(td.scored, 0) scored, coalesce(td.on_target, 0) on_target, coalesce(td.rushed, 0) rushed,
      coalesce(ld.n, 0) leads, coalesce(bk.n, 0) booked, coalesce(rv.n, 0) reviews
    from k left join td using (tech, day) left join ld using (tech, day) left join bk using (tech, day) left join rv using (tech, day)
    where k.day between d1 - 90 and d2),
  s as (select d.*,
      (d.scored > 0 and 100.0 * d.on_target / d.scored >= (g.g->>'streak_pct')::numeric) good,
      (d.scored > 0 and 100.0 * d.on_target / d.scored < (g.g->>'streak_pct')::numeric and d.day < today.t) bad
    from d, g, today),
  isl as (select s.*, sum(bad::int) over (partition by tech order by day) grp from s),
  st as (select isl.*, case when good then count(*) filter (where good) over (partition by tech, grp order by day)
                            when bad then 0 end s0 from isl),
  st2 as (select st.*, count(s0) over (partition by tech order by day) grp2 from st),
  st3 as (select st2.*, coalesce(max(s0) over (partition by tech, grp2), 0) streak_now from st2),
  m as (select st3.*,
      coalesce((select (e->>1)::numeric from g, jsonb_array_elements(g.g->'mult') e where st3.streak_now >= (e->>0)::int limit 1), 1) mult,
      st3.on_target * (g.g->>'on_target')::numeric + st3.rushed * (g.g->>'rushed')::numeric
        + st3.leads * (g.g->>'lead')::numeric + st3.booked * (g.g->>'booked')::numeric + st3.reviews * rp.p base
    from st3, g, rp)
  select tech, day, scored, on_target, rushed, leads, booked, base, streak_now::int, mult, round(base * mult)
  from m where day between d1 and d2 $$;
revoke execute on function public.pest_game_days(date, date) from public, anon, authenticated;

-- Nightly pull (needs the WINDSOR_API_KEY secret and a Windsor plan; the trial only reaches back 30 days):
-- select cron.schedule('review-nightly', '50 10 * * *', $$ select net.http_post(
--   url := 'https://twfqqacjsthstlywiice.supabase.co/functions/v1/review-sync',
--   headers := jsonb_build_object('x-sync-key', (select value from app_secrets where key = 'review_sync'), 'Content-Type', 'application/json'),
--   body := '{}'::jsonb) $$);

-- pest_game / pest_scoreboard_as are cached (pest thread, migration 73: pest_cache, refilled every 10 min by
-- pest-cache-warm). Clear it so review points show right away.
delete from public.pest_cache where true;
