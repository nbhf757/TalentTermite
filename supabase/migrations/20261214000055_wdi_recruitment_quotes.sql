-- Recruitment lists: quoted $ and conversion % (Nathan 2026-12-14: "show quoted revenue on the WDIs brought in by Corry and Jared?
-- Can we also show conversion percentages?").
-- Quotes come from the app's own proposals and from SmarterLaunch/ArcSite proposals copied in by the PC1005 open-proposals sync.
-- That sync replaces its rows each run (won/lost ones drop off), so every row it ever wrote is kept here too.
create table if not exists public.outside_proposals_history (
  source text not null, external_id text not null,
  customer text, address text, rep text, amount numeric(12,2), sent_at date, status text, url text, fr_customer_id text,
  first_seen timestamptz not null default now(), last_seen timestamptz not null default now(),
  primary key (source, external_id));
alter table public.outside_proposals_history enable row level security;
-- No policies: read only through security-definer functions.

create or replace function public.outside_proposals_keep() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.outside_proposals_history (source, external_id, customer, address, rep, amount, sent_at, status, url, fr_customer_id)
  values (new.source, new.external_id, new.customer, new.address, new.rep, new.amount, new.sent_at, new.status, new.url, new.fr_customer_id)
  on conflict (source, external_id) do update set customer = excluded.customer, address = excluded.address, rep = excluded.rep,
    amount = excluded.amount, sent_at = excluded.sent_at, status = excluded.status, url = excluded.url,
    fr_customer_id = coalesce(excluded.fr_customer_id, outside_proposals_history.fr_customer_id), last_seen = now();
  return new;
end $$;
create or replace trigger outside_proposals_keep after insert or update on public.outside_proposals for each row execute function public.outside_proposals_keep();
insert into public.outside_proposals_history (source, external_id, customer, address, rep, amount, sent_at, status, url, fr_customer_id)
  select source, external_id, customer, address, rep, amount, sent_at, status, url, fr_customer_id from public.outside_proposals
  on conflict do nothing;

-- (Replaces wdi_recruit_revenue from 054, which is no longer used.)
-- Per agent since their first special: WDIs, WDIs that led to a sale, sold $ (inspection fee and cancelled-before-work left out),
-- WDIs that got a quote, and quoted $. A sale or quote counts from 7 days before to 120 days after a WDI on that customer.
create or replace function public.wdi_recruit_money(p_flag_id text, p_from date)
returns table (revenue numeric, jobs bigint, wdis bigint, sold_wdis bigint, quoted numeric, quotes bigint, quoted_wdis bigint)
language sql stable security definer set search_path = public as $$
  with w as (select appointment_id, customer_id, day from public.wdi_agent_inspections where flag_id = p_flag_id and day >= p_from),
  s as (
    select w.appointment_id, s.subscription_id, s.value from public.sales_subs s join w on w.customer_id = s.customer_id
    where s.date_added::date between w.day - 7 and w.day + 120
      and s.service_id not in ('4','5','21','34','35','49','62','1496','1498','1012','1497')
      and coalesce(s.value, 0) > 0
      and not (s.initial_status = 'Cancelled' and s.last_completed is null)),
  q as (
    select w.appointment_id, 'app:' || p.id::text as qid, p.total as amount
      from w join public.customers c on c.fr_customer_id = w.customer_id join public.proposals p on p.customer_id = c.id
      where coalesce(p.sent_at, p.created_at)::date between w.day - 7 and w.day + 120 and coalesce(p.total, 0) > 0
    union all
    select w.appointment_id, h.source || ':' || h.external_id, h.amount
      from w join public.outside_proposals_history h on h.fr_customer_id = w.customer_id
      where coalesce(h.sent_at, h.first_seen::date) between w.day - 7 and w.day + 120 and coalesce(h.amount, 0) > 0)
  select
    (select coalesce(sum(value), 0) from (select distinct subscription_id, value from s) x),
    (select count(distinct subscription_id) from s),
    (select count(*) from w),
    (select count(distinct appointment_id) from s),
    (select coalesce(sum(amount), 0) from (select distinct qid, amount from q) x),
    (select count(distinct qid) from q),
    (select count(distinct appointment_id) from q)
$$;
revoke all on function public.wdi_recruit_money(text, date) from public, anon, authenticated;

create or replace function public.wdi_recruitment()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare res jsonb;
begin
  if public.my_role() not in ('admin', 'manager', 'office') then raise exception 'not allowed'; end if;
  with w as (select * from public.wdi_agent_inspections),
  sp as (select w.*, r.recruiter from w join public.wdi_recruiters r on r.type_id = w.type_id),
  agents0 as (
    select sp.recruiter, sp.flag_id, f.code as agent, f.description as brokerage,
      min(sp.day) as first_special, count(*) as specials,
      (select count(*) from w w2 where w2.flag_id = sp.flag_id and w2.day >= min(sp.day)) as wdis_since,
      (select count(*) from w w2 where w2.flag_id = sp.flag_id and w2.day >= min(sp.day) and w2.type_id not in (select type_id from public.wdi_recruiters)) as regular_since,
      (select count(*) from w w2 where w2.flag_id = sp.flag_id and w2.day < min(sp.day) and w2.day >= min(sp.day) - 365) as before_12,
      (select max(day) from w w2 where w2.flag_id = sp.flag_id) as last_wdi
    from sp join public.fr_flags f on f.flag_id = sp.flag_id
    group by sp.recruiter, sp.flag_id, f.code, f.description),
  agents as (select a.*, rv.revenue, rv.jobs, rv.sold_wdis, rv.quoted, rv.quotes, rv.quoted_wdis
             from agents0 a cross join lateral public.wdi_recruit_money(a.flag_id, a.first_special) rv),
  untagged as (
    select sp.recruiter, sp.day, sp.customer_id, c.name, c.address, c.city
    from sp left join public.sched_customers c on c.customer_id = sp.customer_id where sp.flag_id is null)
  select jsonb_build_object(
    'recruiters', (select coalesce(jsonb_agg(jsonb_build_object(
        'recruiter', r.recruiter, 'type_id', r.type_id,
        'specials', (select count(*) from sp where sp.type_id = r.type_id),
        'revenue', (select coalesce(sum(a.revenue), 0) from agents a where a.recruiter = r.recruiter),
        'jobs', (select coalesce(sum(a.jobs), 0) from agents a where a.recruiter = r.recruiter),
        'wdis', (select coalesce(sum(a.wdis_since), 0) from agents a where a.recruiter = r.recruiter),
        'sold_wdis', (select coalesce(sum(a.sold_wdis), 0) from agents a where a.recruiter = r.recruiter),
        'quoted', (select coalesce(sum(a.quoted), 0) from agents a where a.recruiter = r.recruiter),
        'quotes', (select coalesce(sum(a.quotes), 0) from agents a where a.recruiter = r.recruiter),
        'quoted_wdis', (select coalesce(sum(a.quoted_wdis), 0) from agents a where a.recruiter = r.recruiter),
        'returned', (select count(*) from agents a where a.recruiter = r.recruiter and a.regular_since > 0),
        'agents', (select coalesce(jsonb_agg(to_jsonb(a) - 'recruiter' order by a.first_special desc, a.agent), '[]') from agents a where a.recruiter = r.recruiter),
        'untagged', (select coalesce(jsonb_agg(to_jsonb(u) - 'recruiter' order by u.day desc), '[]') from untagged u where u.recruiter = r.recruiter)
      ) order by r.sort, r.recruiter), '[]') from public.wdi_recruiters r),
    'quotes_synced_through', (select max(last_seen) from public.outside_proposals_history),
    'flags_checked_through', (select max(checked_at) from public.fr_customer_flags_checked)
  ) into res;
  return res;
end $$;
