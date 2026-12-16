-- Leads by source (Nathan 2026-12-15): FR customers by date added + their customer source, monthly spend per channel,
-- and a source -> channel map. Filled by sales-sync {mode:'leads'}; read by the Sales > Leads screen (admin + manager).
create table if not exists public.lead_customers (
  customer_id text primary key,
  date_added timestamp,
  source_id text,
  source text,
  added_by text,
  status text,
  commercial boolean,
  zip text,
  synced_at timestamptz default now()
);
create index if not exists lead_customers_date_idx on public.lead_customers (date_added);

create table if not exists public.lead_subs (
  subscription_id text primary key,
  customer_id text not null,
  sold_by text,
  service_type text,
  frequency integer,
  date_added timestamp,
  value numeric,
  initial_status text,
  active boolean,
  synced_at timestamptz default now()
);
create index if not exists lead_subs_customer_idx on public.lead_subs (customer_id);

create table if not exists public.lead_spend (
  month date not null,
  channel text not null,
  amount numeric not null default 0,
  how text not null default 'manual', -- manual | qbo | windsor | per_lead (amount = price per lead)
  note text,
  updated_by text,
  updated_at timestamptz default now(),
  primary key (month, channel)
);

create table if not exists public.lead_channel_map (
  source text primary key,
  channel text not null
);

alter table public.lead_customers enable row level security;
alter table public.lead_subs enable row level security;
alter table public.lead_spend enable row level security;
alter table public.lead_channel_map enable row level security;

drop policy if exists lead_customers_read on public.lead_customers;
create policy lead_customers_read on public.lead_customers for select using (public.my_role() in ('admin','manager'));
drop policy if exists lead_subs_read on public.lead_subs;
create policy lead_subs_read on public.lead_subs for select using (public.my_role() in ('admin','manager'));
drop policy if exists lead_spend_read on public.lead_spend;
create policy lead_spend_read on public.lead_spend for select using (public.my_role() in ('admin','manager'));
drop policy if exists lead_spend_write on public.lead_spend;
create policy lead_spend_write on public.lead_spend for insert with check (public.my_role() = 'admin');
drop policy if exists lead_spend_update on public.lead_spend;
create policy lead_spend_update on public.lead_spend for update using (public.my_role() = 'admin') with check (public.my_role() = 'admin');
drop policy if exists lead_channel_map_read on public.lead_channel_map;
create policy lead_channel_map_read on public.lead_channel_map for select using (public.my_role() in ('admin','manager'));
drop policy if exists lead_channel_map_admin on public.lead_channel_map;
create policy lead_channel_map_admin on public.lead_channel_map for all using (public.my_role() = 'admin') with check (public.my_role() = 'admin');

-- lead_subs also keeps whether the job was ever done, so a sale cancelled before any work doesn't count as sold.
alter table public.lead_subs add column if not exists last_completed date;

-- Which marketing channel a FieldRoutes customer source belongs to. lead_channel_map wins (admin can re-map a source);
-- otherwise a name rule. Real estate brokerages are hundreds of sources, so they are matched by name.
create or replace function public.lead_channel(src text) returns text
language sql stable set search_path = public as $$
  select coalesce(
    (select m.channel from lead_channel_map m where m.source = src),
    case
      when src is null or btrim(src) = '' then 'Not recorded'
      when src ~* '^purchased lead.*encap' then 'LeadLaunch – Encap'
      when src ~* '^purchased lead|leadlaunch' then 'LeadLaunch – Foundation'
      when src ~* '^facebook$' then 'Facebook ads (SLM)'
      when src ~* '^google$|^lsa' then 'Google (Ads, LSA)'
      when src ~* '^website$|form fill|e-commerce|buy services online' then 'Website (Endurance)'
      when src ~* 'barnett' then 'Talent AI (Barnett)'
      when src ~* 'yelp' then 'Yelp'
      when src ~* '^current/past customer$|^previous customer$' then 'Existing customer'
      when src ~* 'referral|^bni$' then 'Referral'
      when src ~* 'property management|^pmi |renters warehouse|^rpm |^investor$|legacy investments' then 'Property managers & investors'
      when src ~* 'realt|real estate|^kw |keller|bhhs|re/max|century 21|sotheby|long & foster|howard hanna|redfin|^exp |^lpt|broker|^rw towne|coldwell|better homes|homes$|group$|^own |swell|1st class|^the agency|^bpre$|\mre\M|& associates$' then 'Real estate agents'
      when exists (select 1 from fr_employees e where lower(e.name) = lower(btrim(src))) then 'Staff'
      else 'Other'
    end)
