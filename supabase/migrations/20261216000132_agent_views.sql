-- Agent-only views (Nathan 2026-12-16): Corry Scott and Jared Creech see ONLY their own real estate agent list.
-- List = the weekly NEW real estate agents (no WDI with us in the 365 days before) credited to them, plus agents they
-- claim ("I'm working this one" / dispute) or add by hand once the office approves. New role 'agent' sees nothing else:
-- every other table's policies list the roles they allow, and 'agent' is in none of them.
-- Credit: Corry = new agents whose first WDI was a "TMR- Corry Special" (type 1498). Jared has no FieldRoutes marker,
-- so his list is built from approved claims until the office books a Jared special type (then set agent_reps.type_id).
-- May move to Corry's own agent database later (Nathan).

alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role = any (array['rep','manager','office','admin','crew','pest','agent']));
alter table public.invited_users drop constraint if exists invited_users_role_check;
alter table public.invited_users add constraint invited_users_role_check check (role = any (array['rep','manager','office','admin','crew','pest','agent']));

create table if not exists public.agent_reps (
  email text primary key check (email = lower(email)),
  rep text not null unique,           -- display name, e.g. 'Corry Scott'
  type_id text,                       -- FieldRoutes "special" WDI type that credits new agents to this rep
  sort int not null default 1
);
alter table public.agent_reps enable row level security; -- read through the functions below only
insert into public.agent_reps (email, rep, type_id, sort) values
  ('corry@talenttermite.com', 'Corry Scott', '1498', 1),
  ('jared@talenttermite.com', 'Jared Creech', null, 2)
on conflict (email) do update set rep = excluded.rep, type_id = excluded.type_id, sort = excluded.sort;

create table if not exists public.agent_claims (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  rep text not null references public.agent_reps(rep) on update cascade,
  flag_id text,                       -- FieldRoutes agent tag, when the agent is in FieldRoutes
  agent_name text not null,
  brokerage text,
  contact text,
  note text,
  credited_to text,                   -- who had the agent when it was claimed (a dispute), else null
  status text not null default 'pending' check (status in ('pending','approved','declined')),
  created_by uuid default auth.uid(),
  decided_by uuid,
  decided_at timestamptz,
  decision_note text
);
create index if not exists agent_claims_flag on public.agent_claims (flag_id);
alter table public.agent_claims enable row level security; -- read/write through the functions below only

-- Who the caller is on the agent lists: their rep name if role 'agent', else null.
create or replace function public.my_agent_rep() returns text language sql stable security definer set search_path = public as $$
  select r.rep from public.agent_reps r join public.profiles p on lower(p.email) = r.email
  where p.id = auth.uid() and p.active and p.role = 'agent'
$$;

-- New agents (first WDI after 365 days without one), from p_from on, with the rep they're credited to, WDIs since and last WDI.
-- The inspections view computes each agent tag per row, so it is read once (materialized) and gaps come from lag().
create or replace function public.agent_new_list_v2(p_from date)
returns table (flag_id text, agent text, brokerage text, first_day date, special_rep text, claimed_rep text, rep text, wdis bigint, last_wdi date)
language sql stable security definer set search_path = public as $$
  with w as materialized (select flag_id, day, type_id from public.wdi_agent_inspections where flag_id is not null and day >= p_from - 366),
  d as (select flag_id, day, array_agg(distinct type_id) types from w group by flag_id, day),
  g as (select d.*, lag(day) over (partition by flag_id order by day) prev from d),
  firsts1 as (select distinct on (flag_id) * from g where day >= p_from and (prev is null or prev < day - 365) order by flag_id, day),
  claimed as (select distinct on (c.flag_id) c.flag_id, c.rep from public.agent_claims c
              where c.status = 'approved' and c.flag_id is not null order by c.flag_id, c.decided_at desc),
  sp as (select f.flag_id, (select r.rep from public.agent_reps r where r.type_id = any (f.types) order by r.sort limit 1) rep from firsts1 f),
  cnt as (select w.flag_id, count(*) filter (where w.day >= f.day) n, max(w.day) last from w join firsts1 f on f.flag_id = w.flag_id group by w.flag_id)
  select f.flag_id, fl.code, fl.description, f.day, sp.rep, cl.rep, coalesce(cl.rep, sp.rep), cnt.n, cnt.last
  from firsts1 f join public.fr_flags fl on fl.flag_id = f.flag_id join sp on sp.flag_id = f.flag_id join cnt on cnt.flag_id = f.flag_id
  left join claimed cl on cl.flag_id = f.flag_id
$$;
revoke execute on function public.agent_new_list_v2(date) from public, anon, authenticated;

-- The agent page. An 'agent' login gets its own list; admin/manager/office pass p_rep (null = Corry, the first rep).
create or replace function public.agent_view(p_rep text default null, p_weeks int default 12)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me text := public.my_agent_rep(); r text; office boolean := public.my_role() in ('admin','manager','office');
  wk0 date := (date_trunc('week', (now() at time zone 'America/New_York')::date))::date; frm date; res jsonb;
