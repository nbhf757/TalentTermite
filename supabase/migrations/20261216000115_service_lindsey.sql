-- Lindsey sees the whole Service tab (Nathan 2026-12-16), after Crews, not as her start page (start_here false).
-- APPLY AT DEPLOY TIME, with the app change that reads service_access().start_here; the older live app would make
-- Service her first tab and start page.
insert into public.service_managers (user_id, crews, start_here)
select id, null, false from public.profiles where email = 'lindsey@talenttermite.com'
on conflict (user_id) do update set crews = null, start_here = false;