$$;

-- One row per lead (FieldRoutes customer added), with what happened next:
--  booked = first sales or WDI appointment from the day before it was added to 90 days after;
--  quoted = first proposal sent (app, or SmarterLaunch/ArcSite copied from the office PC);
--  sold   = subscriptions with a value added from the day before to 180 days after, not cancelled before any work.
create or replace view public.lead_list with (security_invoker = true) as
select l.customer_id, l.date_added::date as added_on, l.source, public.lead_channel(l.source) as channel,
  sc.name, sc.city, l.zip, l.commercial, l.status,
  b.booked_on, b.booked_type,
  q.quoted_on, q.quoted_amount,
  s.sold_on, coalesce(s.sold_value, 0) as sold_value, coalesce(s.sold_count, 0) as sold_count
from lead_customers l
left join sched_customers sc on sc.customer_id = l.customer_id
left join lateral (
  select a.day as booked_on, a.type_id as booked_type from sales_appts a
  where a.customer_id = l.customer_id and a.day between l.date_added::date - 1 and l.date_added::date + 90
  order by a.day limit 1) b on true
left join lateral (
  select min(x.day) as quoted_on, max(x.amount) as quoted_amount from (
    select coalesce(p.sent_at, p.signed_at)::date as day, p.total as amount
      from proposals p join customers c on c.id = p.customer_id
      where c.fr_customer_id = l.customer_id and p.status in ('sent', 'signed')
    union all
    select coalesce(h.sent_at, h.first_seen::date), h.amount from outside_proposals_history h where h.fr_customer_id = l.customer_id
  ) x where x.day >= l.date_added::date - 1) q on true
left join lateral (
  select min(x.date_added)::date as sold_on, sum(x.value) as sold_value, count(*) as sold_count from lead_subs x
  where x.customer_id = l.customer_id and x.value > 0
    and x.date_added::date between l.date_added::date - 1 and l.date_added::date + 180
    and not (x.initial_status = 'Cancelled' and x.last_completed is null)) s on true;

grant select on public.lead_list to authenticated;

-- Nightly: re-read customers added in the last 10 days (sources get fixed a day or two late) along with the scorecard sync.
create or replace function public.sales_sync_nightly() returns bigint language sql security definer set search_path = public as $$
  select public.sales_call(jsonb_build_object('mode','range','from',((now() at time zone 'America/New_York')::date - 45)::text,'to',((now() at time zone 'America/New_York')::date + 21)::text));
  select public.sales_call(jsonb_build_object('mode','flags','limit',1500));
  select public.sales_call(jsonb_build_object('mode','leads','from',((now() at time zone 'America/New_York')::date - 10)::text,'to',((now() at time zone 'America/New_York')::date)::text));
$$;

-- Sources the name rule would put in the wrong channel.
insert into public.lead_channel_map (source, channel) values
  ('Baton', 'Baton'),
  ('Cohesive AI', 'Cohesive AI'),
  ('YouTube', 'YouTube (Digital Catalyst)'),
  ('ProCraft', 'Lead sites (ProCraft, HomeHeroPro)'),
  ('HomeHeroPro', 'Lead sites (ProCraft, HomeHeroPro)'),
  ('Bishard Homes', 'Builders'),
  ('Signature Homes', 'Builders'),
  ('BLDR Group', 'Builders'),
  ('CoVA Home Inspections', 'Home inspectors'),
  ('Premier Home Inspection', 'Home inspectors'),
  ('Agent Referral', 'Real estate agents'),
  ('Real Estate Agent-WDI ordered', 'Real estate agents'),
  ('Form Fill - Real Estate', 'Real estate agents'),
  ('Mike Johnson', 'Staff'),
  ('Will Silva', 'Staff'),
  ('Jenna Hodge', 'Staff')
on conflict (source) do update set channel = excluded.channel;
