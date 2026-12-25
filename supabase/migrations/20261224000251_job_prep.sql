-- Prep steps on Board > Pipeline (Nathan 2026-12-24, idea #6): deposit, financing, permit, electrician, materials, customer told,
-- closing date. Only on jobs that need them, filled in from FieldRoutes and the signed proposal where possible.
-- Keyed by the FieldRoutes subscription, like the rest of the Board. Nothing here writes to FieldRoutes.

-- The steps, and who in the office owns each one. Owners start empty: Nathan or John picks them on the Board.
create table if not exists public.job_prep_steps (
  step text primary key,
  label text not null,
  sort int not null,
  owner_id uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now());
alter table public.job_prep_steps enable row level security;
create policy job_prep_steps_read on public.job_prep_steps for select to authenticated using (public.my_role() in ('admin', 'manager', 'office'));
create policy job_prep_steps_owner on public.job_prep_steps for update to authenticated
  using (public.my_role() in ('admin', 'manager')) with check (public.my_role() in ('admin', 'manager'));
insert into public.job_prep_steps (step, label, sort) values
  ('deposit', 'Deposit', 1), ('financing', 'Financing approved', 2), ('permit', 'Permit', 3), ('electrician', 'Electrician', 4),
  ('materials', 'Materials ready', 5), ('told', 'Customer told', 6), ('closing', 'Closing date', 7)
on conflict (step) do nothing;

-- What the office marked. No row = whatever the rules below say. 'todo' adds a step a job would not get by itself; 'na' takes one off.
create table if not exists public.job_prep (
  subscription_id text not null,
  step text not null references public.job_prep_steps(step),
  status text not null check (status in ('todo', 'done', 'na')),
  note text,
  on_date date,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (subscription_id, step));
alter table public.job_prep enable row level security;
create policy job_prep_rw on public.job_prep for all to authenticated
  using (public.my_role() in ('admin', 'manager', 'office')) with check (public.my_role() in ('admin', 'manager', 'office'));
create or replace function public.job_prep_stamp() returns trigger language plpgsql set search_path = public as $$
begin new.updated_by := auth.uid(); new.updated_at := now(); return new; end $$;
create or replace trigger job_prep_stamp before insert or update on public.job_prep for each row execute function public.job_prep_stamp();

-- One row per step for every job not done yet (all seven steps; "applies" says which ones the job needs), plus the closing date
-- on real estate jobs that are done and waiting for payment.
create or replace view public.job_prep_status with (security_invoker = true) as
with j as (
  select p.subscription_id, p.customer_id, p.stage, p.value, p.sold_date, p.invoice_total, p.balance, p.done_visits = 0 not_started,
    coalesce(p.service_type, '') ~* '^TMR Services' re,
    coalesce((select string_agg(x->>'description', ' | ') from jsonb_array_elements(case when jsonb_typeof(s.raw->'addOns') = 'array' then s.raw->'addOns' else '[]'::jsonb end) x), '') work,
    pr.payment_method, pr.down_payment_amount
  from public.job_pipeline p
  join public.sched_subs s using (subscription_id)
  -- The signed app proposal behind the job: linked by id, else same customer and the price within 5%.
  left join lateral (
    select q.payment_method, q.down_payment_amount from public.proposals q join public.customers c on c.id = q.customer_id
    where q.status = 'signed' and (q.fr_subscription_id = p.subscription_id or (c.fr_customer_id = p.customer_id and abs(q.total - p.value) <= 0.05 * p.value))
    order by (q.fr_subscription_id = p.subscription_id) desc nulls last, q.signed_at desc limit 1) pr on true
  where p.stage in ('unscheduled', 'scheduled', 'in_progress') or (p.stage = 'unpaid' and coalesce(p.service_type, '') ~* '^TMR Services')),
n as (
  select j.*, j.work ~* '\mpiers?\M|\mbeams?\M|\mstrong posts?\M|\mpermit' permit, j.work ~* 'electrician|dehumidifier install' electrician, j.value > 4000 big from j),
r as (
  select n.subscription_id, n.stage, st.step, st.label, st.sort, st.owner_id,
    case when n.stage = 'unpaid' then st.step = 'closing' else case st.step
      when 'deposit' then coalesce(n.down_payment_amount > 0, n.big and not n.re)
      when 'financing' then coalesce(n.payment_method ilike 'financ%', false)
      when 'permit' then n.permit
      when 'electrician' then n.electrician
      -- Moot once a crew has been there.
      when 'materials' then n.not_started and (n.permit or n.electrician or n.big)
      when 'told' then n.not_started and (n.permit or n.electrician or n.big)
      when 'closing' then n.re end end needed,
    case st.step
      when 'deposit' then case when n.invoice_total - n.balance > 0.5 then '$' || to_char(round(n.invoice_total - n.balance), 'FM999,999') || ' paid in FieldRoutes' end
      when 'electrician' then (select 'Booked ' || to_char(min(a.day), 'FMMon FMDD') || ' in FieldRoutes' from public.sched_appts a
        where a.customer_id = n.customer_id and a.type_name ~* '^Electrician' and a.status in (0, 1) and a.day >= n.sold_date having count(*) > 0) end auto
  from n cross join public.job_prep_steps st where n.stage <> 'unpaid' or st.step = 'closing')
select r.subscription_id, r.step, r.label, r.sort, r.owner_id, o.full_name owner_name,
  (r.needed or coalesce(m.status in ('todo', 'done'), false)) and coalesce(m.status, '') <> 'na' applies,
  -- "Not needed" wins, then FieldRoutes or an office tick makes it done. A note or an added step never hides what FieldRoutes shows.
  case when m.status = 'na' then 'na' when m.status = 'done' or r.auto is not null then 'done' else 'todo' end status,
  r.auto, m.note, m.on_date, u.full_name updated_by_name, m.updated_at
from r left join public.job_prep m using (subscription_id, step)
left join public.profiles o on o.id = r.owner_id left join public.profiles u on u.id = m.updated_by;
