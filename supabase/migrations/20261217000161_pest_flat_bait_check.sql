-- Nathan 2026-12-17: "we count them as $100 each" -- every completed Sentricon bait check is a flat $100 of production
-- (his bonus tracker), not renewal / 2 (~$190 avg, with a bad $2,079 record). Flat values per FR visit type live in
-- sched_settings pest_bonus.flat_values; pest_tech_days (bonus $/hr + office scoreboard revenue) uses them first.
update sched_settings set value = value || '{"flat_values": {"Sentricon - Check Bait": 100}}'::jsonb where key = 'pest_bonus';

create or replace function public.pest_tech_days(d1 date, d2 date)
 returns table(tech text, day date, routed integer, done integer, revenue numeric, hours numeric, hours_src text)
 language sql stable security definer set search_path to 'public'
as $function$
  with s as (select value from sched_settings where key = 'pest_game'),
  fv as (select coalesce(value->'flat_values', '{}') f from sched_settings where key = 'pest_bonus'),
  ap as (
    select v.tech_name as tech, v.day, v.status,
      case when v.is_reservice then 0
           when (select f ? v.type_name from fv) then (select (f->>v.type_name)::numeric from fv)
           when sb.frequency > 0 then coalesce(
             case when v.appointment_id = sb.raw->>'initialAppointmentID' then nullif(nullif(sb.raw->>'initialServiceTotal', '')::numeric, 0) end,
             case when nullif(sb.raw->>'annualRecurringServices', '')::numeric > 0
               then coalesce(nullif(sb.raw->>'annualRecurringValue', '')::numeric, 0) / (sb.raw->>'annualRecurringServices')::numeric end,
             v.est_value, 0)
           else coalesce(v.est_value, 0) end as est_value,
      public.fr_ts(v.raw->>'timeIn') as tin, public.fr_ts(v.raw->>'timeOut') as tout
    from sched_appt_value v left join sched_subs sb on sb.subscription_id = v.subscription_id where v.crew_kind = 'pest' and v.day between d1 and d2 and v.status in (0, 1)),
  fr as (
    select tech, day, count(*)::int routed, count(*) filter (where status = 1)::int done,
      coalesce(sum(est_value) filter (where status = 1), 0) revenue,
      extract(epoch from (max(tout) - min(tin))) / 3600.0 as fr_span
    from ap group by 1, 2),
  g as (
    select t.usual_driver as tech, st.day, extract(epoch from (max(st.arrive) - min(st.depart))) / 3600.0 as gps_span, count(*) n
    from gps_stops st join trucks t on t.raven_id = st.raven_id
    where st.day between d1 and d2 and t.usual_driver in (select tech_name from sched_crews where kind = 'pest')
    group by 1, 2)
  select fr.tech, fr.day, fr.routed, fr.done, round(fr.revenue, 2),
    round(case when g.n >= 3 and g.gps_span between 2 and 14 then g.gps_span
               when fr.fr_span > 0 then fr.fr_span + coalesce((select (value->>'fr_hours_pad')::numeric from s), 0.75) end, 2),
    case when g.n >= 3 and g.gps_span between 2 and 14 then 'gps' when fr.fr_span > 0 then 'fr' end
  from fr left join g on g.tech = fr.tech and g.day = fr.day $function$;

-- Cached pest scoreboards hold old revenue
delete from pest_cache;
