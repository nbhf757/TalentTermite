-- BEG login (beg@talenttermite.com, shared by Jake and Reid; Nathan 2026-12-16): sees what John and Lindsey see.
-- Role admin (John's role). Not in public.owners, so no Owners tab, no crew bonus pages. No discount approval.
-- Applied live 2026-12-16 (the Auth user already existed, so the profile is inserted directly).
insert into invited_users (email, full_name, role, can_approve_discount_to)
values ('beg@talenttermite.com', 'BEG (Jake and Reid)', 'admin', 0)
on conflict (email) do update set full_name = excluded.full_name, role = excluded.role, can_approve_discount_to = excluded.can_approve_discount_to;

insert into profiles (id, full_name, email, role, can_approve_discount_to)
select u.id, 'BEG (Jake and Reid)', lower(u.email), 'admin', 0
from auth.users u where lower(u.email) = 'beg@talenttermite.com'
on conflict (id) do update set full_name = excluded.full_name, role = excluded.role, can_approve_discount_to = excluded.can_approve_discount_to;
