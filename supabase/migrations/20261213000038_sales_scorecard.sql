-- Sales rep scorecard (Nathan 2026-12-13). READ-ONLY toward FieldRoutes: edge function sales-sync copies
-- sales appointments (Service Inspection 31, Foundation Inspection 75, Second Opinion 57, Proposal Sit Down 1481),
-- the subscriptions sold in the same window (soldBy = who sold it) and employee names. Never stores FR reply params.
insert into public.app_secrets(key, value) values ('sales_sync', encode(gen_random_bytes(24),'hex')) on conflict (key) do nothing;

create table if not exists public.sales_reps (employee_id text primary key, name text not null, team text not null default 'homeowner', active boolean not null default true, sort int not null default 100);
insert into public.sales_reps(employee_id, name, team, sort) values
 ('10382','Ricky Schmitt','homeowner',1),('10045','Tyler Jackson','homeowner',2),('10663','Jared Creech','homeowner',3),
 ('10691','Bishop Pearce','homeowner',4),('10046','Kyle Wagoner','foundation',5),
 ('10701','William Rodriguez','wdi',10),('10708','Cody Weagly','wdi',11),('10006','Chuck Roach','wdi',12)
on conflict (employee_id) do nothing;

create table if not exists public.fr_employees (employee_id text primary key, name text, active boolean, synced_at timestamptz default now());

create table if not exists public.sales_appts (appointment_id text primary key, day date not null, status int, customer_id text, route_id text,
  employee_id text, type_id text, subscription_id text, duration int, synced_at timestamptz default now());
create index if not exists sales_appts_emp_day on public.sales_appts(employee_id, day);
create index if not exists sales_appts_cust on public.sales_appts(customer_id);

create table if not exists public.sales_subs (subscription_id text primary key, customer_id text, sold_by text, sold_by2 text, service_id text, service_type text,
  frequency int, date_added timestamp, value numeric, initial_status text, active boolean, date_cancelled timestamp, last_completed date, synced_at timestamptz default now());
create index if not exists sales_subs_cust on public.sales_subs(customer_id);
create index if not exists sales_subs_sold on public.sales_subs(sold_by, date_added);

create table if not exists public.sales_log (id bigserial primary key, at timestamptz default now(), kind text, payload jsonb);

do $$ declare t text; begin
  foreach t in array array['sales_reps','fr_employees','sales_appts','sales_subs','sales_log'] loop
    execute format('alter table public.%I enable row level security', t);
  end loop; end $$;
create policy sales_reps_read on public.sales_reps for select using (public.my_role() in ('admin','manager'));
create policy sales_reps_admin on public.sales_reps for all using (public.my_role() = 'admin') with check (public.my_role() = 'admin');
create policy fr_employees_read on public.fr_employees for select using (public.my_role() in ('admin','manager'));
create policy sales_appts_read on public.sales_appts for select using (public.my_role() in ('admin','manager'));
create policy sales_subs_read on public.sales_subs for select using (public.my_role() in ('admin','manager'));

-- One row per inspection visit a rep ran (completed 31/75/57; a repeat visit to the same customer within 90 days counts once).
-- won = that customer signed anything with a value (any seller) from 7 days before to 90 days after the visit.
create or replace view public.sales_inspections with (security_invoker = true) as
with v as (
  select a.*, lag(a.day) over (partition by a.employee_id, a.customer_id order by a.day) as prev_day
  from public.sales_appts a where a.status = 1 and a.type_id in ('31','75','57'))
select v.appointment_id, v.day, v.employee_id, v.customer_id, v.type_id, w.subscription_id as won_sub, w.date_added::date as won_on, w.value as won_value,
  case when w.subscription_id is null then null else greatest(0, w.date_added::date - v.day) end as days_to_win
from v
left join lateral (select s.* from public.sales_subs s where s.customer_id = v.customer_id and coalesce(s.value,0) > 0
   and s.date_added >= v.day - 7 and s.date_added < v.day + 91 order by s.date_added limit 1) w on true
where v.prev_day is null or v.day - v.prev_day > 90;

-- Monthly rollup per rep. Sold $ = subscriptions where FieldRoutes soldBy = rep (contract value, by date added).
create or replace view public.sales_rep_month with (security_invoker = true) as
with months as (
  select employee_id, date_trunc('month', day)::date m from public.sales_appts
  union select sold_by, date_trunc('month', date_added)::date from public.sales_subs where sold_by is not null),
