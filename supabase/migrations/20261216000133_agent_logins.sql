-- APPLY AT DEPLOY (with the app code that knows role 'agent'; the live app would show an unknown role the rep tabs).
-- Corry (login made by Nathan 2026-12-16) and Jared: agent-only view. Jared had no app proposals, so nothing is lost.
insert into invited_users (email, full_name, role, can_approve_discount_to) values
  ('corry@talenttermite.com', 'Corry Scott', 'agent', 0),
  ('jared@talenttermite.com', 'Jared Creech', 'agent', 0)
on conflict (email) do update set role = excluded.role, full_name = excluded.full_name, can_approve_discount_to = 0;
insert into profiles (id, full_name, email, role, can_approve_discount_to)
select u.id, i.full_name, lower(u.email), 'agent', 0
from auth.users u join invited_users i on i.email = lower(u.email)
where lower(u.email) in ('corry@talenttermite.com', 'jared@talenttermite.com')
on conflict (id) do update set role = 'agent', can_approve_discount_to = 0;
