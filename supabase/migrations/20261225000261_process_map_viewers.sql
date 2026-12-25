-- Process map (Nathan 2026-12-25): only John, Lindsey, Nathan, Hunter and Jonathan see it, whatever their role.
-- No policies on the list: add or remove people in the Supabase dashboard.
create table if not exists public.process_map_viewers (email text primary key check (email = lower(email)));
alter table public.process_map_viewers enable row level security;
insert into public.process_map_viewers (email) values
  ('johntessier@talenttermite.com'), ('lindsey@talenttermite.com'), ('nathan@talenttermite.com'),
  ('hunter@talenttermite.com'), ('jonathan@talenttermite.com')
on conflict do nothing;

create or replace function public.is_process_map_viewer() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.process_map_viewers v join auth.users u on lower(u.email) = v.email
                 where u.id = auth.uid() and u.email_confirmed_at is not null);
$$;
revoke execute on function public.is_process_map_viewer() from public, anon;
grant execute on function public.is_process_map_viewer() to authenticated;

create or replace function public.process_map() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_process_map_viewer() then raise exception 'not allowed'; end if;
  return (select data from public.process_map_days order by day desc limit 1);
end $$;
