-- Crew upsell leads (William Silva's feedback Dec 18 2026; Nathan picked "Lead button + pest-tech pay").
-- Crew leads log work a customer asks about on site from their job card. Same table, office list (Sales > Tech leads),
-- office email, automatic booked/sold tracking and pay as the pest techs' "I saw something" leads:
-- $50 per 5 counted leads + 10% of a 20% sales credit when one sells (pest_game settings, pest_tech_pay).
alter table public.pest_leads add column if not exists source text not null default 'pest';
alter table public.pest_leads add column if not exists crew text;
do $$ begin
  alter table public.pest_leads add constraint pest_leads_source_check check (source in ('pest', 'crew'));
exception when duplicate_object then null; end $$;

-- When a crew lead's lead does not count. Unlike pest techs, the crew is AT the customer's job, so the job they are on
-- and the crew's other visits don't block it. It doesn't count when a sales rep was just there or is already booked to
-- go, an open proposal is already out, or someone already sent a lead there in the last 90 days.
create or replace function public.crew_lead_not_counted(p_customer text, p_at timestamptz, p_self uuid, p_appt text)
returns text language sql stable security definer set search_path = public as $$
  with t as (select (p_at at time zone 'America/New_York') loc, (p_at at time zone 'America/New_York')::date d)
  select coalesce(
    (select 'Sales visit already booked ' || to_char(s.day, 'FMMM/FMDD') from sales_appts s, t
      where s.customer_id = p_customer and s.status = 0 and s.type_id in ('31', '75', '57') and s.day >= t.d
      order by s.day limit 1),
    (select 'Sales rep was just there ' || to_char(s.day, 'FMMM/FMDD') from sales_appts s, t
      where s.customer_id = p_customer and s.status = 1 and s.type_id in ('31', '75', '57')
        and s.day between t.d - 90 and t.d order by s.day desc limit 1),
    (select 'Open proposal already out: #' || p.number || ' ' || to_char(p.created_at at time zone 'America/New_York', 'FMMM/FMDD')
      from proposals p join customers c on c.id = p.customer_id
      where c.fr_customer_id = p_customer and p.status = 'sent' and p.signed_at is null and p.lost_at is null
        and p.created_at between p_at - interval '90 days' and p_at
      order by p.created_at desc limit 1),
    (select 'Open proposal already out (' || o.source || ')' from outside_proposals o
      where o.fr_customer_id = p_customer and o.sent_at between (p_at - interval '90 days')::date and p_at::date limit 1),
    (select 'Already sent by ' || coalesce(l.tech_name, 'a tech') || ' ' || to_char(l.created_at at time zone 'America/New_York', 'FMMM/FMDD')
      from pest_leads l where l.fr_customer_id = p_customer and l.id is distinct from p_self
        and l.created_at between p_at - interval '90 days' and p_at order by l.created_at desc limit 1)) $$;
revoke execute on function public.crew_lead_not_counted(text, timestamptz, uuid, text) from public, anon, authenticated;

-- Stamp: pest techs as before; a crew lead's lead is source 'crew', named from their profile, customer from the job.
create or replace function public.pest_leads_stamp() returns trigger language plpgsql security definer set search_path = public as $$
declare v_crew text := (select crew from crew_leads where user_id = auth.uid());
begin
  if exists (select 1 from pest_techs where user_id = auth.uid()) then
    new.tech_name := (select tech_name from pest_techs where user_id = auth.uid()); new.source := 'pest'; new.crew := null;
  elsif v_crew is not null then
    new.tech_name := (select full_name from profiles where id = auth.uid()); new.source := 'crew'; new.crew := v_crew;
    if new.appointment_id is not null then
      select coalesce(new.fr_customer_id, a.customer_id), coalesce(new.customer_name, a.customer_name),
             coalesce(new.address, a.address || coalesce(', ' || a.city, ''))
        into new.fr_customer_id, new.customer_name, new.address
      from sched_appts a where a.appointment_id = new.appointment_id;
    end if;
  else
    new.source := 'pest'; new.crew := null;
  end if;
  new.status := 'new'; new.status_by := null; new.status_at := null; new.sold_amount := null; new.alert := null;
  new.not_counted := coalesce(
    case when coalesce(cardinality(new.photos), 0) = 0 then 'No photo' end,
    case when new.fr_customer_id is not null then
      case when new.source = 'crew' then public.crew_lead_not_counted(new.fr_customer_id, now(), new.id, new.appointment_id)
           else public.pest_lead_not_counted(new.fr_customer_id, now(), new.id) end end);
  new.counts := new.not_counted is null;
  return new;
end $$;

-- The crew lead's own leads and pay (same pay rules as pest techs). Null for anyone who isn't a crew lead.
create or replace function public.crew_my_leads() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me text := (select full_name from profiles where id = auth.uid());
  today date := (now() at time zone 'America/New_York')::date;
  s jsonb := (select value from sched_settings where key = 'pest_game');
begin
  if not exists (select 1 from crew_leads where user_id = auth.uid()) then return null; end if;
  return jsonb_build_object(
    'pay', jsonb_build_object('set_size', s->'lead_set_size', 'set_pay', s->'lead_set_pay', 'credit_pct', s->'sales_credit_pct', 'commission_pct', s->'commission_pct'),
    'month', public.pest_tech_pay(me, date_trunc('month', today)::date, today),
    'year', public.pest_tech_pay(me, date_trunc('year', today)::date, today),
    'recent', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'at', created_at, 'customer', customer_name, 'findings', findings,
        'status', status, 'counts', counts, 'not_counted', not_counted, 'appointment_id', appointment_id) order by created_at desc), '[]')
      from (select * from pest_leads where by_user = auth.uid() and source = 'crew' order by created_at desc limit 10) l));
end $$;
revoke execute on function public.crew_my_leads() from public, anon;
grant execute on function public.crew_my_leads() to authenticated;

-- Keep crew leads out of the pest game's news feed (booked / sold lines).
do $$ declare d text;
begin
  d := pg_get_functiondef('public.pest_game_calc'::regproc);
  d := replace(d, 'from pest_leads where status = ''sold''', 'from pest_leads where source = ''pest'' and status = ''sold''');
  d := replace(d, 'from pest_leads where status = ''booked''', 'from pest_leads where source = ''pest'' and status = ''booked''');
  execute d;
end $$;
