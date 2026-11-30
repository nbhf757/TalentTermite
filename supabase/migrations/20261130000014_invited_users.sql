-- Pre-approve app users by email. When Nathan (or John) adds the login in Supabase Auth,
-- the matching profile is created automatically, so no second step is needed.
create table if not exists invited_users (
  email text primary key check (email = lower(email) and email like '%@talenttermite.com'),
  full_name text not null,
  role text not null check (role in ('rep','manager','office','admin')),
  can_approve_discount_to numeric not null default 5,
  created_at timestamptz not null default now()
);
alter table invited_users enable row level security;
create policy invited_admin on invited_users for all to authenticated using (my_role() = 'admin') with check (my_role() = 'admin');

create or replace function public.profile_from_invite() returns trigger
language plpgsql security definer set search_path = public as $$
declare i invited_users;
begin
  select * into i from invited_users where email = lower(new.email);
  if found then
    insert into profiles (id, full_name, email, role, can_approve_discount_to)
    values (new.id, i.full_name, lower(new.email), i.role, i.can_approve_discount_to)
    on conflict (id) do nothing;
  end if;
  return new;
end $$;

drop trigger if exists on_auth_user_invited on auth.users;
create trigger on_auth_user_invited after insert on auth.users
  for each row execute function public.profile_from_invite();

-- Nathan 2026-11-30: Lindsey Dye (Director of Administration) gets an office login.
insert into invited_users (email, full_name, role) values ('lindsey@talenttermite.com', 'Lindsey Dye', 'office')
  on conflict (email) do nothing;
