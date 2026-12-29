-- New Leads list (Nathan 2026-12-26): homeowner leads with no visit booked, longest wait first, and proof of follow-up read from
-- Podium (calls, texts), the office@ mailbox and FieldRoutes notes by the new-leads-sync edge function.
-- Additive only: nothing existing changes. The 10-minute cron is in the next migration, applied at go-live.

-- One row per contact with a lead. Only calls/texts/emails with a lead are kept, and never what was said.
create table if not exists public.lead_touches (
  id text not null,
  customer_id text not null,
  at timestamptz not null,
  kind text not null check (kind in ('call','text','email','note')),
  direction text not null check (direction in ('out','in')),
  who text,
  auto boolean not null default false,
  seconds integer,
  flag text check (flag in ('missed','voicemail','stop','bad','talked','no_answer')),
  detail text,
  source text not null check (source in ('podium','office_email','fieldroutes','app')),
  primary key (id, customer_id)
);
create index if not exists lead_touches_customer on public.lead_touches (customer_id, at);
-- When each source was last read, so the list can say when it is behind.
create table if not exists public.lead_touch_sync (source text primary key, tried_at timestamptz, ok_at timestamptz, error text);
-- What a person decided on a lead.
create table if not exists public.lead_followups (
  customer_id text primary key,
  state text not null default 'open' check (state in ('open','booked','not_fit')),
  owner text, next_at timestamptz, note text, updated_by uuid, updated_at timestamptz not null default now(), state_at timestamptz
);
alter table public.lead_touches enable row level security;
alter table public.lead_touch_sync enable row level security;
alter table public.lead_followups enable row level security;
-- No policies: reads and writes go through the functions below.

-- Homeowner leads of the last 45 days. Agents, property managers, home inspectors, staff, commercial and test records are left out,
-- and so is a record with no phone and no email. One person entered twice (same phone or email) shares a person_key.
create or replace view public.new_lead_base with (security_invoker = true) as
  select l.customer_id, l.date_added at time zone 'America/Los_Angeles' as added_at, l.source, public.lead_channel(l.source) as channel,
         l.added_by, sc.name, sc.city, sc.address, l.zip, nullif(sc.phone,'') as phone, nullif(sc.email,'') as email,
         coalesce(nullif(right(regexp_replace(coalesce(sc.phone,''),'\D','','g'),10),''), lower(sc.email)) as person_key
    from public.lead_customers l join public.sched_customers sc using (customer_id)
   where l.date_added > (now() at time zone 'America/Los_Angeles') - interval '45 days'
     and l.commercial is not true
     and public.lead_channel(l.source) not in ('Real estate agents','Property managers & investors','Home inspectors','Staff')
     and (coalesce(sc.phone,'') <> '' or coalesce(sc.email,'') <> '')
     and coalesce(sc.name,'') !~* '\mtest\M';
revoke all on public.new_lead_base from anon, authenticated;

create or replace function public.new_lead_contacts() returns table (customer_id text, phone text, email text)
language sql stable security definer set search_path = public as $$ select customer_id, phone, email from new_lead_base $$;
revoke all on function public.new_lead_contacts() from public, anon, authenticated;
grant execute on function public.new_lead_contacts() to service_role;

