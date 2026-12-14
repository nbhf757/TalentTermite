-- Who may edit the price book (Nathan 2026-12-14: "lock price book for managers (lindsey, john, nathan, ian)").
-- Admins (Nathan, John) plus the logins listed here. Lindsey is office; Ian gets a row once he has a login.
-- Materials, labor estimates and cost settings stay admin-only (costs are admin-only).
create table if not exists public.price_editors (
  user_id uuid primary key references auth.users(id),
  name text not null,
  added_at timestamptz not null default now()
);
alter table public.price_editors enable row level security;
revoke all on public.price_editors from anon, authenticated;

create or replace function public.can_edit_prices() returns boolean
language sql stable security definer set search_path = public as $$
  select public.my_role() = 'admin' or exists (select 1 from public.price_editors e where e.user_id = auth.uid());
$$;
revoke all on function public.can_edit_prices() from public, anon;
grant execute on function public.can_edit_prices() to authenticated;

alter policy price_admin on public.price_items using (public.can_edit_prices()) with check (public.can_edit_prices());

insert into public.price_editors (user_id, name)
select id, 'Lindsey Dye' from auth.users where lower(email) = 'lindsey@talenttermite.com'
on conflict (user_id) do nothing;
