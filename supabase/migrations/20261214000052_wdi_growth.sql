-- Real estate growth on the WDIs tab (Nathan 2026-12-14: "pull in statistics on how our real estate is growing into the WDI section").
-- Read-only copy of FieldRoutes, filled by the sales-sync edge function:
--   sales_appts           completed WDI (TMR) inspections (already synced for the sales scorecard; backfilled from Jan 2024)
--   fr_customer_flags     which FieldRoutes customer flags (agent tags) each WDI customer carries
--   fr_flags              flag code (agent name) and description (brokerage)
-- An agent = a customer flag that is not one of the office's non-agent tags (Client: Buyer, Condo, VIP, price increases...).
-- "New agent" matches the Monday new-agents email: the agent's first WDI with us in the last 12 months (new or lapsed 12+ months).

create table if not exists public.fr_flags (flag_id text primary key, code text, description text, synced_at timestamptz default now());
create table if not exists public.fr_customer_flags (customer_id text not null, flag_id text not null, primary key (customer_id, flag_id));
create index if not exists fr_customer_flags_flag on public.fr_customer_flags(flag_id);
-- When each customer's flags were last read (agent tags are often added 1-3 days after the inspection, so recent ones are re-read).
create table if not exists public.fr_customer_flags_checked (customer_id text primary key, checked_at timestamptz not null default now());

alter table public.fr_flags enable row level security;
alter table public.fr_customer_flags enable row level security;
alter table public.fr_customer_flags_checked enable row level security;
-- No direct reads: the app goes through wdi_growth() below.

-- Office tags that are not real estate agents (buyer/seller markers, eligibility, price increases, lead sources, other pest companies...).
-- re_agent_candidates.is_agent is not used: it also marks real agents such as "Janis & Claire" or "Lisa Sellers" as non-agents.
create or replace function public.fr_flag_is_agent(code text) returns boolean language sql immutable as $$
  select coalesce(code, '') <> ''
    and code !~* '^\s*(client|buyer|seller|first time|1st time|mortgage|condo|not eligible|vip|price increase|pestpac|preferred|website|bad debt|tpc |tfs |bni|weston|ewell|fsbo|aref|lender|loan|refinance|referral|do not|no agent|no sale|no charge|homeowner|investor|warranty|builder|commercial|military|senior|discount|google|facebook|yelp|angi|nextdoor|thumbtack|repeat|termite|dehumidifier)'
    and code !~* '(quote|treatment|price increase|pest control|import)'
$$;

-- Every completed WDI with its agent (newest agent tag on the customer if it has several, e.g. a house sold twice; null = untagged).
create or replace view public.wdi_agent_inspections with (security_invoker = true) as
  select a.appointment_id, a.day, a.customer_id, a.type_id,
         (select f.flag_id from public.fr_customer_flags cf join public.fr_flags f on f.flag_id = cf.flag_id
           where cf.customer_id = a.customer_id and public.fr_flag_is_agent(f.code) order by f.flag_id::bigint desc limit 1) as flag_id
  from public.sales_appts a
  where a.status = 1 and a.type_id in ('4','5','21','34','35','49','62','1496','1498');

-- One JSON payload for the WDIs tab: monthly counts (this year vs last year), agent counts, and the top agents.
create or replace function public.wdi_growth(p_today date default ((now() at time zone 'America/New_York')::date))
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  y int := extract(year from p_today);
  res jsonb;