-- The list. Office sees leads that still need someone; admins and managers also get the finished ones, for the speed and booking numbers.
-- Booked = any FieldRoutes visit or service (Annual Inspection included, which lead_list misses) on any record with the same phone or
-- email, added since the lead came in.
create or replace function public.new_leads() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r text := my_role();
begin
  if r is null or r not in ('admin','manager','office') then raise exception 'Only the office, managers and admins can see new leads.'; end if;
  return (
    with b as (select * from new_lead_base),
    one as (select distinct on (person_key) * from b order by person_key, added_at),
    ids as (select o.customer_id lead_id, sc.customer_id, o.added_at from one o join sched_customers sc
              on right(regexp_replace(coalesce(sc.phone,''),'\D','','g'),10) = o.person_key or lower(sc.email) = lower(o.email) or sc.customer_id = o.customer_id),
    bk as (select lead_id, min(x.at) as at, min(x.day) as day from (
        select i.lead_id, a.date_added at time zone 'America/Los_Angeles' as at, a.day from ids i join sched_appts a using (customer_id)
          where a.status >= 0 and a.date_added at time zone 'America/Los_Angeles' >= i.added_at - interval '1 day'
        union all select i.lead_id, null, a.day from ids i join sales_appts a using (customer_id) where a.status >= 0 and a.day >= (i.added_at - interval '1 day')::date
        union all select i.lead_id, s.date_added at time zone 'America/Los_Angeles', null from ids i join lead_subs s using (customer_id)
          where s.date_added at time zone 'America/Los_Angeles' >= i.added_at - interval '1 day' and s.initial_status is distinct from 'Cancelled') x group by 1),
    t as (select lead_id, jsonb_agg(jsonb_build_object('id',id,'at',at,'kind',kind,'direction',direction,'who',who,'auto',auto,'seconds',seconds,'flag',flag,'detail',detail,'source',source) order by at) touches
            from (select distinct on (i.lead_id, lt.id) i.lead_id, lt.* from ids i join lead_touches lt using (customer_id) where lt.at >= i.added_at - interval '1 hour') z group by 1)
    select jsonb_build_object(
      'sync', (select coalesce(jsonb_object_agg(source, jsonb_build_object('ok_at',ok_at,'error',error)),'{}') from lead_touch_sync),
      'owners', coalesce((select value->'owners' from sched_settings where key = 'new_leads'), '[]'),
      'leads', coalesce((select jsonb_agg(jsonb_build_object('customer_id',o.customer_id,'added_at',o.added_at,'channel',o.channel,'name',o.name,'city',o.city,
          'address',o.address,'phone',o.phone,'email',o.email,'added_by',case when o.added_by in ('10646','10707') then null else e.name end,
          'booked',bk.lead_id is not null,'booked_at',bk.at,'visit_day',bk.day,'touches',coalesce(t.touches,'[]'),
          'state',coalesce(f.state,'open'),'state_at',f.state_at,'owner',f.owner,'next_at',f.next_at,'note',f.note) order by o.added_at)
        from one o left join bk on bk.lead_id = o.customer_id left join t on t.lead_id = o.customer_id
          left join lead_followups f on f.customer_id = o.customer_id left join fr_employees e on e.employee_id = o.added_by
        where r in ('admin','manager') or bk.lead_id is null),'[]')));
end $$;
revoke all on function public.new_leads() from public, anon;
grant execute on function public.new_leads() to authenticated;

-- One tap on a lead. p_action: talked, no_answer, texted (logged as a contact by this person), booked, not_fit, open, owner, note, next.
create or replace function public.new_lead_act(p_customer text, p_action text, p_value text default null) returns void
language plpgsql security definer set search_path = public as $$
declare r text := my_role(); me text; nx timestamptz;
begin
  if r is null or r not in ('admin','manager','office') then raise exception 'Only the office, managers and admins can update new leads.'; end if;
  if not exists (select 1 from new_lead_base where customer_id = p_customer) then raise exception 'That lead is not on the list anymore. Refresh.'; end if;
  select full_name into me from profiles where id = auth.uid();
  insert into lead_followups (customer_id) values (p_customer) on conflict do nothing;
  if p_action in ('talked','no_answer','texted') then
    insert into lead_touches (id, customer_id, at, kind, direction, who, flag, source)
      values ('app:' || gen_random_uuid(), p_customer, now(), case when p_action = 'texted' then 'text' else 'call' end, 'out', me,
              case when p_action = 'texted' then null else p_action end, 'app');
    nx := nullif(p_value,'')::timestamptz;
    update lead_followups set next_at = nx, updated_by = auth.uid(), updated_at = now() where customer_id = p_customer;
  elsif p_action in ('booked','not_fit','open') then
    update lead_followups set state = p_action, state_at = now(), note = coalesce(nullif(p_value,''), note), updated_by = auth.uid(), updated_at = now() where customer_id = p_customer;
  elsif p_action = 'owner' then
    update lead_followups set owner = nullif(p_value,''), updated_by = auth.uid(), updated_at = now() where customer_id = p_customer;
  elsif p_action = 'note' then
    update lead_followups set note = left(nullif(p_value,''),500), updated_by = auth.uid(), updated_at = now() where customer_id = p_customer;
  elsif p_action = 'next' then
    update lead_followups set next_at = nullif(p_value,'')::timestamptz, updated_by = auth.uid(), updated_at = now() where customer_id = p_customer;
  else raise exception 'Unknown action.';
  end if;
end $$;
revoke all on function public.new_lead_act(text,text,text) from public, anon;
grant execute on function public.new_lead_act(text,text,text) to authenticated;

insert into public.sched_settings values ('new_leads',
  '{"owners":["Jenna Myers","Brittany McCarter","Tracie Ransone","Lindsey Dye","Ricky Schmitt","Tyler Jackson","Jared Creech","Bishop Pearce"]}') on conflict do nothing;
