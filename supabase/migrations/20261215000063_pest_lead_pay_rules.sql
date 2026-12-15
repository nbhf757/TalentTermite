-- Referral pay, Nathan's rules (2026-12-15): "$50 for every 5 'see somethings' and then $100 if the job sells", and the
-- small bonus "can't be one we're already going out to". Replaces the 5%-with-cap draft (bonus_pct/bonus_cap off).
-- A lead COUNTS toward the $50 sets only if, when it was sent, the customer had none of:
--   * an upcoming non-pest appointment already on the books (rep inspection, sit-down, crew job...)
--   * a non-pest visit in the last 30 days (we were just there)
--   * an open proposal (app proposal sent in the last 90 days and not signed or void, or an open SmarterLaunch/ArcSite one)
--   * another tech lead in the last 90 days
--   * (Nathan asked for safeguards, 2026-12-15) no photo attached
-- The office or the lead tech (Mike) can also mark a lead "doesn't count" with a reason (pest_lead_set_counts).
-- Every lead still goes to the office; the $100 when it sells is paid either way (the sale is what counts).
update public.sched_settings set value = (value - 'bonus_pct' - 'bonus_cap')
  || jsonb_build_object('lead_set_size', 5, 'lead_set_pay', 50, 'sold_pay', 100) where key = 'pest_game';

alter table public.pest_leads add column if not exists counts boolean;   -- counts toward the $50 sets
alter table public.pest_leads add column if not exists not_counted text;  -- why not, e.g. "Inspection already booked 12/18"
alter table public.pest_leads add column if not exists homeowner text check (homeowner in ('told', 'not_home'));  -- optional: did they mention it

-- Why a lead for this customer would NOT count (null = it counts). Used when the lead is saved.
create or replace function public.pest_lead_not_counted(p_customer text, p_at timestamptz, p_self uuid default null)
returns text language sql stable security definer set search_path = public as $$
  with t as (select (p_at at time zone 'America/New_York') loc, (p_at at time zone 'America/New_York')::date d)
  select coalesce(
    (select 'Already booked: ' || a.type_name || ' ' || to_char(a.day, 'FMMM/FMDD') from sched_appts a, t
      where a.customer_id = p_customer and a.status in (0, 1) and a.day >= t.d and a.date_added < t.loc
        and a.tech_name not in (select tech_name from sched_crews where kind = 'pest') order by a.day limit 1),
    (select 'We were just there: ' || a.type_name || ' ' || to_char(a.day, 'FMMM/FMDD') from sched_appts a, t
      where a.customer_id = p_customer and a.status = 1 and a.day between t.d - 30 and t.d - 1
        and a.tech_name not in (select tech_name from sched_crews where kind = 'pest') order by a.day desc limit 1),
    (select 'Open proposal #' || p.number from proposals p join customers c on c.id = p.customer_id, t
      where c.fr_customer_id = p_customer and p.signed_at is null and p.status not in ('void', 'signed')
        and p.created_at > p_at - interval '90 days' and p.created_at < p_at limit 1),
    (select 'Open proposal (' || o.source || ')' from outside_proposals o
      where o.fr_customer_id = p_customer and o.status not in ('signed', 'won', 'sold', 'lost', 'declined', 'void')
        and o.sent_at > (p_at - interval '90 days')::date limit 1),
    (select 'Already sent by ' || coalesce(l.tech_name, 'a tech') || ' ' || to_char(l.created_at at time zone 'America/New_York', 'FMMM/FMDD')
      from pest_leads l where l.fr_customer_id = p_customer and l.id is distinct from p_self
        and l.created_at between p_at - interval '90 days' and p_at order by l.created_at desc limit 1)) $$;
revoke execute on function public.pest_lead_not_counted(text, timestamptz, uuid) from public, anon, authenticated;

-- Stamp on insert (after the tech name). Leads typed in by address (no FieldRoutes customer) count; the office can
-- flip one to not counting if it turns out to be an existing job.
create or replace function public.pest_leads_stamp() returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.tech_name := coalesce((select tech_name from pest_techs where user_id = auth.uid()), new.tech_name);
  new.status := 'new'; new.status_by := null; new.status_at := null; new.sold_amount := null; new.alert := null;
  new.not_counted := coalesce(
    case when coalesce(cardinality(new.photos), 0) = 0 then 'No photo' end,
    case when new.fr_customer_id is not null then public.pest_lead_not_counted(new.fr_customer_id, now(), new.id) end);
  new.counts := new.not_counted is null;
  return new;
