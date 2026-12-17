-- Mike Lemley on the bonus card for the $/hr speed gauge only (Nathan 2026-12-17: "His bonus isn't affected by this
-- but I still like the at a glance look at who's rushing"). sched_settings pest_bonus.speed_only lists techs shown with
-- the gauge but no bonus; their rows have on_bonus false + speed_only true (bonus/cap/short zeroed).
-- Also (Nathan 2026-12-17): Lindsey Dye + John Tessier may view every tech's card, like Mike and the owners (pest_bonus.viewers = user ids).
update sched_settings set value = value || '{"speed_only": ["Mike Lemley"], "viewers": ["567564d7-6fd5-4020-bbc5-823aaf3fda7a", "de15e387-104a-40af-a40d-595640afd633"]}'::jsonb
where key = 'pest_bonus';

create or replace function public.pest_bonus(p_week date default null, p_as text default null)
 returns jsonb language plpgsql stable security definer set search_path to 'public'
as $function$
declare
  cfg jsonb := (select value from sched_settings where key = 'pest_bonus');
  me pest_techs;
  boss boolean;
  today date := (now() at time zone 'America/New_York')::date;
  wk date := date_trunc('week', coalesce(p_week, today))::date;
  prev date := wk - 7;
  who text[];
  speed text[] := array(select jsonb_array_elements_text(coalesce(cfg->'speed_only', '[]')));
  v_rows jsonb;
begin
  select * into me from pest_techs where user_id = auth.uid();
  boss := public.is_owner() or coalesce(me.is_lead, false)
    or auth.uid()::text in (select jsonb_array_elements_text(coalesce(cfg->'viewers', '[]')));
  if p_as is not null and not boss then raise exception 'Only the owners or the lead tech can see another tech''s bonus.'; end if;
  if p_as is null and not boss and me.tech_name is null then raise exception 'You are not set up as a pest tech yet. Ask Nathan to add you.'; end if;
  who := case when p_as is not null then array[p_as]
              when boss and (me.tech_name is null or me.is_lead) then array(select jsonb_array_elements_text(cfg->'techs')) || speed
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
  m as (select c.*, c.tech = any(speed) so,
      (cfg->>'rate')::numeric * least(h, (cfg->>'ot_after')::numeric)
        + (cfg->>'rate')::numeric * (cfg->>'ot_mult')::numeric * greatest(h - (cfg->>'ot_after')::numeric, 0) wages,
      prod * (cfg->>'pct')::numeric / 100 cap
    from c)
  select coalesce(jsonb_agg(jsonb_build_object(
      'tech', tech, 'week', ws, 'current', cur, 'production', round(prod), 'hours', round(h, 1), 'hours_src', h_src,
      'days', days, 'per_hour', case when h > 0 then round(prod / h) end,
      'wages', round(wages), 'cap', case when so then 0 else round(cap) end,
      'bonus', case when so then 0 else round(greatest(cap - wages, 0)) end,
      'short', case when so then 0 else round(least(cap - wages, 0)) end,
      'goal_hours', round(prod / (cfg->>'target')::numeric, 1),
      'on_bonus', tech in (select jsonb_array_elements_text(cfg->'techs')),
      'speed_only', so)
    order by cur desc, so, tech), '[]') into v_rows
  from m;

  return jsonb_build_object('week', wk, 'today', today, 'all', array_length(who, 1) > 1,
    'rules', cfg - 'payroll_names' - 'techs' - 'speed_only' - 'viewers', 'rows', v_rows);
end $function$;
