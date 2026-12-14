-- Owners tab (Nathan 2026-12-14): profit, cash and distributions for the owners only
-- (Nathan, Jonathan Melvin, Hunter Hanger). NOT the admin role: John Tessier is an admin and must not see it.
--
-- Who is an owner lives in public.owners. Nobody can add or remove an owner through the app or the API:
-- the table has no insert/update/delete policy, so only the Supabase dashboard (Table Editor or SQL editor) can change it.
-- Individual pay and the Mosquito Squad deal are deliberately NOT here (Nathan, 2026-12-14).

create table if not exists public.owners (
  email text primary key check (email = lower(email)),
  full_name text not null,
  added_at timestamptz not null default now()
);
alter table public.owners enable row level security;

-- True when the signed-in user is an owner (matched on their confirmed login email).
create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = public, auth as $$
  select exists (
    select 1 from auth.users u join public.owners o on o.email = lower(u.email)
    where u.id = auth.uid() and u.email_confirmed_at is not null
  )
$$;
revoke execute on function public.is_owner() from public, anon;
grant execute on function public.is_owner() to authenticated;

create policy owners_self on public.owners for select to authenticated using (public.is_owner());

insert into public.owners (email, full_name) values ('nathan@talenttermite.com', 'Nathan Bullock')
  on conflict (email) do nothing;

-- Monthly P&L by account, copied from QuickBooks (accrual). One row per account line per month.
-- kind: 'line' = an account, 'total' = a QuickBooks subtotal (Total Income, Gross Profit, Net Income...).
create table if not exists public.owner_pnl (
  month date not null,                 -- first of the month
  section text not null,               -- Income, COGS, Expenses, OtherIncome, OtherExpenses, Summary
  account text not null,
  parent text,                         -- parent account for sub-accounts
  kind text not null default 'line' check (kind in ('line','total')),
  sort int not null,
  amount numeric(14,2) not null,
  primary key (month, section, account)
);

-- Month-end balances from the QuickBooks balance sheet (cash, AR, debt, distributions year to date).
create table if not exists public.owner_balances (
  month date not null,                 -- first of the month; balance is at month end (or as_of for the current month)
  metric text not null,                -- bank, cash_suspense, ar, credit_card, vehicle_loans, notes_payable, owner_loans, distributions_ytd:<partner>
  amount numeric(14,2) not null,
  as_of date not null,
  primary key (month, metric)
);

-- Owner-only settings: the Weston settlement money held apart in TowneBank, when the data was last loaded, notes.
create table if not exists public.owner_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

do $$ declare t text; begin
  foreach t in array array['owner_pnl','owner_balances','owner_settings'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.is_owner())', t || '_owner_read', t);
  end loop;
end $$;

-- Owners can change settings (e.g. the held Weston amount) in the tab; data rows are written only by the loader (service role).
create policy owner_settings_owner_write on public.owner_settings for update to authenticated
  using (public.is_owner()) with check (public.is_owner());

insert into public.owner_settings (key, value) values
  ('weston_held', '{"amount": 575000, "note": "Weston settlement cash held in TowneBank, kept out of operating cash (Nathan, Dec 2026)"}')
  on conflict (key) do nothing;