end $$;

-- Office (admin/manager/office) or the lead tech can flip whether a lead counts toward the $50 sets.
create or replace function public.pest_lead_set_counts(p_id uuid, p_counts boolean, p_reason text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not (public.my_role() in ('admin','manager','office')
          or exists (select 1 from pest_techs where user_id = auth.uid() and is_lead)) then
    raise exception 'Only the office or the lead tech can change this.';
  end if;
  if not p_counts and coalesce(trim(p_reason), '') = '' then raise exception 'Say why it does not count.'; end if;
  update pest_leads set counts = p_counts,
    not_counted = case when p_counts then null else 'Marked by office: ' || trim(p_reason) end
  where id = p_id;
end $$;
revoke execute on function public.pest_lead_set_counts(uuid, boolean, text) from public, anon;
grant execute on function public.pest_lead_set_counts(uuid, boolean, text) to authenticated;

-- Pay for one sold lead (flat).
create or replace function public.pest_lead_bonus(amount numeric) returns numeric language sql stable security definer set search_path = public as $$
  select case when coalesce(amount, 0) > 0 then coalesce((s.value->>'sold_pay')::numeric, 0) else 0 end
  from sched_settings s where s.key = 'pest_game' $$;

-- A tech's referral pay earned between two days: $50 each time their running count of counted leads passes a multiple of
-- 5, plus $100 per lead marked sold in the window.
create or replace function public.pest_tech_pay(p_tech text, d1 date, d2 date)
returns jsonb language sql stable security definer set search_path = public as $$
  with s as (select value v from sched_settings where key = 'pest_game'),
  c as (select
      count(*) filter (where (created_at at time zone 'America/New_York')::date < d1) before_n,
      count(*) filter (where (created_at at time zone 'America/New_York')::date <= d2) through_n
    from pest_leads where tech_name = p_tech and counts),
  sold as (select count(*) n from pest_leads where tech_name = p_tech and status = 'sold'
      and (coalesce(status_at, created_at) at time zone 'America/New_York')::date between d1 and d2)
  select jsonb_build_object(
    'sets', (c.through_n / (s.v->>'lead_set_size')::int) - (c.before_n / (s.v->>'lead_set_size')::int),
    'set_pay', ((c.through_n / (s.v->>'lead_set_size')::int) - (c.before_n / (s.v->>'lead_set_size')::int)) * (s.v->>'lead_set_pay')::numeric,
    'sold', sold.n, 'sold_pay', sold.n * (s.v->>'sold_pay')::numeric,
    'total', ((c.through_n / (s.v->>'lead_set_size')::int) - (c.before_n / (s.v->>'lead_set_size')::int)) * (s.v->>'lead_set_pay')::numeric
             + sold.n * (s.v->>'sold_pay')::numeric,
    'toward_next', c.through_n % (s.v->>'lead_set_size')::int, 'set_size', (s.v->>'lead_set_size')::int)
  from c, s, sold $$;
revoke execute on function public.pest_tech_pay(text, date, date) from public, anon, authenticated;

-- pest_today: what the tech has earned (sets + sales) and whether each recent lead counted.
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
        'findings', l.findings, 'status', l.status, 'counts', l.counts, 'not_counted', l.not_counted,
        'sold_amount', case when l.status = 'sold' then l.sold_amount end,
        'earned', case when l.status = 'sold' then public.pest_lead_bonus(l.sold_amount) end)) order by l.created_at desc), '[]')
      from (select * from pest_leads where tech_name = t order by created_at desc limit 10) l),
    'pay', jsonb_build_object('set_size', s->'lead_set_size', 'set_pay', s->'lead_set_pay', 'sold_pay', s->'sold_pay'),
    'earned', jsonb_build_object(
      'month', public.pest_tech_pay(t, date_trunc('month', d)::date, d),
      'year', public.pest_tech_pay(t, date_trunc('year', d)::date, d),
      'sent', (select count(*) from pest_leads x where x.tech_name = t),
      'sold', (select count(*) from pest_leads x where x.tech_name = t and x.status = 'sold')));
end $$;
revoke execute on function public.pest_today(text, date) from public, anon;
grant execute on function public.pest_today(text, date) to authenticated;


-- Scoreboard: referral pay per tech = $50 sets + $100 sales in the period (own row for techs; everyone for the lead and the office).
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
      (public.pest_tech_pay(tech_name, d1, d2)->>'total')::numeric bonus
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
