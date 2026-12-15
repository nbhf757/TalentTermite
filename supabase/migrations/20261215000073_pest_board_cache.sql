-- Nathan 2026-12-15: "This statement time out keeps happening on pest techs." The scoreboard RPCs take ~0.3-0.5 s warm
-- but 2.6 s on average from the app (max 7 s, and some hit the 8 s limit), because each tech screen fires several of
-- them at once on a small database. Fix: keep each result for 15 minutes in pest_cache and pre-fill it every 10 minutes
-- on workdays for every pest tech (their own view and "View as tech"). The numbers come from FieldRoutes + GPS synced
-- every 30-60 minutes anyway. The real work moves to *_calc functions; the public names stay the same.
create table if not exists public.pest_cache (key text primary key, val jsonb not null, at timestamptz not null default now());
alter table public.pest_cache enable row level security;

alter function public.pest_scoreboard_as(date, date, text) rename to pest_scoreboard_as_calc;
alter function public.pest_game(date, date, text) rename to pest_game_calc;
revoke execute on function public.pest_scoreboard_as_calc(date, date, text) from public, anon, authenticated;
revoke execute on function public.pest_game_calc(date, date, text) from public, anon, authenticated;

-- Cache key: what the answer depends on. With p_as (office or the lead viewing as a tech) the answer is the same
-- for every allowed viewer, so it is shared; the permission check still runs (cheap) before a cached answer is used.
create or replace function public.pest_cached(p_fn text, p_from date, p_to date, p_as text, p_fresh interval default '15 minutes')
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  k text := p_fn || '|' || coalesce(p_from::text, '-') || '|' || coalesce(p_to::text, '-') || '|' || coalesce('as:' || p_as, 'u:' || coalesce(auth.uid()::text, '-'));
  v jsonb;
begin
  if p_as is not null and not (public.my_role() in ('admin','manager','office')
      or exists (select 1 from pest_techs where user_id = auth.uid() and is_lead)) then
    raise exception 'Only the office or the lead tech can view as a tech.';
  end if;
  select val into v from pest_cache where key = k and at > now() - p_fresh;
  if v is not null then return v; end if;
  if p_fn = 'board' then v := public.pest_scoreboard_as_calc(p_from, p_to, p_as);
  else v := public.pest_game_calc(p_from, p_to, p_as); end if;
  insert into pest_cache (key, val, at) values (k, v, now()) on conflict (key) do update set val = excluded.val, at = excluded.at;
  return v;
end $$;
revoke execute on function public.pest_cached(text, date, date, text, interval) from public, anon, authenticated;

create or replace function public.pest_scoreboard_as(p_from date default null, p_to date default null, p_as text default null)
returns jsonb language sql volatile security definer set search_path = public as $$
  select public.pest_cached('board', p_from, p_to, p_as) $$;
create or replace function public.pest_game(p_from date default null, p_to date default null, p_as text default null)
returns jsonb language sql volatile security definer set search_path = public as $$
  select public.pest_cached('game', p_from, p_to, p_as) $$;
-- pest_scoreboard() calls pest_scoreboard_as by name, so it picks up the cache too; it must be volatile to write it.
alter function public.pest_scoreboard(date, date) volatile;
revoke execute on function public.pest_scoreboard_as(date, date, text) from public, anon;
revoke execute on function public.pest_game(date, date, text) from public, anon;
grant execute on function public.pest_scoreboard_as(date, date, text) to authenticated;
grant execute on function public.pest_game(date, date, text) to authenticated;

-- Pre-fill what the app asks for first: the month board and the week game, for each tech as themselves and as
-- "View as tech" (computed under the lead's login). Same dates the app sends (lib/pest.ts boardRange).
create or replace function public.pest_cache_warm() returns int language plpgsql volatile security definer set search_path = public as $$
declare
  today date := (now() at time zone 'America/New_York')::date;
  mon date := date_trunc('month', today)::date;
  wk date := date_trunc('week', today)::date;
  lead uuid := (select user_id from pest_techs where is_lead limit 1);
  t record; n int := 0;
begin
  for t in select p.user_id, p.tech_name from pest_techs p join sched_crews c on c.tech_name = p.tech_name and c.kind = 'pest' loop
    perform set_config('request.jwt.claims', json_build_object('sub', t.user_id, 'role', 'authenticated')::text, true);
    perform public.pest_cached('board', mon, today, null, '9 minutes');
    perform public.pest_cached('game', wk, today, null, '9 minutes');
    if lead is not null then
      perform set_config('request.jwt.claims', json_build_object('sub', lead, 'role', 'authenticated')::text, true);
      perform public.pest_cached('board', mon, today, t.tech_name, '9 minutes');
      perform public.pest_cached('game', wk, today, t.tech_name, '9 minutes');
    end if;
    n := n + 1;
  end loop;
  perform set_config('request.jwt.claims', '', true);
  return n;
end $$;
revoke execute on function public.pest_cache_warm() from public, anon, authenticated;

select cron.schedule('pest-cache-warm', '*/10 11-23 * * 1-5', 'select public.pest_cache_warm()');
