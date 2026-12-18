-- Jared Creech: full sales rep access plus his agent list (Nathan 2026-12-18).
-- Part 1 (applied live Dec 18): my_agent_rep() also answers for a 'rep' login listed in agent_reps, so agent_view() and
-- agent_claim() work for him as a rep. The app shows those reps a "My agents" tab beside Schedule/Proposal/Open.
create or replace function public.my_agent_rep()
 returns text language sql stable security definer set search_path to 'public'
as $$
  select r.rep from public.agent_reps r join public.profiles p on lower(p.email) = r.email
  where p.id = auth.uid() and p.active and p.role in ('agent', 'rep')
$$;

-- Part 2 (APPLY AT DEPLOY, with the app change): switch Jared from 'agent' to 'rep'. Before the deploy a rep login
-- has no My agents tab, so flipping early would hide his agent list.
update public.profiles set role = 'rep', can_approve_discount_to = 5 where lower(email) = 'jared@talenttermite.com';
update public.invited_users set role = 'rep', can_approve_discount_to = 5 where lower(email) = 'jared@talenttermite.com';
