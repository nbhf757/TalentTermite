-- Pest tech weekly production bonus, live (Nathan 2026-12-16, from his "Pest Tech Production / HR Bonus" tracker).
-- Tracker math, per tech per Mon-Fri week:
--   bonus = 19% of weekly production - regular hourly wages (hours x $20, 1.5x past 40); negative = no bonus.
--   $/hr = production / hours; target $135/hr; "goal hours" = production / $135.
-- Nathan: "there's a sweet spot for production per hour. Too little, they need to pick up the pace, too much and they're
-- rushing" -> a Goldilocks band (settings low/high/rush). Use a flat $20. Techs may see their own production $ here.
-- Hours: the tracker uses Commonwealth clocked hours (weekly upload, crew_payroll_hours, Sun-Sat week_start). Until
-- that week's hours are loaded we use the live GPS/FieldRoutes day span (pest_tech_days), labeled as an estimate.
-- Production: the app's FieldRoutes estimate (plan visits at yearly value / visits a year, initials at their total),
-- the same number the pest scoreboard uses. It is an estimate; the office's production report is what pays.
-- Who sees what: a tech sees only their own card; Mike Lemley (lead) and the owners (public.owners) see every tech.
insert into public.sched_settings (key, value) values ('pest_bonus', jsonb_build_object(
  'pct', 19, 'rate', 20, 'ot_after', 40, 'ot_mult', 1.5, 'target', 135,
  'low', 120, 'high', 160, 'rush', 180,  -- from the tracker: median $140/hr, middle half $122-160, top tenth $180+
  'techs', jsonb_build_array('Dylan Wright', 'Corey Mallard', 'Matt Thornton', 'Dakota Rench'),
  'payroll_names', jsonb_build_object('Corey Mallard', 'Wesley Mallard')))
on conflict (key) do nothing;

create or replace function public.pest_bonus(p_week date default null, p_as text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  cfg jsonb := (select value from sched_settings where key = 'pest_bonus');
  me pest_techs;
  boss boolean;
  today date := (now() at time zone 'America/New_York')::date;
  wk date := date_trunc('week', coalesce(p_week, today))::date;
  prev date := wk - 7;
  who text[];
  v_rows jsonb;
begin
  select * into me from pest_techs where user_id = auth.uid();
  boss := public.is_owner() or coalesce(me.is_lead, false);
  if p_as is not null and not boss then raise exception 'Only the owners or the lead tech can see another tech''s bonus.'; end if;
  if p_as is null and not boss and me.tech_name is null then raise exception 'You are not set up as a pest tech yet. Ask Nathan to add you.'; end if;
  who := case when p_as is not null then array[p_as]
              when boss and (me.tech_name is null or me.is_lead) then array(select jsonb_array_elements_text(cfg->'techs'))
              else array[me.tech_name] end;

  with td as (select * from public.pest_tech_days(prev, least(wk + 6, today))),
  w as (select t.tech, x.ws, x.cur,
      coalesce((select sum(revenue) from td where td.tech = t.tech and td.day between x.ws and x.ws + 6), 0) prod,
      (select sum(hours) from td where td.tech = t.tech and td.day between x.ws and x.ws + 6) est_h,
      (select count(*) from td where td.tech = t.tech and td.day between x.ws and x.ws + 6 and td.done > 0) days,
      (select worked_hours from crew_payroll_hours p where p.week_start = x.ws - 1
         and lower(p.employee) = lower(coalesce(cfg->'payroll_names'->>t.tech, t.tech)) limit 1) pay_h
    from unnest(who) t(tech), (values (wk, true), (prev, false)) x(ws, cur)),
  c as (select w.*, coalesce(pay_h, est_h, 0) h, case when pay_h is not null then 'payroll' else 'estimate' end h_src from w),
  m as (select c.*,
      (cfg->>'rate')::numeric * least(h, (cfg->>'ot_after')::numeric)
        + (cfg->>'rate')::numeric * (cfg->>'ot_mult')::numeric * greatest(h - (cfg->>'ot_after')::numeric, 0) wages,
      prod * (cfg->>'pct')::numeric / 100 cap
    from c)
  select coalesce(jsonb_agg(jsonb_build_object(
      'tech', tech, 'week', ws, 'current', cur, 'production', round(prod), 'hours', round(h, 1), 'hours_src', h_src,
      'days', days, 'per_hour', case when h > 0 then round(prod / h) end,
      'wages', round(wages), 'cap', round(cap), 'bonus', round(greatest(cap - wages, 0)), 'short', round(least(cap - wages, 0)),
      'goal_hours', round(prod / (cfg->>'target')::numeric, 1),
      'on_bonus', tech in (select jsonb_array_elements_text(cfg->'techs')))
    order by cur desc, tech), '[]') into v_rows
  from m;

  return jsonb_build_object('week', wk, 'today', today, 'all', array_length(who, 1) > 1,
    'rules', cfg - 'payroll_names' - 'techs', 'rows', v_rows);
end $$;
revoke execute on function public.pest_bonus(date, text) from public, anon;
grant execute on function public.pest_bonus(date, text) to authenticated;