insp as (select employee_id, date_trunc('month', day)::date m, count(*) n, count(won_sub) won, sum(won_value) won_value,
           percentile_cont(0.5) within group (order by days_to_win) filter (where won_sub is not null) med_days,
           count(*) filter (where type_id = '75') foundation
         from public.sales_inspections group by 1,2),
sit as (select employee_id, date_trunc('month', day)::date m, count(*) n from public.sales_appts where status = 1 and type_id = '1481' group by 1,2),
sold as (select sold_by employee_id, date_trunc('month', date_added)::date m, count(*) n, sum(value) v,
           count(*) filter (where initial_status = 'Cancelled' or (not active and last_completed is null and date_cancelled is not null)) cxl,
           sum(value) filter (where initial_status = 'Cancelled' or (not active and last_completed is null and date_cancelled is not null)) cxl_v
         from public.sales_subs where coalesce(value,0) > 0 group by 1,2),
upcoming as (select employee_id, count(*) n from public.sales_appts where status = 0 and day >= current_date group by 1)
select r.employee_id, r.name, r.team, r.sort, mo.m as month,
  coalesce(i.n,0) as inspections, coalesce(i.foundation,0) as foundation_inspections, coalesce(st.n,0) as sit_downs,
  coalesce(i.won,0) as inspections_won, coalesce(i.won_value,0) as inspections_won_value, i.med_days as median_days_to_win,
  coalesce(so.n,0) as sold_count, coalesce(so.v,0) as sold_value, coalesce(so.cxl,0) as cancelled_count, coalesce(so.cxl_v,0) as cancelled_value,
  coalesce(u.n,0) as upcoming_appts
from public.sales_reps r
join months mo on mo.employee_id = r.employee_id
left join insp i on i.employee_id = r.employee_id and i.m = mo.m
left join sit st on st.employee_id = r.employee_id and st.m = mo.m
left join sold so on so.employee_id = r.employee_id and so.m = mo.m
left join upcoming u on u.employee_id = r.employee_id
where r.active;

-- Drill-down list for one rep: what they sold, newest first.
create or replace view public.sales_rep_sold with (security_invoker = true) as
select s.subscription_id, s.sold_by employee_id, s.date_added::date sold_on, s.service_type, s.value, s.initial_status, s.last_completed,
  c.name customer_name, c.city, s.customer_id, s.frequency
from public.sales_subs s left join public.sched_customers c on c.customer_id = s.customer_id
where coalesce(s.value,0) > 0;

create or replace function public.sales_call(body jsonb) returns bigint language sql security definer set search_path=public as $$
  select net.http_post(url := 'https://twfqqacjsthstlywiice.supabase.co/functions/v1/sales-sync', body := body,
    headers := jsonb_build_object('Content-Type','application/json','x-sync-key',(select value from public.app_secrets where key='sales_sync')),
    timeout_milliseconds := 150000) $$;
-- Nightly: re-read the last 45 days (late-entered sales, completions, cancellations).
create or replace function public.sales_sync_nightly() returns bigint language sql security definer set search_path=public as $$
  select public.sales_call(jsonb_build_object('mode','range','from',((now() at time zone 'America/New_York')::date - 45)::text,'to',((now() at time zone 'America/New_York')::date + 21)::text)) $$;
revoke execute on function public.sales_call(jsonb), public.sales_sync_nightly() from public, anon, authenticated;
select cron.schedule('sales-nightly', '10 10 * * *', $$select public.sales_sync_nightly()$$);

-- Inspections with the customer's name, for the rep drill-down.
create or replace view public.sales_inspection_list with (security_invoker = true) as
select i.*, c.name as customer_name, c.city from public.sales_inspections i left join public.sched_customers c on c.customer_id = i.customer_id;

-- Dec 14 2026 (Nathan): the office role (Lindsey) sees the Sales tab too. Applied live as migration sales_scorecard_office_read.
alter policy sales_reps_read on public.sales_reps using (public.my_role() in ('admin','manager','office'));
alter policy fr_employees_read on public.fr_employees using (public.my_role() in ('admin','manager','office'));
alter policy sales_appts_read on public.sales_appts using (public.my_role() in ('admin','manager','office'));
alter policy sales_subs_read on public.sales_subs using (public.my_role() in ('admin','manager','office'));
