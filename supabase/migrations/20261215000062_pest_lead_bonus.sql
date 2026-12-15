-- Referral pay for pest techs (Nathan 2026-12-15: "5% of the sale price, maybe up to a fixed amount"). Each sold tech
-- lead earns bonus_pct of its sold amount, capped at bonus_cap per lead (null = no cap). Techs see what they've earned
-- on their page; the lead and the office see each tech's total on the scoreboard (for payroll). Set in pest_game.
update public.sched_settings set value = value || jsonb_build_object('bonus_pct', 5, 'bonus_cap', 250) where key = 'pest_game';

create or replace function public.pest_lead_bonus(amount numeric) returns numeric language sql stable security definer set search_path = public as $$
  select round(case when coalesce(amount, 0) <= 0 then 0
    else least(amount * coalesce((s.value->>'bonus_pct')::numeric, 0) / 100,
               coalesce(nullif(s.value->>'bonus_cap', '')::numeric, 1e12)) end, 2)
  from sched_settings s where s.key = 'pest_game' $$;
revoke execute on function public.pest_lead_bonus(numeric) from public, anon;
grant execute on function public.pest_lead_bonus(numeric) to authenticated;

-- pest_today: adds what the tech earned (this month, this year) and each recent lead's sale + earnings.
create or replace function public.pest_today(p_tech text default null, p_day date default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  t text := public.pest_tech_for(p_tech);
  d date := coalesce(p_day, (now() at time zone 'America/New_York')::date);
  s jsonb := (select value from sched_settings where key = 'pest_game');
begin
  if t is null then raise exception 'You are not set up as a pest tech yet. Ask Nathan to add you.'; end if;
  return jsonb_build_object('tech', t, 'day', d,
    'techs', (select coalesce(jsonb_agg(c.tech_name order by c.tech_name), '[]') from sched_crews c where c.kind = 'pest'),
    'stops', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'id', a.appointment_id, 'customer_id', a.customer_id, 'customer', a.customer_name,
        'address', concat_ws(', ', a.address, a.city), 'type', a.type_name, 'status', a.status, 'start', a.start_time,
        'done_at', public.fr_ts(a.raw->>'timeOut'),
        'prompt', a.type_name !~* '^Commercial',
        'leads', (select count(*) from pest_leads l where l.appointment_id = a.appointment_id)))
        order by (a.status = 1), public.fr_ts(a.raw->>'timeOut') desc nulls last, a.start_time), '[]')
      from sched_appts a
      where a.tech_name = t and a.day = d and a.status in (0, 1)),
    'recent', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', l.id, 'at', l.created_at, 'customer', l.customer_name,
        'findings', l.findings, 'status', l.status,
        'sold_amount', case when l.status = 'sold' then l.sold_amount end,
        'earned', case when l.status = 'sold' then public.pest_lead_bonus(l.sold_amount) end)) order by l.created_at desc), '[]')
      from (select * from pest_leads where tech_name = t order by created_at desc limit 10) l),
    'bonus', jsonb_build_object('pct', s->'bonus_pct', 'cap', s->'bonus_cap'),
    'earned', (select jsonb_build_object(
        'month', coalesce(sum(public.pest_lead_bonus(sold_amount)) filter (where status_at >= date_trunc('month', d)), 0),
        'year', coalesce(sum(public.pest_lead_bonus(sold_amount)) filter (where status_at >= date_trunc('year', d)), 0),
        'sold', count(*), 'sent', (select count(*) from pest_leads x where x.tech_name = t))
      from pest_leads where tech_name = t and status = 'sold'));
end $$;
revoke execute on function public.pest_today(text, date) from public, anon;
grant execute on function public.pest_today(text, date) to authenticated;

