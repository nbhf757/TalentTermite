-- Tech leads + referral pay dashboard (Nathan 2026-12-18): Lindsey, John and Nathan see, in the Pest section,
-- every lead each tech sent and how much referral pay is owed. Pay rules are the live ones in pest_tech_pay
-- ($50 per 5 counted leads + 10% of the 20% sales credit on sold leads). "Owed" = all pay earned to date
-- minus payouts the office marked paid here.

update public.sched_settings
   set value = value || jsonb_build_object('pay_viewers', jsonb_build_array(
         'a2943d9b-6d41-4e7e-9236-f99738c9cc78',   -- Nathan
         'de15e387-104a-40af-a40d-595640afd633',   -- John Tessier
         '567564d7-6fd5-4020-bbc5-823aaf3fda7a'))  -- Lindsey Dye
 where key = 'pest_game';

create or replace function public.pest_pay_viewer() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select value->'pay_viewers' ? auth.uid()::text from sched_settings where key = 'pest_game'), false)
$$;
grant execute on function public.pest_pay_viewer() to authenticated;

create table if not exists public.pest_referral_payouts (
  id uuid primary key default gen_random_uuid(),
  tech_name text not null,
  amount numeric(10,2) not null check (amount > 0),
  paid_on date not null default (now() at time zone 'America/New_York')::date,
  note text,
  paid_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
alter table public.pest_referral_payouts enable row level security;
-- No direct access: reads and writes go through the functions below (viewers only).

-- One row per tech for the period, plus owed to date and their leads in the period.
create or replace function public.pest_referral_pay(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare today date := (now() at time zone 'America/New_York')::date;
begin
  if not public.pest_pay_viewer() then raise exception 'Only Nathan, John and Lindsey can see tech referral pay.'; end if;
  return (
    with techs as (
      select tech_name from pest_techs
      union select tech_name from pest_leads where tech_name is not null
    ),
    r as (
      select t.tech_name tech,
        public.pest_tech_pay(t.tech_name, p_from, p_to) per,
        public.pest_tech_pay(t.tech_name, date '2000-01-01', today) life,
        coalesce((select sum(amount) from pest_referral_payouts p where p.tech_name = t.tech_name), 0) paid,
        (select max(paid_on) from pest_referral_payouts p where p.tech_name = t.tech_name) last_paid,
        (select count(*) from pest_leads l where l.tech_name = t.tech_name
           and (l.created_at at time zone 'America/New_York')::date between p_from and p_to) sent,
        (select count(*) from pest_leads l where l.tech_name = t.tech_name and l.counts
           and (l.created_at at time zone 'America/New_York')::date between p_from and p_to) counted,
        (select count(*) from pest_leads l where l.tech_name = t.tech_name and l.status in ('booked', 'sold')
           and (l.created_at at time zone 'America/New_York')::date between p_from and p_to) booked
      from techs t
    )
    select jsonb_build_object('from', p_from, 'to', p_to, 'today', today,
      'rules', (select jsonb_build_object('set_size', value->'lead_set_size', 'set_pay', value->'lead_set_pay',
                 'credit_pct', value->'sales_credit_pct', 'commission_pct', value->'commission_pct')
                from sched_settings where key = 'pest_game'),
      'rows', coalesce((select jsonb_agg(jsonb_build_object(
          'tech', tech, 'sent', sent, 'counted', counted, 'not_counted', sent - counted, 'booked', booked,
          'sets', (per->>'sets')::int, 'set_pay', (per->>'set_pay')::numeric,
          'sold', (per->>'sold')::int, 'sales_credit', (per->>'sales_credit')::numeric, 'sold_pay', (per->>'sold_pay')::numeric,
          'earned', (per->>'total')::numeric,
          'toward_next', (life->>'toward_next')::int,
          'earned_to_date', (life->>'total')::numeric, 'paid_to_date', paid,
          'owed', greatest((life->>'total')::numeric - paid, 0), 'last_paid', last_paid)
        order by greatest((life->>'total')::numeric - paid, 0) desc, sent desc, tech) from r), '[]'::jsonb),
      'leads', coalesce((select jsonb_agg(jsonb_build_object(
          'id', l.id, 'at', l.created_at, 'tech', l.tech_name, 'customer', l.customer_name, 'address', l.address,
          'status', l.status, 'counts', l.counts, 'not_counted', l.not_counted, 'sold_amount', l.sold_amount,
          'findings', l.findings) order by l.created_at desc)
        from pest_leads l where l.tech_name is not null
          and (l.created_at at time zone 'America/New_York')::date between p_from and p_to), '[]'::jsonb),
      'payouts', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'tech', p.tech_name, 'amount', p.amount,
          'paid_on', p.paid_on, 'note', p.note, 'by', coalesce(pr.full_name, pr.email)) order by p.paid_on desc, p.created_at desc)
        from pest_referral_payouts p left join profiles pr on pr.id = p.paid_by), '[]'::jsonb))
  );
end $$;
grant execute on function public.pest_referral_pay(date, date) to authenticated;

-- Office marks a tech paid (normally the full amount owed, on payroll day).
create or replace function public.pest_referral_mark_paid(p_tech text, p_amount numeric, p_note text default null)
returns uuid language plpgsql volatile security definer set search_path = public as $$
declare v uuid;
begin
  if not public.pest_pay_viewer() then raise exception 'Only Nathan, John and Lindsey can mark referral pay paid.'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Amount must be more than $0.'; end if;
  insert into pest_referral_payouts (tech_name, amount, note) values (p_tech, round(p_amount, 2), nullif(trim(p_note), ''))
  returning id into v;
  return v;
end $$;
grant execute on function public.pest_referral_mark_paid(text, numeric, text) to authenticated;

-- Undo a payout entered by mistake.
create or replace function public.pest_referral_undo_paid(p_id uuid) returns void
language plpgsql volatile security definer set search_path = public as $$
begin
  if not public.pest_pay_viewer() then raise exception 'Only Nathan, John and Lindsey can change referral pay.'; end if;
  delete from pest_referral_payouts where id = p_id;
end $$;
grant execute on function public.pest_referral_undo_paid(uuid) to authenticated;
