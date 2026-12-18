-- John's feedback (Dec 18 2026): every Monday email each sales rep their open proposals grouped by age, John copied.
-- One row per open proposal (app + SmarterLaunch/ArcSite), with the rep's login email. Read by the rep-open-proposals
-- edge function (service role) only.
create or replace function public.rep_open_proposals()
returns table (employee_id text, rep text, email text, source text, customer text, address text, phone text, amount numeric, day date, age_days int)
language sql stable security definer set search_path = public as $$
  with q as (
    select r.employee_id, r.name rep, 'app'::text source,
      nullif(trim(concat_ws(' ', c.first_name, c.last_name)), '') customer, c.address, c.phone, p.total amount,
      coalesce(p.sent_at, p.created_at)::date as sent_day
    from proposals p join profiles pf on pf.id = p.rep_id join sales_reps r on r.employee_id = pf.fr_employee_id
    left join customers c on c.id = p.customer_id
    where p.status = 'sent' and p.lost_at is null
    union all
    select r.employee_id, r.name, o.source, o.customer, o.address, o.phone, o.amount, coalesce(o.sent_at, o.synced_at::date)
    from outside_proposals o
    join lateral (select sr.employee_id, sr.name from sales_reps sr
      where lower(trim(o.rep)) = lower(sr.name) or lower(trim(o.rep)) like split_part(lower(sr.name), ' ', 1) || '%'
      order by (lower(trim(o.rep)) = lower(sr.name)) desc, sr.sort limit 1) r on true
    where coalesce(o.amount, 0) > 0
  )
  select q.employee_id, q.rep, (select pf.email from profiles pf where pf.fr_employee_id = q.employee_id and pf.active limit 1),
    q.source, q.customer, q.address, q.phone, q.amount, q.sent_day, ((now() at time zone 'America/New_York')::date - q.sent_day)::int
  from q join sales_reps sr on sr.employee_id = q.employee_id and sr.active
  order by q.rep, q.sent_day desc
$$;
revoke all on function public.rep_open_proposals() from public, anon, authenticated;

create table if not exists public.rep_open_proposal_emails (
  week date not null, employee_id text not null, sent_at timestamptz not null default now(), result jsonb,
  primary key (week, employee_id)
);
alter table public.rep_open_proposal_emails enable row level security;
