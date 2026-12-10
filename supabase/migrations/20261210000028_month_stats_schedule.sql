-- "This month so far" strip and My schedule (Nathan 2026-12-10, ideas from Heartwood Stringline).

-- Proposals written (sent_at), sold (signed_at) and sold dollars this month (Eastern time), per rep.
-- Reps get only their own row; admin, manager and office get every rep with activity this month.
create or replace function public.month_stats()
returns table (rep_id uuid, rep_name text, written int, sold int, sold_total numeric)
language sql stable security definer set search_path = public as $$
  with b as (
    select (date_trunc('month', now() at time zone 'America/New_York')) at time zone 'America/New_York' as start
  ), w as (
    select p.rep_id, count(*)::int n from proposals p, b where p.sent_at >= b.start and p.status not in ('draft', 'void') group by 1
  ), s as (
    select p.rep_id, count(*)::int n, sum(p.total) t from proposals p, b
    where p.status = 'signed' and p.signed_at >= b.start group by 1
  )
  select pr.id, pr.full_name, coalesce(w.n, 0), coalesce(s.n, 0), coalesce(s.t, 0)
  from profiles pr left join w on w.rep_id = pr.id left join s on s.rep_id = pr.id
  where my_role() is not null
    and (pr.id = auth.uid() or (my_role() in ('admin', 'manager', 'office') and (w.n > 0 or s.n > 0)))
  order by coalesce(s.t, 0) desc, pr.full_name;
$$;
revoke all on function public.month_stats() from public, anon;
grant execute on function public.month_stats() to authenticated;

-- Admins fix which FieldRoutes employee a login is (My schedule). Blank clears it so the next load matches by name again.
create or replace function public.set_fr_employee(p_profile uuid, p_employee text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if my_role() is distinct from 'admin' then raise exception 'Only admins can change this'; end if;
  update profiles set fr_employee_id = nullif(trim(p_employee), '') where id = p_profile;
end $$;
revoke all on function public.set_fr_employee(uuid, text) from public, anon;
grant execute on function public.set_fr_employee(uuid, text) to authenticated;