begin
  if me is not null then r := me;
  elsif office then r := coalesce(p_rep, (select rep from public.agent_reps order by sort limit 1));
  else raise exception 'not allowed'; end if;
  frm := wk0 - 7 * (greatest(p_weeks, 1) - 1);
  with nl as materialized (select * from public.agent_new_list_v2(frm - 365)),
  mine as (
    select n.flag_id, n.agent, n.brokerage, n.first_day, case when n.claimed_rep = r then 'claimed' else 'special' end how, n.wdis, n.last_wdi
    from nl n where n.rep = r
    union all  -- approved claims on agents that aren't new (e.g. an agent with an older WDI) still count for the rep
    select c.flag_id, coalesce(fl.code, c.agent_name), coalesce(fl.description, c.brokerage), c.created_at::date, 'claimed',
      (select count(*) from public.wdi_agent_inspections w where c.flag_id is not null and w.flag_id = c.flag_id and w.day >= c.created_at::date),
      (select max(day) from public.wdi_agent_inspections w where c.flag_id is not null and w.flag_id = c.flag_id)
    from public.agent_claims c left join public.fr_flags fl on fl.flag_id = c.flag_id
    where c.rep = r and c.status = 'approved' and (c.flag_id is null or c.flag_id not in (select flag_id from nl where nl.rep = r))),
  stats as materialized (select * from mine)
  select jsonb_build_object(
    'rep', r, 'is_office', office and me is null, 'week_start', wk0,
    'reps', (select jsonb_agg(rep order by sort) from public.agent_reps),
    'weeks', (select jsonb_agg(jsonb_build_object('week', g,
        'mine', (select count(*) from stats s where s.first_day >= g and s.first_day < g + 7),
        'all', (select count(*) from nl where nl.first_day >= g and nl.first_day < g + 7)) order by g desc)
      from (select d::date g from generate_series(frm, wk0, interval '7 days') d) gg),
    'agents', coalesce((select jsonb_agg(to_jsonb(s) order by s.first_day desc, s.agent) from stats s), '[]'),
    -- Company new agents in the last 4 weeks that aren't on this rep's list: claim (or dispute) from here.
    'others', coalesce((select jsonb_agg(jsonb_build_object('flag_id', n.flag_id, 'agent', n.agent, 'brokerage', n.brokerage, 'first_day', n.first_day, 'credited_to', n.rep)
        order by n.first_day desc, n.agent) from nl n where n.first_day >= wk0 - 21 and n.rep is distinct from r), '[]'),
    'claims', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'created_at', c.created_at, 'agent_name', c.agent_name, 'brokerage', c.brokerage,
        'contact', c.contact, 'note', c.note, 'flag_id', c.flag_id, 'credited_to', c.credited_to, 'status', c.status, 'decision_note', c.decision_note) order by c.created_at desc)
      from public.agent_claims c where c.rep = r and c.created_at > now() - interval '120 days'), '[]'),
    'pending', case when office and me is null then coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'rep', c.rep, 'created_at', c.created_at,
        'agent_name', c.agent_name, 'brokerage', c.brokerage, 'contact', c.contact, 'note', c.note, 'credited_to', c.credited_to) order by c.created_at)
      from public.agent_claims c where c.status = 'pending'), '[]') else null end
  ) into res;
  return res;
end $$;
grant execute on function public.agent_view(text, int) to authenticated;

-- Claim an agent ("I'm working this one"), dispute one credited to someone else, or add one that isn't in FieldRoutes.
create or replace function public.agent_claim(p_agent_name text, p_flag_id text default null, p_brokerage text default null,
  p_contact text default null, p_note text default null, p_rep text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare me text := public.my_agent_rep(); r text; id uuid; cred text;
begin
  if me is not null then r := me;
  elsif public.my_role() in ('admin','manager','office') and p_rep is not null then r := p_rep;
  else raise exception 'not allowed'; end if;
  if coalesce(trim(p_agent_name), '') = '' then raise exception 'Agent name is required'; end if;
  if p_flag_id is not null and exists (select 1 from public.agent_claims where rep = r and flag_id = p_flag_id and status <> 'declined') then
    raise exception 'You already claimed this agent'; end if;
  if p_flag_id is not null then
    select n.rep into cred from public.agent_new_list_v2(current_date - 400) n where n.flag_id = p_flag_id;
  end if;
  insert into public.agent_claims (rep, flag_id, agent_name, brokerage, contact, note, credited_to)
  values (r, p_flag_id, trim(p_agent_name), nullif(trim(p_brokerage), ''), nullif(trim(p_contact), ''), nullif(trim(p_note), ''), nullif(cred, r))
  returning agent_claims.id into id;
  return id;
end $$;
grant execute on function public.agent_claim(text, text, text, text, text, text) to authenticated;

-- Office (John, Lindsey, admins) approves or declines a claim.
create or replace function public.agent_claim_decide(p_id uuid, p_ok boolean, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.my_role() not in ('admin','manager','office') then raise exception 'not allowed'; end if;
  update public.agent_claims set status = case when p_ok then 'approved' else 'declined' end,
    decided_by = auth.uid(), decided_at = now(), decision_note = nullif(trim(p_note), '')
  where id = p_id;
end $$;
grant execute on function public.agent_claim_decide(uuid, boolean, text) to authenticated;

-- Note: a first, slow version public.agent_new_list(date) (7 columns) also exists live from the first apply; nothing calls it.