-- Scoreboard: referral pay per tech (own row for techs; everyone for the lead and the office).
create or replace function public.pest_scoreboard(p_from date default null, p_to date default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me pest_techs;
  full_view boolean;
  dollars boolean;
  today date := (now() at time zone 'America/New_York')::date;
  d1 date := coalesce(p_from, date_trunc('month', today)::date);
  d2 date := least(coalesce(p_to, today), today);
  st jsonb := (select value from sched_settings where key = 'pest_game');
  rows jsonb;
begin
  select * into me from pest_techs where user_id = auth.uid();
  full_view := public.my_role() in ('admin','manager','office') or coalesce(me.is_lead, false);
  if not full_view and me.tech_name is null then raise exception 'You are not set up as a pest tech yet. Ask Nathan to add you.'; end if;
  dollars := full_view or coalesce((st->>'techs_see_dollars')::boolean, false);
  with techs as (select tech_name tech from sched_crews where kind = 'pest'),
  td as (select * from public.pest_tech_days(d1, d2)),
  -- routed counts only days that have happened (today included: stops not done yet show as to-go)
  agg as (
    select t.tech, coalesce(sum(td.routed), 0)::int routed, coalesce(sum(td.done), 0)::int done,
      count(td.day) filter (where td.done > 0)::int days, coalesce(sum(td.revenue), 0) revenue,
      coalesce(sum(td.hours) filter (where td.done > 0 and td.day < today), 0) hours,
      coalesce(sum(td.revenue) filter (where td.done > 0 and td.day < today), 0) rev_for_rate,
      count(*) filter (where td.hours_src = 'gps')::int gps_days
    from techs t left join td on td.tech = t.tech group by t.tech),
  fu as (select owner_tech tech, count(*)::int n from public.pest_followups(d1, d2) where owner_tech is not null group by 1),
  sen as (
    select a.tech_name tech, count(*)::int routed, count(*) filter (where a.status = 1)::int done
    from sched_appts a where a.day between d1 and d2 and a.status in (0, 1)
      and a.type_name in (select jsonb_array_elements_text(st->'sentricon_types')) group by 1),
  ld as (
    select tech_name tech, count(*)::int sent, count(*) filter (where status = 'sold')::int sold,
      coalesce(sum(sold_amount) filter (where status = 'sold'), 0) sold_amount,
      coalesce(sum(public.pest_lead_bonus(sold_amount)) filter (where status = 'sold'), 0) bonus
    from pest_leads where (created_at at time zone 'America/New_York')::date between d1 and d2 group by 1),
  r as (
    select a.tech, a.routed, a.done, a.days, a.revenue, a.gps_days,
      round(a.hours, 1) hours,
      case when a.hours >= 4 then round(a.rev_for_rate / a.hours) end per_hour,
      coalesce(fu.n, 0) followups,
      case when a.done > 0 then round(100.0 * coalesce(fu.n, 0) / a.done, 1) end followup_pct,
      coalesce(sen.routed, 0) sen_routed, coalesce(sen.done, 0) sen_done,
      coalesce(ld.sent, 0) leads, coalesce(ld.sold, 0) leads_sold, coalesce(ld.sold_amount, 0) leads_sold_amount, coalesce(ld.bonus, 0) bonus,
      case when a.days > 0 then round(a.done::numeric / a.days, 1) end stops_per_day
    from agg a left join fu on fu.tech = a.tech left join sen on sen.tech = a.tech left join ld on ld.tech = a.tech
    where a.routed > 0 or coalesce(ld.sent, 0) > 0),
  ranked as (
    select r.*, count(*) over () n,
      rank() over (order by per_hour desc nulls last) rank_per_hour,
      rank() over (order by stops_per_day desc nulls last) rank_stops,
      rank() over (order by followup_pct asc nulls last) rank_followups,
      rank() over (order by leads desc) rank_leads
    from r)
  select coalesce(jsonb_agg(case
      when full_view or x.tech = me.tech_name then jsonb_strip_nulls(jsonb_build_object(
        'tech', x.tech, 'me', x.tech = me.tech_name, 'routed', x.routed, 'done', x.done, 'days', x.days,
        'stops_per_day', x.stops_per_day, 'followups', x.followups, 'followup_pct', x.followup_pct,
        'sen_routed', x.sen_routed, 'sen_done', x.sen_done, 'leads', x.leads, 'leads_sold', x.leads_sold,
        'hours', x.hours, 'gps_days', x.gps_days,
        'revenue', case when dollars then x.revenue end, 'per_hour', case when dollars then x.per_hour end,
        'leads_sold_amount', case when dollars then x.leads_sold_amount end,
        'bonus', case when full_view or x.tech = me.tech_name then x.bonus end,
        'rank_per_hour', x.rank_per_hour, 'rank_stops', x.rank_stops, 'rank_followups', x.rank_followups, 'rank_leads', x.rank_leads, 'of', x.n))
      else jsonb_build_object('tech', x.tech, 'rank_per_hour', x.rank_per_hour, 'rank_stops', x.rank_stops,
        'rank_followups', x.rank_followups, 'rank_leads', x.rank_leads, 'of', x.n) end
    order by x.rank_per_hour, x.tech), '[]') into rows
  from ranked x;
  return jsonb_build_object('from', d1, 'to', d2, 'today', today, 'full', full_view, 'dollars', dollars, 'me', me.tech_name, 'rows', rows);
end $$;
revoke execute on function public.pest_scoreboard(date, date) from public, anon;
grant execute on function public.pest_scoreboard(date, date) to authenticated;