begin
  if public.my_role() not in ('admin', 'manager', 'office') then raise exception 'not allowed'; end if;
  with w as (select * from public.wdi_agent_inspections),
  -- an agent's WDI is "new" when they had no WDI with us in the 365 days before it
  firsts as (
    select w.flag_id, w.day, w.customer_id,
           not exists (select 1 from w w2 where w2.flag_id = w.flag_id and w2.day < w.day and w2.day >= w.day - 365) as is_new,
           row_number() over (partition by w.flag_id, w.day order by w.appointment_id) as rn
    from w where w.flag_id is not null),
  months as (select generate_series(make_date(y - 1, 1, 1), make_date(y, 12, 1), '1 month')::date as m),
  monthly as (
    select to_char(m.m, 'YYYY-MM') as month,
      (select count(*) from w where date_trunc('month', w.day) = m.m) as wdis,
      (select count(*) from w where date_trunc('month', w.day) = m.m and w.type_id in ('1496','1498')) as specials,
      (select count(*) from w where date_trunc('month', w.day) = m.m and w.flag_id is null) as untagged,
      (select count(distinct flag_id) from w where date_trunc('month', w.day) = m.m and w.flag_id is not null) as agents,
      (select count(*) from firsts f where date_trunc('month', f.day) = m.m and f.is_new and f.rn = 1) as new_agents
    from months m where m.m <= p_today),
  top as (
    select f.flag_id, f.code as agent, f.description as brokerage,
      count(*) filter (where w.day >= p_today - 364) as last_12,
      count(*) filter (where w.day between p_today - 729 and p_today - 365) as prior_12,
      count(*) filter (where w.day >= make_date(y, 1, 1)) as ytd,
      count(*) filter (where w.day between make_date(y - 1, 1, 1) and (p_today - interval '1 year')::date) as ly_ytd,
      min(w.day) filter (where w.day >= p_today - 364) as first_12, max(w.day) as last_wdi
    from w join public.fr_flags f on f.flag_id = w.flag_id
    group by f.flag_id, f.code, f.description)
  select jsonb_build_object(
    'today', p_today,
    'data_from', (select min(day) from w),
    'months', (select coalesce(jsonb_agg(to_jsonb(monthly) order by month), '[]') from monthly),
    'agents_12', (select count(*) from top where last_12 > 0),
    'agents_prior_12', (select count(*) from top where prior_12 > 0),
    'repeat_12', (select count(*) from top where last_12 >= 2),
    'repeat_prior_12', (select count(*) from top where prior_12 >= 2),
    'top', (select coalesce(jsonb_agg(to_jsonb(t) order by t.last_12 desc, t.agent), '[]') from (select * from top where last_12 > 0 order by last_12 desc, agent limit 25) t),
    'lost', (select coalesce(jsonb_agg(to_jsonb(t) order by t.prior_12 desc, t.agent), '[]') from (select * from top where last_12 = 0 and prior_12 >= 2 order by prior_12 desc, agent limit 15) t),
    'flags_checked_through', (select max(checked_at) from public.fr_customer_flags_checked)
  ) into res;
  return res;
end $$;
revoke all on function public.wdi_growth(date) from public, anon;
grant execute on function public.wdi_growth(date) to authenticated;

-- Customers whose flags sales-sync (mode 'flags') should read next: never read, or a WDI in the last 21 days and not read today.
create or replace function public.wdi_flag_todo(p_limit int default 1500)
returns table (customer_id text) language sql stable security definer set search_path = public as $$
  select a.customer_id from public.sales_appts a
  left join public.fr_customer_flags_checked c on c.customer_id = a.customer_id
  where a.status = 1 and a.type_id in ('4','5','21','34','35','49','62','1496','1498') and a.customer_id <> ''
  group by a.customer_id, c.checked_at
  having c.checked_at is null or (max(a.day) >= current_date - 21 and c.checked_at < now() - interval '20 hours')
  order by c.checked_at nulls first, max(a.day) desc
  limit p_limit
$$;
revoke all on function public.wdi_flag_todo(int) from public, anon, authenticated;

grant execute on function public.wdi_flag_todo(int) to service_role;

-- Nightly: the existing 10:10 UTC sales sync also reads agent tags for new and recent WDI customers
-- (runs alongside the range sync; anything it misses is picked up the next night because recent WDIs are re-read for 21 days).
create or replace function public.sales_sync_nightly() returns bigint language sql security definer set search_path = public as $$
  select public.sales_call(jsonb_build_object('mode','range','from',((now() at time zone 'America/New_York')::date - 45)::text,'to',((now() at time zone 'America/New_York')::date + 21)::text));
  select public.sales_call(jsonb_build_object('mode','flags','limit',1500));
$$;
