-- Nathan 2026-12-15: referral pay is now
--   * $50 for every 5 counted leads (unchanged)
--   * no flat $100 on a sale. Instead the tech gets a 20% "Sales Credit" of the sold amount and is paid 10% of that credit
--     (e.g. $10,000 sale -> $2,000 sales credit -> $200 commission).
--   * every tech sees everyone's sales credit (leaderboard).
update public.sched_settings set value = (value - 'sold_pay')
  || jsonb_build_object('sales_credit_pct', 20, 'commission_pct', 10) where key = 'pest_game';

-- Commission for one sold lead.
create or replace function public.pest_lead_bonus(amount numeric) returns numeric language sql stable security definer set search_path = public as $$
  select round(coalesce(amount, 0) * (s.value->>'sales_credit_pct')::numeric / 100 * (s.value->>'commission_pct')::numeric / 100, 2)
  from sched_settings s where s.key = 'pest_game' $$;

-- A tech's referral pay between two days: $50 sets + commission on sales credit for leads sold in the window.
create or replace function public.pest_tech_pay(p_tech text, d1 date, d2 date)
returns jsonb language sql stable security definer set search_path = public as $$
  with s as (select value v, (value->>'lead_set_size')::int sz, (value->>'lead_set_pay')::numeric sp,
      (value->>'sales_credit_pct')::numeric cp, (value->>'commission_pct')::numeric mp from sched_settings where key = 'pest_game'),
  c as (select
      count(*) filter (where (created_at at time zone 'America/New_York')::date < d1) before_n,
      count(*) filter (where (created_at at time zone 'America/New_York')::date <= d2) through_n
    from pest_leads where tech_name = p_tech and counts),
  sold as (select count(*) n, coalesce(sum(sold_amount), 0) amt from pest_leads where tech_name = p_tech and status = 'sold'
      and (coalesce(status_at, created_at) at time zone 'America/New_York')::date between d1 and d2),
  x as (select (c.through_n / s.sz) - (c.before_n / s.sz) sets, round(sold.amt * s.cp / 100, 2) credit, s.*, c.*, sold.n sold_n
    from c, s, sold)
  select jsonb_build_object(
    'sets', x.sets, 'set_pay', x.sets * x.sp,
    'sold', x.sold_n, 'sales_credit', x.credit, 'sold_pay', round(x.credit * x.mp / 100, 2),
    'total', x.sets * x.sp + round(x.credit * x.mp / 100, 2),
    'toward_next', x.through_n % x.sz, 'set_size', x.sz)
  from x $$;
revoke execute on function public.pest_tech_pay(text, date, date) from public, anon, authenticated;

do $mig$
declare d text;
begin
  -- pest_today: pay rules + each sold lead's sales credit
  d := pg_get_functiondef('public.pest_today(text, date)'::regprocedure);
  d := replace(d, $x$'sold_pay', s->'sold_pay')$x$, $x$'credit_pct', s->'sales_credit_pct', 'commission_pct', s->'commission_pct')$x$);
  d := replace(d, $x$'sold_amount', case when l.status = 'sold' then l.sold_amount end,$x$,
    $x$'sold_amount', case when l.status = 'sold' then l.sold_amount end,
        'sales_credit', case when l.status = 'sold' then round(l.sold_amount * (s->>'sales_credit_pct')::numeric / 100, 2) end,$x$);
  if position('commission_pct' in d) = 0 or position('''sales_credit'', case' in d) = 0 then raise exception 'pest_today did not match'; end if;
  execute d;

  -- scoreboard: pay + sales credit by sale date for every tech; sales credit shown to everyone
  d := pg_get_functiondef('public.pest_scoreboard_as(date, date, text)'::regprocedure);
  d := replace(d, $x$coalesce(ld.bonus, 0) bonus,$x$,
    $x$coalesce((public.pest_tech_pay(a.tech, d1, d2)->>'total')::numeric, 0) bonus,
      coalesce((public.pest_tech_pay(a.tech, d1, d2)->>'sales_credit')::numeric, 0) sales_credit,$x$);
  d := replace(d, $x$'bonus', case when full_view or x.tech = me.tech_name then x.bonus end,$x$,
    $x$'bonus', case when full_view or x.tech = me.tech_name then x.bonus end, 'sales_credit', x.sales_credit,$x$);
  d := replace(d, $x$else jsonb_build_object('tech', x.tech, 'leads', x.leads, 'leads_sold', x.leads_sold,$x$,
    $x$else jsonb_build_object('tech', x.tech, 'leads', x.leads, 'leads_sold', x.leads_sold, 'sales_credit', x.sales_credit,$x$);
  if (length(d) - length(replace(d, '''sales_credit'', x.sales_credit', ''))) / length('''sales_credit'', x.sales_credit') <> 2
     or position('sales_credit,' in d) = 0 then raise exception 'pest_scoreboard_as did not match'; end if;
  execute d;
end $mig$;
