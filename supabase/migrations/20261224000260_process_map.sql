-- Process map (Nathan 2026-12-24, item 9 of the Dec 24 list): the counts, waits and drop-off behind the app's Process tab.
-- process_map_refresh() works them out (about 4 seconds, so not on every open) and keeps one row a day, which also builds a history.
-- process_map() hands the newest row to admins and managers only. The steps, owners and wording live in app/src/lib/processMap.ts.
-- Read only: it changes nothing in FieldRoutes and nothing outside its own table.
create table if not exists public.process_map_days (day date primary key, data jsonb not null, at timestamptz not null default now());
alter table public.process_map_days enable row level security; -- no policies: read through process_map()

create or replace function public.process_map_calc() returns jsonb language sql stable security definer set search_path = public as $$
  with
  d as (select (now() at time zone 'America/New_York')::date t),
  -- Leads old enough to judge: added 30 to 120 days ago
  lead as (select l.*, channel = 'Real estate agents' as re from lead_list l, d where added_on >= d.t - 120),
  leadj as (
    select jsonb_build_object(
      'home_new30', count(*) filter (where not re and added_on >= d.t - 30),
      'home_open30', count(*) filter (where not re and added_on >= d.t - 30 and booked_on is null and sold_on is null),
      'home_n', count(*) filter (where not re and added_on <= d.t - 30),
      'home_none', count(*) filter (where not re and added_on <= d.t - 30 and booked_on is null and sold_on is null),
      'home_book_days', percentile_cont(.5) within group (order by booked_on - added_on) filter (where not re and added_on <= d.t - 30 and booked_on is not null),
      'home_repeat', count(*) filter (where channel in ('Referral', 'Existing customer') and added_on >= d.t - 90),
      're_new30', count(*) filter (where re and added_on >= d.t - 30)) j
    from lead, d),
  q as (
    select fr_customer_id cid, coalesce(sent_at, first_seen::date) as day from outside_proposals_history where fr_customer_id is not null
    union all
    select c.fr_customer_id, coalesce(p.sent_at, p.signed_at)::date from proposals p join customers c on c.id = p.customer_id
    where p.status in ('sent', 'viewed', 'signed') and c.fr_customer_id is not null),
  insp as (
    select i.*, (select min(q.day) from q where q.cid = i.customer_id and q.day between i.day - 1 and i.day + 60) qd
    from sales_inspections i, d where i.day between d.t - 120 and d.t),
  inspj as (
    select jsonb_build_object(
      'done90', count(*) filter (where day > d.t - 90),
      'n', count(*) filter (where day <= d.t - 30),
      'won', count(won_sub) filter (where day <= d.t - 30),
      'no_quote', count(*) filter (where day <= d.t - 30 and qd is null and won_sub is null),
      'win_days', percentile_cont(.5) within group (order by days_to_win) filter (where day <= d.t - 30 and won_sub is not null),
      'quote_days', percentile_cont(.5) within group (order by qd - day) filter (where day <= d.t - 30 and qd is not null)) j
    from insp, d),
  op as (
    select amount, sent_at from outside_proposals where status = 'sent'
    union all
    select total, sent_at::date from proposals where status in ('sent', 'viewed') and lost_at is null and voided_at is null),
  opj as (select jsonb_build_object('n', count(*), 'value', round(sum(amount)), 'over30', count(*) filter (where sent_at < d.t - 30)) j from op, d),
  toolj as (
    select jsonb_build_object('app', count(*) filter (where s = 'app'), 'arcsite', count(*) filter (where s = 'arcsite'), 'smarterlaunch', count(*) filter (where s = 'smarterlaunch')) j
    from (select source s, coalesce(sent_at, first_seen::date) as day from outside_proposals_history
          union all select 'app', coalesce(sent_at, signed_at)::date from proposals where status in ('sent', 'viewed', 'signed') and voided_at is null) x, d
    where day > d.t - 30),
  pipe as (
    select j.*, (j.service_type ~* '^TMR|- RE$') re, exists (
      select 1 from sched_appts a where a.customer_id = j.customer_id and a.status in (0, 1) and a.day >= j.sold_date
        and a.type_name !~* 'inspection|reservice|sit down') other_visit
    from job_pipeline j),
  pipej as (
    select jsonb_object_agg(k, j) j from (
      select case when re then 're' else 'home' end k, jsonb_build_object(
        'no_date', count(*) filter (where stage = 'unscheduled' and not other_visit),
        'no_date_value', round(coalesce(sum(value) filter (where stage = 'unscheduled' and not other_visit), 0)),
        'booked', count(*) filter (where stage in ('scheduled', 'in_progress')),
        'booked_value', round(coalesce(sum(value) filter (where stage in ('scheduled', 'in_progress')), 0)),
        'owe', count(*) filter (where stage = 'unpaid'),
        'owe_value', round(coalesce(sum(balance) filter (where stage = 'unpaid'), 0)),
        'owe14', count(*) filter (where stage = 'unpaid' and last_done < d.t - 14),
        'owe14_value', round(coalesce(sum(balance) filter (where stage = 'unpaid' and last_done < d.t - 14), 0)),
        'owe_days', percentile_cont(.5) within group (order by d.t - last_done) filter (where stage = 'unpaid')) j
      from pipe, d group by 1) x),
  donej as (
    select jsonb_object_agg(k, j) j from (
      select case when service_type = 'TMR Services' then 're' else 'home' end k, jsonb_build_object(
        'n', count(*),
        'days', percentile_cont(.5) within group (order by last_completed - date_added::date) filter (where last_completed is not null),
        'days90', percentile_cont(.9) within group (order by last_completed - date_added::date) filter (where last_completed is not null)) j
      from sales_subs, d where frequency = 0 and value > 0 and service_type in ('General Service- Crawl', 'General Service', 'General Service-Attic', 'TMR Services')
        and date_added >= d.t - 120 and date_added < d.t - 29 group by 1) x),
  wdi as (
    select distinct on (customer_id) customer_id, day from sales_appts, d
    where status = 1 and type_id in ('4','5','21','34','35','62','1496','1498','1499') and day between d.t - 120 and d.t - 30 order by customer_id, day),
  wdisold as (
    select w.*, s.so, s.value from wdi w left join lateral (
      select s.date_added::date so, s.value from sales_subs s where s.customer_id = w.customer_id and s.value > 0
        and s.service_type in ('TMR Services', 'Sentricon Monitoring - RE', 'General Service- Crawl', 'General Service')
        and s.date_added >= w.day - 2 and s.date_added < w.day + 91 and not (s.initial_status = 'Cancelled' and s.last_completed is null)
      order by s.date_added limit 1) s on true),
  wdij as (select jsonb_build_object('n', count(*), 'sold', count(so), 'sold_value', round(sum(value)), 'sold_days', percentile_cont(.5) within group (order by greatest(so - day, 0)) filter (where so is not null)) j from wdisold),
  ordj as (
    select jsonb_build_object('order_days', percentile_cont(.5) within group (order by x.day - x.a)) j from (
      select s.date_added::date a, min(ap.day) as day from sales_subs s join sales_appts ap on ap.customer_id = s.customer_id and ap.status = 1
        and ap.type_id in ('4','5','34','1496','1498','1499') and ap.day >= s.date_added::date, d
      where s.service_type ~ '^TMR' and s.service_type not in ('TMR Services', 'TMR Re-Inspection') and s.date_added between d.t - 120 and d.t - 30
      group by s.customer_id, 1) x),
  upj as (
    select jsonb_build_object(
      'home_visits', count(*) filter (where status = 0 and type_id in ('31', '75', '57')),
      're_visits', count(*) filter (where status = 0 and type_id in ('4','5','21','34','35','62','1496','1498','1499')),
      'electrician', count(*) filter (where status = 0 and type_name ~* 'electrician'),
      'callbacks_booked', count(*) filter (where status = 0 and type_name ~* '^reservice')) j
    from sched_appts, d where day >= d.t),
  reinj as (select jsonb_build_object('reinspect90', count(*)) j from sales_appts, d where type_id = '49' and status = 1 and day > d.t - 90),
  cbj as (select jsonb_build_object('callbacks30', count(*)) j from callback_list, d where day > d.t - 30),
  revj as (select jsonb_build_object('reviews30', count(*), 'stars', round(avg(stars), 1)) j from gbp_reviews, d where created_at > d.t - 30),
  matj as (select jsonb_build_object('material_logs', count(*)) j from crew_material_visits),
  propj as (select jsonb_build_object('re_proposals30', count(*)) j from wdi_fr_proposals, d where created > d.t - 30),
  ag as materialized (select customer_id, day, flag_id from wdi_agent_inspections_v2, d where status = 1 and type_id <> '49' and day between d.t - 455 and d.t),
  agj as (
    select jsonb_build_object('wdis90', count(*), 'tagged', count(flag_id), 'agents', count(distinct flag_id), 'from_repeat', count(*) filter (where flag_id is not null and rep), 'new_agents', count(distinct flag_id) filter (where not rep)) j
    from (select ag.*, exists (select 1 from ag p where p.flag_id = ag.flag_id and p.day < ag.day) rep from ag, d where ag.day > d.t - 90) x),
  sen as (
    select customer_id, min(date_added)::date a, bool_or(active) act from sales_subs
    where service_type = 'Sentricon Monitoring - RE' and last_completed is not null group by 1),
  senj as (
    select jsonb_build_object(
      'first_year', count(*) filter (where a > d.t - 365 and act),
      'ends90', count(*) filter (where a > d.t - 365 and a <= d.t - 275 and act),
      'past_n', count(*) filter (where a between d.t - 730 and d.t - 366),
      'past_paid', count(*) filter (where a between d.t - 730 and d.t - 366 and exists (select 1 from sales_subs s where s.customer_id = sen.customer_id and s.active and s.service_type = 'Sentricon Monitoring')),
      'past_free', count(*) filter (where a between d.t - 730 and d.t - 366 and act)) j
    from sen, d)
  select jsonb_build_object('as_of', now(), 'lead', leadj.j, 'insp', inspj.j, 'open', opj.j, 'tools', toolj.j, 'jobs', pipej.j, 'done', donej.j,
    'wdi', wdij.j || ordj.j || reinj.j || propj.j, 'next', upj.j, 'keep', cbj.j || revj.j || matj.j, 'agents', agj.j, 'sentricon', senj.j)
  from leadj, inspj, opj, toolj, pipej, donej, wdij, ordj, upj, reinj, cbj, revj, matj, propj, agj, senj;
$$;
revoke execute on function public.process_map_calc() from public, anon, authenticated;

create or replace function public.process_map_refresh() returns void language sql volatile security definer set search_path = public as $$
  insert into public.process_map_days (day, data, at)
  values ((now() at time zone 'America/New_York')::date, public.process_map_calc(), now())
  on conflict (day) do update set data = excluded.data, at = excluded.at;
$$;
revoke execute on function public.process_map_refresh() from public, anon, authenticated;

create or replace function public.process_map() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if coalesce(public.my_role() in ('admin', 'manager'), false) is not true then raise exception 'not allowed'; end if;
  return (select data from public.process_map_days order by day desc limit 1);
end $$;
revoke execute on function public.process_map() from public, anon;
grant execute on function public.process_map() to authenticated;

select public.process_map_refresh();
select cron.schedule('process-map-hourly', '53 11-23 * * *', 'select public.process_map_refresh()');
