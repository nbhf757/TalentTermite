-- Call list (Nathan 2026-12-29): every rep opens the app to who to call today, longest waits first, phone before text or email;
-- John and Nathan see all reps. Covers every open proposal: the app's own, ArcSite and SmarterLaunch. Calls, texts and emails come from
-- lead_touches (new-leads-sync). Nathan's rule: 21 days without a conversation is too old, unless a note says when to call back.
-- John's rule (Nathan 2026-12-29): only calls Podium recorded count. Each rep may log cell_per_week calls (1) from their own phone.
-- John's rules, same day: every call that does not close gets a follow-up date, and John is emailed one day after a customer passes
-- too_old_days with no Podium call, or one day after a follow-up date nobody called on (function call-list-alerts).
-- John's win-back pool: once a rep marks a customer lost, another rep can take them and earns extra points for bringing them back.
-- People who asked not to be contacted, sold the house or already had the work done never enter it. Commission goes to the rep who closes
-- (Nathan 2026-12-29); pay is not in here.
-- Open to every rep (Nathan 2026-12-29): no Podium call in open_idle_days, a follow-up date missed by missed_days, or marked lost wait_days ago.
-- The first two count from the day the list goes live (alerts.start). A proposal older than 90 days and sent before old_before, which nobody
-- said no to, goes straight in. Everything on the January workbook was sent after old_before, so it starts on its own rep's list.
-- still_open = proposals to keep although the customer bought something else since (proposal id: note for the rep).
-- Rank = dollars x chance of closing (percent). The chance is a guess built from pool.rank: change the numbers there, not here.
-- Additive: nothing existing changes except new_lead_contacts(), which now also hands the sync the customers on open proposals.
-- Off until sched_settings call_list.on = true; before that only the logins in "preview" can open it.

insert into public.sched_settings values ('call_list', '{"on":false,"preview":["nathan@talenttermite.com"],
  "per_day":6,"too_old_days":21,"talk_seconds":120,"cell_per_week":1,"confirm_minutes":15,"rest_days":2,"fresh_days":3,
  "pool":{"wait_days":7,"hold_days":3,"max_uncalled":3,"times":2,"open_idle_days":30,"missed_days":7,"old_before":"2026-09-16",
    "rank":{"base":25,"fresh":15,"recent":8,"old":-8,"replied":15,"opened":10,"talked":10,"price_timing":10,"someone_else":-12,"not_doing":-6,"silent":-10,"hot":45,"warm":25}},
  "still_open":{"3741d102-4745-46e0-8906-503bcc8c6b22":"","580906":"Check in FieldRoutes first: bought Talent Plus Oct 8, 2026, so this one may be settled"},
  "alerts":{"to":["johntessier@talenttermite.com"],"start":null},
  "points":{"talk":1,"visit":3,"signed":5},
  "reps":["Tyler Jackson","Ricky Schmitt","Bishop Pearce","Cody Weagly","Jared Creech"]}') on conflict do nothing;

-- What a person decided about a customer. key = FieldRoutes customer id, else the address.
create table if not exists public.call_list_state (
  key text primary key,
  state text not null default 'open' check (state in ('open','lost','signed')),
  state_at timestamptz, lost_reason text,
  callback_on date, callback_note text, callback_set_at timestamptz,
  callback_claim boolean not null default false, -- set on the rep's word; void if Podium never shows that call
  callback_prev date, -- the date it replaced, which comes back if it is void
  rep text, top_at timestamptz,
  lost_at timestamptz, tried_by text[] not null default '{}', -- every rep who has had this customer and lost them
  claimed_at timestamptz, won_from text, -- taken from the win-back pool, and from whom (their own rep can keep them; that earns nothing extra)
  claim_kind text, -- why they were in the pool: lost, old, missed or idle
  kept_at timestamptz, -- moved or reopened by a person: the 30 days start again
  kept jsonb, -- the proposal as it was when marked lost, since ArcSite and SmarterLaunch drop old ones
  updated_by uuid, updated_at timestamptz not null default now()
);
-- What a rep tapped after a call. A tap alone clears nobody: Podium has to show the call. cell = the one a week from their own phone.
create table if not exists public.call_list_log (
  id uuid primary key default gen_random_uuid(),
  key text not null, rep text not null, at timestamptz not null default now(),
  result text not null check (result in ('talked','no_answer')),
  cell boolean not null default false, made_by uuid
);
create index if not exists call_list_log_key on public.call_list_log (key, at);
-- Points, written once per customer, kind and day, so they stay after the customer leaves the list.
create table if not exists public.call_list_points (
  rep text not null, day date not null, kind text not null check (kind in ('talk','visit','signed')), key text not null, points integer not null,
  primary key (kind, key, day)
);
-- Playing cards: one for clearing the day's list, a second for two real conversations in the day.
create table if not exists public.call_list_cards (
  rep text not null, day date not null, reason text not null check (reason in ('list','talks')),
  rank integer not null check (rank between 2 and 14), suit integer not null check (suit between 0 and 3), drawn_at timestamptz not null default now(),
  primary key (rep, day, reason)
);
-- "Call again in January" notes read from FieldRoutes by new-leads-sync. call_on is null when the note names no date.
create table if not exists public.callback_notes (
  note_id text primary key, customer_id text not null, at timestamptz not null, who text, detail text, call_on date
);
-- What John has been emailed about: once per customer and deadline.
create table if not exists public.call_list_alerts (
  key text not null, kind text not null check (kind in ('no_call','date')), deadline date not null, rep text, sent_at timestamptz not null default now(),
  primary key (key, kind, deadline)
);
create index if not exists callback_notes_customer on public.callback_notes (customer_id, at);
alter table public.call_list_state enable row level security;
alter table public.call_list_log enable row level security;
alter table public.call_list_points enable row level security;
alter table public.call_list_cards enable row level security;
alter table public.callback_notes enable row level security;
alter table public.call_list_alerts enable row level security;
-- No policies: reads and writes go through the functions below.

-- Nathan 2026-12-30. The settings row is already live without these, so their defaults are here; a value in the row wins.
-- own_days: younger proposals stay with the rep who wrote them (John to Reid, Nov 10 2026), unless marked lost.
-- big: who also calls the older jobs of min dollars or more, along with their own rep.
-- ai: a customer Talent AI texted in the last busy_days stays with their own rep. An answer to it (within reply_days) puts them at the top.
--     text_after shows "then send a short text, which stops Talent AI": the rep comes first, the AI only picks up what was missed (Nathan, Dec 30).
create or replace function public.call_list_cfg() returns jsonb language sql stable security definer set search_path = public as
$$ select '{"own_days":60,"older":{"keep_waiting":true,"big_first":true},"big":{"who":"Corry Scott","min":15000},"ai":{"who":"Talent AI","busy_days":10,"reply_days":14,"text_after":true}}'::jsonb || value from sched_settings where key = 'call_list' $$;
revoke all on function public.call_list_cfg() from public, anon, authenticated;

-- 'all' = every rep's list, 'own' = a rep's own list, null = not for this login (or not turned on yet).
create or replace function public.call_list_access() returns text language sql stable security definer set search_path = public as $$
  select case when p.role not in ('admin','manager','rep') or p.active is false then null
              when not coalesce((call_list_cfg()->>'on')::boolean, false) and not coalesce(call_list_cfg()->'preview' ? lower(p.email), false) then null
              when p.role in ('admin','manager') then 'all' else 'own' end
    from profiles p where p.id = auth.uid() $$;
revoke all on function public.call_list_access() from public, anon;
grant execute on function public.call_list_access() to authenticated;

-- One row per customer with an open proposal. Several proposals or options for one customer count once, at the largest amount.
create or replace view public.call_list_customers with (security_invoker = true) as
  with o as (
    -- open ones, plus those ArcSite expired or the 90-day rule dropped though nobody said no, plus those a rep marked lost there
    select x.source, x.external_id, x.customer, x.address, regexp_replace(x.rep, ' \(you\)$', '') as rep, x.amount, x.work_summary, x.url, x.status,
           lower(btrim(split_part(x.address, ',', 1))) as street, lower(btrim(split_part(x.address, ',', 2))) as town, nullif(x.fr,'') as fr0,
           coalesce((ap.raw->>'last_sent_at')::timestamptz, sl.first_sent_at, x.sent_at::timestamp at time zone 'America/New_York') as sent_at,
           coalesce(nullif(x.phone,''), nullif(pj.phone,''), nullif(sl.phone,'')) as phone, coalesce(nullif(x.email,''), nullif(pj.email,''), nullif(sl.email,'')) as email,
           case when ap.status = 'LOST' or (x.source = 'smarterlaunch' and x.status = 'lost') then coalesce((ap.raw->>'lost_at')::timestamptz, sl.updated_at, x.last_seen) end as lost_at,
           nullif(btrim(ap.raw->>'close_note'),'') as note
      from (select source, external_id, customer, address, rep, amount, sent_at, status, url, fr_customer_id as fr, phone, email, work_summary, null::timestamptz as last_seen from outside_proposals where sent_at is not null
            union all select h.source, h.external_id, h.customer, h.address, h.rep, h.amount, h.sent_at, h.status, h.url, h.fr_customer_id, null, null, null, h.last_seen from outside_proposals_history h
             where h.source in ('arcsite','smarterlaunch') and h.status in ('expired','stale','lost') and h.sent_at > current_date - 366 and h.amount > 0
               and not exists (select 1 from outside_proposals op where op.source = h.source and op.external_id = h.external_id)) x
      left join arcsite_proposals ap on x.source = 'arcsite' and ap.proposal_id = x.external_id left join arcsite_projects pj on pj.id = ap.project_id
      left join sl_proposals sl on x.source = 'smarterlaunch' and sl.uuid = x.external_id
     where x.customer !~* '\mtest\M'),
  o1 as (select *, coalesce(fr0, max(fr0) over (partition by street, town)) as fr from o where status <> 'lost' or lost_at is not null), -- ArcSite VOID is not a lost customer
  -- sold since: another option or proposal won at the home, or FieldRoutes shows most of the amount sold
  won as (select lower(btrim(split_part(address, ',', 1))) as street, lower(btrim(split_part(address, ',', 2))) as town, fr_customer_id as fr, sent_at from outside_proposals_history where status in ('won','other_option_won')),
  outs as (select *, case when lost_at is not null then coalesce(note, 'Marked lost in ' || case source when 'arcsite' then 'ArcSite' else 'SmarterLaunch' end) end as lost_reason,
                  status <> 'sent' and lost_at is null and sent_at < least(now() - interval '90 days', (call_list_cfg()#>>'{pool,old_before}')::date::timestamp at time zone 'America/New_York') as aged
      from o1 where coalesce(call_list_cfg()->'still_open' ? external_id, false) or (not exists (select 1 from won w where w.street = o1.street and w.town = o1.town and w.sent_at >= o1.sent_at::date - 60)
        and not exists (select 1 from won w where w.fr = o1.fr and w.sent_at >= o1.sent_at::date - 60)
        and not exists (select 1 from sales_subs b where b.customer_id = o1.fr and b.date_added >= o1.sent_at::date and b.value >= 0.6 * o1.amount))),
  p0 as (
    select coalesce(nullif(c.fr_customer_id,''), lower(btrim(c.address)), p.id::text) as key, nullif(c.fr_customer_id,'') as customer_id,
           btrim(concat_ws(' ', c.first_name, c.last_name)) as customer, c.address, c.city, r.full_name as rep, p.total as amount, p.sent_at,
           'app' as source, null::text as work, null::text as url, nullif(c.phone,'') as phone, nullif(c.email,'') as email,
           p.last_viewed_at, p.follow_up_on, p.follow_up_note, p.follow_up_set_at,
           case when p.status = 'lost' then coalesce(p.lost_at, p.sent_at) end as lost_at, p.lost_reason, false as kept, false as aged
      from proposals p join customers c on c.id = p.customer_id left join profiles r on r.id = p.rep_id
     where p.status in ('sent','viewed','lost') and p.voided_at is null and p.sent_at is not null
       -- they signed something since: not lost
       and (p.status <> 'lost' or not exists (select 1 from proposals w where w.customer_id = p.customer_id and w.status = 'signed' and w.voided_at is null))
    union all
    select coalesce(fr, lower(btrim(address)), source || ':' || external_id), fr, customer, address, nullif(initcap(town),''), rep, amount, sent_at, source, nullif(concat_ws('. ', nullif(call_list_cfg()->'still_open'->>external_id,''), nullif(work_summary,'')),''), url, phone, email,
           null, null, null, null, lost_at, lost_reason, false, aged from outs
    union all
    select s.key, s.kept->>'customer_id', s.kept->>'customer', s.kept->>'address', s.kept->>'city', s.kept->>'rep', (s.kept->>'amount')::numeric, (s.kept->>'sent_at')::timestamptz,
           s.kept->>'source', s.kept->>'work', s.kept->>'url', s.kept->>'phone', s.kept->>'email', null, null, null, null, s.lost_at, s.lost_reason, true, false
      from call_list_state s where s.kept is not null and s.state <> 'signed'
       and not exists (select 1 from outside_proposals_history h where lower(btrim(h.address)) = lower(btrim(s.kept->>'address')) and h.status in ('won','other_option_won') and h.sent_at >= (s.kept->>'sent_at')::timestamptz::date - 30)
       and not exists (select 1 from proposals w join customers wc on wc.id = w.customer_id where w.status = 'signed' and w.voided_at is null and w.signed_at >= s.lost_at
         and coalesce(nullif(wc.fr_customer_id,''), lower(btrim(wc.address))) = s.key)),
  -- open proposals win over lost ones, and a live copy over a kept one
  p1 as (select *, bool_and(lost_at is not null) over (partition by key) as all_lost, bool_and(kept) over (partition by key) as all_kept,
            bool_and(aged or lost_at is not null) over (partition by key) as none_fresh from p0),
  p as (select * from p1 where (all_kept or not kept) and (all_lost or all_kept or lost_at is null) and (none_fresh or not aged))
  select p.key, max(p.customer_id) as customer_id,
         (array_agg(p.customer order by p.amount desc nulls last))[1] as customer,
         (array_agg(p.address order by p.amount desc nulls last))[1] as address,
         coalesce(max(p.city), max(sc.city)) as city,
         (array_agg(p.rep order by p.sent_at desc))[1] as rep,
         max(p.amount) as amount, count(*)::int as proposals, max(p.sent_at) as sent_at,
         array_agg(distinct p.source) as sources,
         (array_agg(p.work order by p.amount desc nulls last) filter (where p.work is not null))[1] as work,
         (array_agg(p.url order by p.amount desc nulls last) filter (where p.url is not null))[1] as url,
         coalesce(max(p.phone), max(nullif(sc.phone,''))) as phone, coalesce(max(p.email), max(nullif(sc.email,''))) as email,
         max(p.last_viewed_at) as last_viewed_at,
         (array_agg(p.follow_up_on order by p.follow_up_set_at desc nulls last) filter (where p.follow_up_on is not null))[1] as follow_up_on,
         (array_agg(p.follow_up_note order by p.follow_up_set_at desc nulls last) filter (where p.follow_up_on is not null))[1] as follow_up_note,
         max(p.follow_up_set_at) filter (where p.follow_up_on is not null) as follow_up_set_at,
         case when bool_and(p.lost_at is not null) then max(p.lost_at) end as lost_at,
         (array_agg(p.lost_reason order by p.lost_at desc nulls last) filter (where p.lost_at is not null))[1] as lost_reason,
         bool_or(p.aged) as aged
    from p left join sched_customers sc on sc.customer_id = p.customer_id
   group by p.key;
revoke all on public.call_list_customers from anon, authenticated;

-- The sync looks for calls, texts, emails and notes for these people too. Our own addresses are left out.
create or replace function public.new_lead_contacts() returns table (customer_id text, phone text, email text)
language sql stable security definer set search_path = public as $$
  select customer_id, phone, email from new_lead_base
  union
  -- a customer with no FieldRoutes number goes by address, so their Podium calls are found too
  select coalesce(customer_id, key), phone, case when email ilike '%@talenttermite.com' then null else email end from call_list_customers
   where coalesce(customer_id, key) not in (select customer_id from new_lead_base) $$;
revoke all on function public.new_lead_contacts() from public, anon, authenticated;
grant execute on function public.new_lead_contacts() to service_role;

-- Customers a rep took from the win-back pool. A claim ends if nobody calls from Podium (or logs a cell call) within hold_days.
create or replace function public.call_list_claimed(p_now timestamptz default now()) returns table (key text, rep text, claimed_at timestamptz, called boolean, bonus boolean)
language sql stable security definer set search_path = public as $$
  select z.key, z.rep, z.claimed_at, z.called, z.won_from is distinct from z.rep from (select s.key, s.rep, s.claimed_at, s.won_from, x.until,
      exists (select 1 from lead_touches lt where lt.customer_id = s.key and lt.kind = 'call' and lt.source = 'podium' and not lt.auto and lt.at between s.claimed_at and least(p_now, x.until)
                and (lt.who = s.rep or (lt.who is null and lt.direction = 'out')))
      or exists (select 1 from call_list_log l where l.key = s.key and l.cell and l.at between s.claimed_at and least(p_now, x.until)) as called
    from call_list_state s cross join lateral (select ((s.claimed_at at time zone 'America/New_York')::date + (call_list_cfg()#>>'{pool,hold_days}')::int + 1)::timestamp at time zone 'America/New_York' as until) x where s.state = 'open' and s.claimed_at is not null) z
   where called or p_now < until $$;
revoke all on function public.call_list_claimed(timestamptz) from public, anon, authenticated;

-- Where every customer stands today. bucket: due (needs a call), checking (rep says called, Podium not read yet), done (called today), later (a date, a visit, or tried in the last
-- day or so), closed (lost or signed).
create or replace function public.call_list_standing(p_now timestamptz default now()) returns table (
  key text, customer_id text, customer text, address text, city text, rep text, amount numeric, proposals int, sent_at timestamptz, sources text[],
  work text, url text, phone text, email text, bucket text, reason text, why text, days int, calls int, texts int, emails int, last_try timestamptz,
  last_talk timestamptz, talked_today boolean, callback_on date, callback_note text, stop_texts boolean, bad_note text, top boolean, state text,
  lost_reason text, state_at timestamptz, visit_day date, claim text, needs_date boolean, can_date boolean,
  alert text, deadline date, pool boolean, lost_on date, claimed boolean, tried text[], sort int,
  bonus boolean, kind text, chance int, rank text, rank_why text,
  auto_at timestamptz, auto_who text, auto_month int,
  big boolean, ai_busy boolean, ai_reply boolean, other_who text, other_at timestamptz, other_kind text)
language sql stable security definer set search_path = public as $$
  with cfg as (select (v->>'talk_seconds')::int talk, (v->>'too_old_days')::int old, (v->>'rest_days')::int rest, (v->>'fresh_days')::int fresh, (v#>>'{pool,wait_days}')::int wait_days, (v#>>'{pool,hold_days}')::int hold_days,
                      (v#>>'{pool,open_idle_days}')::int idle_days, (v#>>'{pool,missed_days}')::int missed_days, (v#>>'{alerts,start}')::date start, v#>'{pool,rank}' w, v->'reps' reps, make_interval(mins => (v->>'confirm_minutes')::int) confirm,
                      (v->>'own_days')::int own_days, coalesce((v#>>'{older,keep_waiting}')::boolean, false) keep_waiting, v#>>'{big,who}' big_who, (v#>>'{big,min}')::numeric big_min, v#>>'{ai,who}' ai_who, (v#>>'{ai,busy_days}')::int ai_busy_days, (v#>>'{ai,reply_days}')::int ai_reply_days,
                      (p_now at time zone 'America/New_York')::date today from (select call_list_cfg() v) z),
  c as (select b.aged, greatest(s.kept_at, s.top_at) as kept_at, coalesce(k.bonus, false) as bonus, b.key, b.customer_id, b.customer, b.address, b.city, b.rep, b.amount, b.proposals, b.sent_at, b.sources, b.work, b.url, b.phone, b.email,
               b.last_viewed_at, b.follow_up_on, b.follow_up_note, b.follow_up_set_at,
               case when s.claimed_at is not null and s.state = 'open' and k.key is null then s.won_from else s.rep end as moved_to, s.top_at,
               coalesce(s.lost_reason, b.lost_reason) as lost_reason, s.state_at, (coalesce(s.lost_at, b.lost_at) at time zone 'America/New_York')::date as lost_on,
               k.claimed_at, k.called, s.tried_by, s.callback_on s_on, s.callback_note s_note, s.callback_set_at s_at, s.callback_claim s_claim, s.callback_prev s_prev,
               case when s.state in ('lost','signed') and s.state_at >= b.sent_at then s.state
                    when s.state = 'open' and s.claim_kind = 'lost' and s.claimed_at >= b.sent_at and k.key is null then 'lost' -- taken, never called: back to the pool
                    when b.lost_at is not null and coalesce(s.state_at < b.lost_at, true) then 'lost' else 'open' end as st
          from call_list_customers b left join call_list_state s using (key) left join call_list_claimed(p_now) k using (key)),
  -- a person at Talent reached out, or picked up when they called
  t as (select c.key, lt.at, lt.kind, lt.direction, lt.flag, lt.detail, lt.seconds,
               (not lt.auto and (lt.direction = 'out' or (lt.kind = 'call' and lt.who is not null and lt.flag is null))) as person, lt.auto, lt.who
          from c join lead_touches lt on lt.customer_id = coalesce(c.customer_id, c.key) where lt.at <= p_now
            and (lt.kind <> 'call' or lt.source = 'podium') -- a call someone only says they made does not count
            -- the email that carried the proposal is not a follow-up
            and not (lt.kind = 'email' and lt.direction = 'out' and lt.at between c.sent_at - interval '10 minutes' and c.sent_at + interval '10 minutes')
        union all select l.key, l.at, 'call', 'out', l.result, null, null, true, false, l.rep from call_list_log l where l.cell and l.at <= p_now),
  a as (select t.key,
           max(at) filter (where person and kind = 'call') as last_try,
           max(at) filter (where person and kind = 'call' and (flag = 'talked' or seconds >= cfg.talk)) as last_talk,
           max(at) filter (where person) as last_person,
           max(at) filter (where direction = 'in' and not person and not auto and flag is distinct from 'stop' and detail is distinct from 'thanks') as last_in,
           (array_agg(case when kind = 'call' then case when flag = 'voicemail' then 'Left us a voicemail' else 'Called us, nobody picked up' end
                           when kind = 'text' then 'Texted back' else 'Emailed back' end order by at desc)
              filter (where direction = 'in' and not person and not auto and flag is distinct from 'stop' and detail is distinct from 'thanks'))[1] as in_text,
           count(distinct (at at time zone 'America/New_York')::date) filter (where person and kind = 'call')::int as calls,
           count(distinct (at at time zone 'America/New_York')::date) filter (where person and kind = 'text')::int as texts,
           count(distinct (at at time zone 'America/New_York')::date) filter (where person and kind = 'email')::int as emails,
           bool_or(coalesce(flag = 'stop', false)) as stop_texts,
           max((at at time zone 'America/New_York')::date) filter (where person and kind = 'call' and who is distinct from cfg.big_who) as own_day, -- the second caller's calls are not the rep's work
           max(at) filter (where who = cfg.ai_who and kind = 'text' and direction = 'out') as ai_at,
           -- texts Podium sent by itself (Barnett's automations), so a rep knows before calling
           max(at) filter (where auto and kind = 'text' and direction = 'out') as auto_at,
           (array_agg(who order by at desc) filter (where auto and kind = 'text' and direction = 'out'))[1] as auto_who,
           count(*) filter (where auto and kind = 'text' and direction = 'out' and at > p_now - interval '30 days')::int as auto_month,
           (array_agg(detail order by at desc) filter (where flag = 'bad'))[1] as bad_note
         from t cross join cfg group by t.key),
  -- did they answer Talent AI? The words are not stored, so it can also be a no
  ar as (select distinct a.key from a join t using (key) cross join cfg where t.who = cfg.ai_who and t.kind = 'text' and t.direction = 'out' and t.at < a.last_in and t.at > a.last_in - make_interval(days => cfg.ai_reply_days)),
  -- the last call or text by someone other than their rep
  ot as (select distinct on (c.key) c.key, t.who as other_who, t.at as other_at, t.kind as other_kind from c join t using (key)
          where t.person and t.direction = 'out' and t.kind in ('call','text') and t.who is not null and t.who is distinct from coalesce(c.moved_to, c.rep) order by c.key, t.at desc),
  -- their own rep's last call: someone else calling an older one doesn't put it back on the rep's list
  ow as (select c.key, max(t.at) as own_try from c join t using (key) where t.person and t.kind = 'call' and coalesce(t.who, c.moved_to, c.rep) is not distinct from coalesce(c.moved_to, c.rep) group by c.key),
  -- a rep said they called today: 'checking' until Podium has been read confirm_minutes later, then 'missing' if no call showed up
  cl as (select l.key, max(l.at) as claim_at, not exists (select 1 from lead_touch_sync y where y.source = 'podium_calls' and y.ok_at >= max(l.at) + max(cfg.confirm)) as pending from call_list_log l cross join cfg
          where not l.cell and l.at <= p_now and (l.at at time zone 'America/New_York')::date = cfg.today group by l.key),
  -- last_seen = the last time we called or they reached us; a date only counts on the back of that, so nobody can push a date along without calling
  h as (select c.key, greatest(a.last_try, a.last_in) as last_seen, (greatest(a.last_try, a.last_in) at time zone 'America/New_York')::date as seen_day from c left join a using (key)),
  -- newest of: the date set here, the date set on the app proposal, a "call again in January" note in FieldRoutes
  cb as (select distinct on (key) key, on_day, note from (
           select key, s_on as on_day, s_note as note, s_at as set_at from c join h using (key) left join cl using (key)
             where s_on is not null and (not s_claim or seen_day >= (s_at at time zone 'America/New_York')::date or coalesce(cl.pending, false))
           union all select key, s_prev, null, s_at - interval '1 second' from c where s_claim and s_prev is not null
           union all select key, follow_up_on, follow_up_note, coalesce(follow_up_set_at, sent_at) from c join h using (key) cross join cfg
             where follow_up_on is not null and (follow_up_set_at is null or follow_up_set_at < sent_at + interval '1 day' or seen_day >= (follow_up_set_at at time zone 'America/New_York')::date - cfg.rest)
           union all select c.key, n.call_on, n.detail, n.at from c join callback_notes n on n.customer_id = c.customer_id
             where n.call_on is not null and n.at >= c.sent_at - interval '1 day' and n.at <= p_now) z order by key, set_at desc),
  v as (select c.key, min(s.day) as visit_day from c join sales_appts s on s.customer_id = c.customer_id cross join cfg
          where s.status = 0 and s.day >= cfg.today group by c.key),
  j as (select c.*, cfg.*, a.last_try, a.last_talk, a.last_in, a.in_text, a.calls, a.texts, a.emails, a.stop_texts, a.bad_note, a.auto_at, a.auto_who, a.auto_month, a.own_day, a.ai_at, ar.key is not null as ai_answer, ow.own_try, ot.other_who, ot.other_at, ot.other_kind, h.last_seen, h.seen_day, cl.claim_at, cl.pending, cb.on_day, cb.note as cb_note, v.visit_day,
               cfg.today - (greatest(c.sent_at, a.last_talk) at time zone 'America/New_York')::date as days,
               (a.last_try at time zone 'America/New_York')::date as try_day,
               cfg.today - (greatest(c.sent_at, a.last_try) at time zone 'America/New_York')::date as idle,
               coalesce(a.last_in > coalesce(a.last_person, '-infinity') and a.last_in > c.sent_at, false) as waiting
          from c cross join cfg left join a using (key) left join ar using (key) left join ot using (key) left join ow using (key) join h using (key) left join cl using (key) left join cb using (key) left join v using (key)),
  -- open to every rep? Not when a visit is booked, a later date is set, someone called today or the customer is waiting for an answer from this week
  f0 as (select j.*, st = 'open' and today - (sent_at at time zone 'America/New_York')::date > own_days and amount >= big_min and phone is not null as big,
           waiting and ai_answer as ai_reply, coalesce(ai_at > sent_at and ai_at > p_now - make_interval(days => ai_busy_days), false) as ai_busy,
           coalesce(reps ? coalesce(moved_to, rep), false) as has_rep, -- someone who left can't get the first turn
           today - (sent_at at time zone 'America/New_York')::date as age, (lost_reason is not null and st = 'lost' and lost_reason ~*
             '(not to|don.?t|do not|never|stop|quit) (contact|call|text|email)|no (more )?contact|\msold\M|already (had|has|have|got|did|done)|work (was |is )?done|passed away|deceased')
             or coalesce(stop_texts,false) or coalesce(bad_note,'') ~* 'wrong number|(do not|don.?t) (call|contact)|spam|scam|service area' as keep_out,
           on_day is not null and coalesce(try_day < on_day, true) as uncalled,
           today - (greatest(own_try, kept_at) at time zone 'America/New_York')::date as quiet from j),
  f as (select f0.*, case
           when st = 'lost' then case when lost_on + wait_days <= today then 'lost' end
           when st <> 'open' or (claimed_at is not null and not called) or visit_day is not null or on_day >= today or try_day = today or coalesce(pending, false)
             or (waiting and last_in > p_now - make_interval(days => missed_days)) then null
           when age <= own_days then null -- a rep's own list goes back this far; older ones are for everyone (Nathan 2026-12-31)
           -- they wrote or called and nobody answered: their own rep gets idle_days from launch, or from the last call, first
           when has_rep and keep_waiting and waiting and (start is null or today - greatest(start, (greatest(own_try, kept_at) at time zone 'America/New_York')::date) < idle_days) then null
           when uncalled and today - greatest(on_day, start, (kept_at at time zone 'America/New_York')::date) < missed_days then null
           when coalesce(quiet >= idle_days, true) then case when (own_try at time zone 'America/New_York')::date >= start then 'idle' else 'old' end
           when uncalled and start is not null then 'missed' end as kind from f0),
  k0 as (select f.*,
           case when kind is null then null when coalesce(lost_reason,'') ~* 'price|cost|expens|afford|budget|money|financ|cheap|timing|right now|later|next year|spring' then 'price_timing'
                when lost_reason ~* 'else|another|competitor|other company' then 'someone_else' when coalesce(lost_reason,'') ~* 'not to do|not doing|not interested' or bad_note ~* 'not interested' then 'not_doing' end as lost_cat from f),
  k as (select k0.*,
         case when kind is null then null else greatest(5, least(90, (w->>'base')::int
             + case when age <= 45 then (w->>'fresh')::int when age <= 90 then (w->>'recent')::int when age > 180 then (w->>'old')::int else 0 end
             + case when last_in > sent_at then (w->>'replied')::int when last_viewed_at is not null then (w->>'opened')::int else 0 end
             + case when last_talk > sent_at then (w->>'talked')::int else 0 end
             + coalesce((w->>lost_cat)::int, 0)
             + case when coalesce(last_in, last_talk) > sent_at or last_viewed_at is not null then 0 else (w->>'silent')::int end)) end as chance,
         case when st <> 'open' or (claimed_at is not null and not called) or visit_day is not null or on_day >= today or try_day = today then null
              when on_day is not null and coalesce(try_day < on_day, true) then 'date'
              when idle > old then 'no_call' end as alert0,
         case
           when st <> 'open' then st
           when kind is not null and (kind = 'old' or not keep_out) then 'free'
           when waiting then 'waiting'
           when own_day = today then 'done'
           when try_day = today then 'resting' -- the second caller reached them today
           when claim_at is not null and pending then 'checking'
           when claimed_at is not null and not called then 'claimed'
           when visit_day is not null then 'visit'
           when on_day > today then 'date_later'
           when on_day is not null and coalesce(try_day < on_day, true) then 'date'
           when top_at is not null and coalesce(last_try < top_at, true) then 'top'
           when try_day is not null and today - try_day < rest then 'resting'
           when days > old then 'old'
           when last_viewed_at > p_now - interval '3 days' and coalesce(last_viewed_at > last_try, true) then 'opened'
           when days >= fresh then 'open'
           else 'new' end as r from k0)
  select k.key, k.customer_id, k.customer, k.address, k.city, coalesce(k.moved_to, k.rep), k.amount, k.proposals, k.sent_at, k.sources, k.work, k.url, k.phone, k.email,
         case when r in ('lost','signed','free') then 'closed' when r = 'done' then 'done' when r = 'checking' then 'checking' when r in ('visit','date_later','resting','new') then 'later' else 'due' end,
         r,
         case r when 'waiting' then case when ai_reply then 'Answered ' || ai_who || ' ' || to_char(last_in at time zone 'America/New_York', 'FMMon FMDD') else in_text end when 'date' then case when on_day = today then 'Follow up today' else 'Follow-up was due ' || to_char(on_day, 'FMMon FMDD') end
           when 'claimed' then case when bonus then 'Win back: call by ' else 'Call by ' end || to_char((claimed_at at time zone 'America/New_York')::date + hold_days, 'FMMon FMDD') when 'checking' then 'Looking for your call in Podium' when 'date_later' then 'Follow up ' || to_char(on_day, 'FMMon FMDD') when 'top' then 'Moved to the top for you'
           when 'opened' then 'Opened the proposal ' || to_char(last_viewed_at at time zone 'America/New_York', 'FMMon FMDD')
           when 'visit' then 'Visit booked ' || to_char(visit_day, 'FMMon FMDD') when 'resting' then case when own_day is distinct from try_day then split_part(big_who, ' ', 1) || ' called ' else 'Tried ' end || to_char(try_day, 'FMMon FMDD')
           when 'done' then case when (last_talk at time zone 'America/New_York')::date = today then 'Talked today' else 'Tried today' end
           when 'free' then case kind when 'missed' then 'Follow-up date missed, open to everyone' when 'idle' then 'No Podium call in ' || idle_days || ' days, open to everyone' else 'Older proposal, open to everyone' end
           when 'lost' then 'Lost' when 'signed' then 'Signed' when 'new' then 'Just sent'
           else days || ' days without a conversation' end,
         days, coalesce(calls,0), coalesce(texts,0), coalesce(emails,0), last_try, last_talk, coalesce((last_talk at time zone 'America/New_York')::date = today, false),
         on_day, cb_note, coalesce(stop_texts,false), bad_note, r = 'top', case when r = 'free' then 'free' else st end, lost_reason, state_at, visit_day,
         case when claim_at is null or r in ('done','lost','signed','free') then null when r = 'checking' then 'checking' else 'missing' end,
         r in ('done','checking','resting') and (r = 'checking' or coalesce(today - own_day < rest, false)) and visit_day is null and coalesce(on_day <= today, true),
         coalesce(seen_day >= today - rest and (s_at is null or last_seen > s_at or ((s_at at time zone 'America/New_York')::date = today and (not s_claim or seen_day = today))), false),
         case when r <> 'free' then alert0 end, case when r <> 'free' then case alert0 when 'date' then on_day + 1 when 'no_call' then today - idle + old + 1 end end,
         kind is not null and not keep_out,
         lost_on, claimed_at is not null, array_remove(case when st = 'lost' then coalesce(tried_by,'{}') || coalesce(moved_to, rep) else coalesce(tried_by,'{}') end, null), -- their own rep may keep one that only sat too long
         -- 3 also takes customers about to reach the limit, so a backlog never makes new ones late
         case when r = 'waiting' then 0 when r in ('date','claimed') then 1 when r = 'top' then 2 when r = 'opened' or (big and r = 'old') or (r in ('old','open') and idle between old - 3 and old) then 3 when r = 'old' then 4 else 5 end,
         bonus, kind, chance, case when chance >= (w->>'hot')::int then 'Hot' when chance >= (w->>'warm')::int then 'Warm' when kind is not null then 'Long shot' end,
         case when kind is not null then concat_ws(', ', case when last_in > sent_at then 'replied ' || to_char(last_in at time zone 'America/New_York', 'FMMon FMDD')
             when last_talk > sent_at then 'talked ' || to_char(last_talk at time zone 'America/New_York', 'FMMon FMDD') when last_viewed_at is not null then 'opened it ' || to_char(last_viewed_at at time zone 'America/New_York', 'FMMon FMDD')
             else 'no reply seen' end, case lost_cat when 'price_timing' then 'lost on price or timing' when 'someone_else' then 'went with someone else' when 'not_doing' then 'said no to the work' end, 'sent ' || age || ' days ago') end,
         auto_at, auto_who, coalesce(auto_month, 0), big, ai_busy, ai_reply, other_who, other_at, other_kind
    from k $$;
revoke all on function public.call_list_standing(timestamptz) from public, anon, authenticated;

-- Writes today's points. Runs every 10 minutes and whenever the list opens; running it twice changes nothing.
-- A conversation = a Podium call of talk_seconds or more by a person. A visit = a new sales appointment in FieldRoutes.
create or replace function public.call_list_tally(p_now timestamptz default now()) returns void
language plpgsql security definer set search_path = public as $$
declare cfg jsonb := call_list_cfg(); d date := (p_now at time zone 'America/New_York')::date;
begin
  if not coalesce((cfg->>'on')::boolean, false) then return; end if;
  insert into call_list_points (rep, day, kind, key, points)
    select distinct on (c.key, x.day) lt.who, x.day, 'talk', c.key, (cfg#>>'{points,talk}')::int * case when k.bonus and k.rep = lt.who and lt.at >= k.claimed_at then (cfg#>>'{pool,times}')::int else 1 end
      from call_list_customers c join lead_touches lt on lt.customer_id = coalesce(c.customer_id, c.key) left join call_list_claimed(p_now) k on k.key = c.key
      cross join lateral (select (lt.at at time zone 'America/New_York')::date as day) x
     where lt.kind = 'call' and lt.source = 'podium' and not lt.auto and lt.flag is null and lt.seconds >= (cfg->>'talk_seconds')::int
       and x.day between d - 1 and d and lt.at <= p_now and cfg->'reps' ? lt.who
     order by c.key, x.day, lt.at
  on conflict do nothing;
  insert into call_list_points (rep, day, kind, key, points)
    select distinct on (c.key, x.day) w.rep, x.day, 'visit', c.key, (cfg#>>'{points,visit}')::int * case when k.bonus and a.date_added at time zone 'America/Los_Angeles' >= k.claimed_at then (cfg#>>'{pool,times}')::int else 1 end
      from call_list_customers c left join call_list_state s using (key) left join call_list_claimed(p_now) k using (key)
      cross join lateral (select coalesce(case when s.claimed_at is not null and k.key is null then s.won_from else s.rep end, c.rep) as rep) w -- a lapsed win-back is the first rep's again
      join sales_appts sa on sa.customer_id = c.customer_id and sa.status = 0
      join sched_appts a on a.appointment_id = sa.appointment_id
      cross join lateral (select ((a.date_added at time zone 'America/Los_Angeles') at time zone 'America/New_York')::date as day) x
     where x.day between d - 1 and d and a.date_added at time zone 'America/Los_Angeles' > c.sent_at and cfg->'reps' ? w.rep
     order by c.key, x.day
  on conflict do nothing;
  insert into call_list_points (rep, day, kind, key, points)
    -- a customer won back counts for the rep who won them back, whoever wrote the proposal
    select coalesce(k.rep, r.full_name), (p.signed_at at time zone 'America/New_York')::date, 'signed', coalesce(nullif(c.fr_customer_id,''), lower(btrim(c.address)), p.id::text),
           (cfg#>>'{points,signed}')::int * case when k.bonus then (cfg#>>'{pool,times}')::int else 1 end
      from proposals p join customers c on c.id = p.customer_id join profiles r on r.id = p.rep_id
      left join call_list_claimed(p_now) k on k.key = coalesce(nullif(c.fr_customer_id,''), lower(btrim(c.address)), p.id::text) and k.called and k.claimed_at <= p.signed_at
     where p.status = 'signed' and (p.signed_at at time zone 'America/New_York')::date between d - 1 and d and cfg->'reps' ? coalesce(k.rep, r.full_name)
  on conflict do nothing;
end $$;
revoke all on function public.call_list_tally(timestamptz) from public, anon, authenticated;

-- Cell phone calls a rep has logged since Monday.
create or replace function public.call_list_cells(p_rep text, p_now timestamptz default now()) returns int language sql stable security definer set search_path = public as
$$ select count(*)::int from call_list_log where rep = p_rep and cell and at <= p_now and at >= date_trunc('week', p_now at time zone 'America/New_York') at time zone 'America/New_York' $$;
revoke all on function public.call_list_cells(text, timestamptz) from public, anon, authenticated;

-- Today's list for each rep: what was called today, then the first ones due, up to per_day.
create or replace function public.call_list(p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = public as $$
declare acc text := call_list_access(); me text; cfg jsonb := call_list_cfg(); d date := (p_now at time zone 'America/New_York')::date; wk date;
begin
  if acc is null then raise exception 'The call list is not turned on for this login.'; end if;
  if p_now > now() + interval '1 minute' then raise exception 'Bad time.'; end if;
  wk := date_trunc('week', d)::date;
  select full_name into me from profiles where id = auth.uid();
  perform call_list_tally(p_now);
  return (
    with s as (select * from call_list_standing(p_now)),
    n as (select rep, count(*) filter (where bucket = 'done') done, count(*) filter (where bucket = 'done' and talked_today) talks, count(*) filter (where bucket = 'due') due, count(*) filter (where bucket = 'checking') checking, count(*) filter (where needs_date) needs,
                 count(*) filter (where state = 'open') open, count(*) filter (where bucket = 'due' and days > (cfg->>'too_old_days')::int) old from s group by rep),
    q as (select s.*, row_number() over (partition by s.rep order by s.sort, case when s.sort = 0 then s.amount end desc nulls last, s.days desc, s.amount desc nulls last, s.key) pos from s where bucket = 'due'),
    o as (select s.*, case when s.bucket in ('done','checking') then true when s.bucket = 'due' then s.reason in ('date','claimed') or q.pos <= greatest(0, (cfg->>'per_day')::int - n.done - n.checking) else false end as today, q.pos
            from s left join q using (key) left join n on n.rep = s.rep)
    select jsonb_build_object('me', me, 'access', acc, 'today', d, 'per_day', (cfg->>'per_day')::int, 'too_old_days', (cfg->>'too_old_days')::int, 'points', cfg->'points',
      'talk_seconds', (cfg->>'talk_seconds')::int, 'cell_per_week', (cfg->>'cell_per_week')::int, 'pool_rules', cfg->'pool' || jsonb_build_object('own_days', cfg->'own_days'), 'ai_text_after', coalesce((cfg#>>'{ai,text_after}')::boolean, false), 'on', coalesce((cfg->>'on')::boolean, false),
      'sync', (select coalesce(jsonb_object_agg(source, jsonb_build_object('ok_at',ok_at,'error',error)),'{}') from lead_touch_sync),
      'reps', (select jsonb_agg(jsonb_build_object('rep', r.rep, 'done', coalesce(n.done,0), 'talks', coalesce(n.talks,0), 'due', coalesce(n.due,0), 'checking', coalesce(n.checking,0), 'needs_date', coalesce(n.needs,0), 'cells', call_list_cells(r.rep, p_now), 'open', coalesce(n.open,0), 'old', coalesce(n.old,0),
          'points', (select coalesce(sum(points),0) from call_list_points p where p.rep = r.rep and p.day between wk and d),
          'podium_talks', (select count(*) from call_list_points p where p.rep = r.rep and p.day = d and p.kind = 'talk'),
          'last_week', (select coalesce(sum(points),0) from call_list_points p where p.rep = r.rep and p.day between wk - 7 and wk - 1),
          'cards', (select coalesce(jsonb_agg(jsonb_build_array(c.rank, c.suit) order by c.drawn_at),'[]') from call_list_cards c where c.rep = r.rep and date_trunc('month', c.day) = date_trunc('month', d)),
          'drawn', (select coalesce(jsonb_agg(c.reason),'[]') from call_list_cards c where c.rep = r.rep and c.day = d)) order by r.i)
        from jsonb_array_elements_text(cfg->'reps') with ordinality r(rep, i) left join n on n.rep = r.rep),
      -- no phone or address until someone takes the customer
      'pool', (select coalesce(jsonb_agg(jsonb_build_object('key', s.key, 'customer', s.customer, 'city', s.city, 'amount', s.amount, 'work', s.work, 'rep', s.rep, 'lost_on', s.lost_on,
          'lost_reason', s.lost_reason, 'mine', me = any(s.tried), 'own', s.kind <> 'lost' and s.rep is not distinct from me, 'kind', s.kind, 'due', case when s.kind = 'missed' then s.callback_on end,
          'sent_on', (s.sent_at at time zone 'America/New_York')::date, 'rank', s.rank, 'chance', s.chance, 'why', s.rank_why, 'no_phone', s.phone is null, 'big', s.big, 'other_who', s.other_who, 'other_at', s.other_at, 'other_kind', s.other_kind, 'ai_busy', s.ai_busy, 'ai_reply', s.ai_reply) order by (s.big and coalesce((cfg#>>'{older,big_first}')::boolean, false)) desc, s.amount * s.chance desc nulls last, s.key), '[]') from s where s.pool),
      'customers', (select coalesce(jsonb_agg(to_jsonb(o) - 'pool' - 'lost_on' - 'tried' - 'sort' - 'kind' - 'chance' - 'rank' - 'rank_why' - 'top' - 'customer_id' - 'bad_note' - 'can_date' || jsonb_build_object('note', o.bad_note) order by o.pos nulls last, o.last_try desc), '[]')
        from o where o.state = 'open' and (acc = 'all' or o.rep = me))));
end $$;
revoke all on function public.call_list(timestamptz) from public, anon;
grant execute on function public.call_list(timestamptz) to authenticated;

-- The older big jobs, for the person who calls them along with the reps. Null for everyone else, and until the list is on.
create or replace function public.call_list_big() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare cfg jsonb := call_list_cfg(); me text; em text;
begin
  select full_name, lower(email) into me, em from profiles where id = auth.uid() and active is not false;
  if me is null or not (coalesce((cfg->>'on')::boolean, false) and me = cfg#>>'{big,who}' or coalesce(cfg->'preview' ? em, false)) then return null; end if;
  return (select jsonb_build_object('today', (now() at time zone 'America/New_York')::date, 'rest_days', (cfg->>'rest_days')::int, 'text_after', coalesce((cfg#>>'{ai,text_after}')::boolean, false), 'customers',
    coalesce(jsonb_agg(jsonb_build_object('key', s.key, 'customer', s.customer, 'address', s.address, 'city', s.city, 'rep', s.rep, 'amount', s.amount, 'work', s.work, 'url', s.url, 'phone', s.phone, 'sent_at', s.sent_at,
      'callback_on', s.callback_on, 'visit_day', s.visit_day, 'stop_texts', s.stop_texts, 'note', s.bad_note, 'ai_busy', s.ai_busy, 'ai_reply', s.ai_reply,
      'last_at', l.at, 'last_who', l.who, 'last_kind', l.kind) order by s.amount desc, s.key), '[]'))
    from call_list_standing() s left join lateral (select t.at, t.who, t.kind from lead_touches t where t.customer_id = coalesce(s.customer_id, s.key) and not t.auto and t.direction = 'out' and t.kind in ('call','text') and t.who is not null order by t.at desc limit 1) l on true
    where s.big and s.state in ('open','free')); -- still Corry's to call once it is open to every rep
end $$;
revoke all on function public.call_list_big() from public, anon;
grant execute on function public.call_list_big() to authenticated;

-- One customer's calls, texts, emails and notes, newest first.
create or replace function public.call_list_history(p_key text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare acc text := call_list_access(); me text; cid text; r text;
begin
  select full_name into me from profiles where id = auth.uid();
  select coalesce(s.customer_id, s.key), s.rep into cid, r from call_list_standing() s where s.key = p_key;
  if acc is null or (acc = 'own' and r is distinct from me) then raise exception 'That customer is not on your list.'; end if;
  return (select coalesce(jsonb_agg(to_jsonb(z) order by z.at desc), '[]') from (
    select id, at, kind, direction, who, auto, seconds, flag, detail, source from lead_touches where customer_id = cid and at > now() - interval '120 days'
    union all select id::text, at, 'call', 'out', rep, false, null, result, 'cell', 'app' from call_list_log where key = p_key and cell) z);
end $$;
revoke all on function public.call_list_history(text) from public, anon;
grant execute on function public.call_list_history(text) to authenticated;

-- One tap. talked and no_answer wait for Podium to show the call; talked_cell counts, up to cell_per_week. Then callback (p_day + p_note), lost (p_note), signed, reopen, claim (take from the win-back pool); managers and admins also: top, move (p_note = rep).
create or replace function public.call_list_act(p_key text, p_action text, p_day date default null, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare acc text := call_list_access(); me text; r text; st record; cfg jsonb := call_list_cfg(); d date := (now() at time zone 'America/New_York')::date;
begin
  if acc is not null and not coalesce((cfg->>'on')::boolean, false) then raise exception 'This is a preview. Nothing is saved until the call list is turned on.'; end if;
  select full_name into me from profiles where id = auth.uid();
  if p_action = 'claim' then
    insert into call_list_state (key) select key from call_list_customers where key = p_key on conflict do nothing;
    perform 1 from call_list_state where key = p_key for update; -- two reps tapping at once: the second waits here, then is refused
    perform pg_advisory_xact_lock(hashtext('call_list_claim:' || coalesce(me,'')));
  end if;
  select s.* into st from call_list_standing() s where s.key = p_key;
  if not found then raise exception 'That customer is not on the list anymore. Refresh.'; end if;
  r := st.rep;
  if p_action = 'claim' then
    if acc is null or not cfg->'reps' ? coalesce(me,'') then raise exception 'Only reps on the call list can take a customer.'; end if;
    if not st.pool then raise exception 'Someone already took that customer. Refresh.'; end if;
    if me = any(st.tried) then raise exception 'You already had this customer. It is another rep''s turn.'; end if;
    if (select count(*) from call_list_claimed() k where k.rep = me and not k.called) >= (cfg#>>'{pool,max_uncalled}')::int then raise exception 'Call the customers you already took first.'; end if;
    update call_list_state set state = 'open', state_at = now(), claimed_at = now(), won_from = r, claim_kind = st.kind, rep = me, tried_by = st.tried || me, top_at = null, lost_at = coalesce(lost_at, st.lost_on::timestamp at time zone 'America/New_York'),
      lost_reason = coalesce(lost_reason, st.lost_reason), callback_on = null, callback_note = null, callback_set_at = null, callback_claim = false, callback_prev = null, updated_by = auth.uid(), updated_at = now() where key = p_key;
    return;
  end if;
  if acc is null or (acc = 'own' and r is distinct from me) then raise exception 'That customer is not on your list.'; end if;
  if st.state = 'free' and p_action not in ('move','top') then raise exception 'That customer is open to every rep now. Take them from Older jobs first.'; end if;
  if st.state not in ('open','free') and p_action <> 'reopen' then raise exception 'That customer is already marked %.', st.state; end if;
  if p_action in ('top','move') and acc <> 'all' then raise exception 'Only managers can do that.'; end if;
  insert into call_list_state (key) values (p_key) on conflict do nothing;
  if p_action = 'talked_cell' then
    perform pg_advisory_xact_lock(hashtext('call_list_cell:' || me)); -- two quick taps cannot both pass
    if call_list_cells(me) >= (cfg->>'cell_per_week')::int then raise exception 'Your cell phone call for this week is used. Call from Podium so it counts.'; end if;
  end if;
  if p_action in ('talked','talked_cell','no_answer') then
    insert into call_list_log (key, rep, result, cell, made_by) values (p_key, me, case when p_action = 'no_answer' then 'no_answer' else 'talked' end, p_action = 'talked_cell', auth.uid());
  elsif p_action = 'callback' then
    if p_day is null or p_day <= d or p_day > d + 365 then raise exception 'Pick a date after today, within a year.'; end if;
    if p_day > d + (cfg->>'too_old_days')::int and nullif(btrim(p_note),'') is null then raise exception 'That is more than % days out. Say why.', cfg->>'too_old_days'; end if;
    if not st.can_date and st.claim is distinct from 'checking' then raise exception 'Call them from Podium first, then set the next date.'; end if;
    update call_list_state set callback_claim = not st.can_date,
      callback_prev = case when st.can_date then null when callback_claim and (callback_set_at at time zone 'America/New_York')::date = d then callback_prev else st.callback_on end where key = p_key;
    update call_list_state set callback_on = p_day, callback_note = left(nullif(btrim(p_note),''),300), callback_set_at = now() where key = p_key;
  elsif p_action = 'lost' then
    if nullif(btrim(p_note),'') is null then raise exception 'Say why it was lost.'; end if;
    update call_list_state set state = 'lost', state_at = now(), lost_at = now(), lost_reason = left(btrim(p_note),300), claimed_at = null, rep = r,
      tried_by = case when r is null or r = any(tried_by) then tried_by else tried_by || r end,
      kept = jsonb_build_object('customer_id', st.customer_id, 'customer', st.customer, 'address', st.address, 'city', st.city, 'rep', r, 'amount', st.amount, 'sent_at', st.sent_at,
        'source', st.sources[1], 'work', st.work, 'url', st.url, 'phone', st.phone, 'email', st.email) where key = p_key;
    update proposals p set status = 'lost', lost_at = now(), lost_reason = left(btrim(p_note),300) from customers c
      where c.id = p.customer_id and p.status in ('sent','viewed') and coalesce(nullif(c.fr_customer_id,''), lower(btrim(c.address)), p.id::text) = p_key;
  elsif p_action = 'signed' then
    -- App proposals are signed in the app; this is for ArcSite and SmarterLaunch, which drop signed ones off by themselves overnight.
    if exists (select 1 from call_list_customers where key = p_key and sources = array['app']) then raise exception 'Open the proposal to get it signed, or use Signed outside the app.'; end if;
    update call_list_state set state = 'signed', state_at = now() where key = p_key;
    if coalesce((cfg->>'on')::boolean, false) and cfg->'reps' ? r then
      insert into call_list_points (rep, day, kind, key, points) values (r, d, 'signed', p_key, (cfg#>>'{points,signed}')::int * case when st.bonus then (cfg#>>'{pool,times}')::int else 1 end) on conflict do nothing;
    end if;
  elsif p_action = 'reopen' then update call_list_state set state = 'open', state_at = now(), lost_reason = null, lost_at = null, claimed_at = null, kept_at = now() where key = p_key;
  elsif p_action = 'top' then update call_list_state set top_at = now() where key = p_key;
  elsif p_action = 'move' then
    if not cfg->'reps' ? coalesce(p_note,'') then raise exception 'Pick a rep.'; end if;
    update call_list_state set rep = p_note, claimed_at = null, kept_at = now() where key = p_key;
  else raise exception 'Unknown action.';
  end if;
  update call_list_state set updated_by = auth.uid(), updated_at = now() where key = p_key;
end $$;
revoke all on function public.call_list_act(text,text,date,text) from public, anon;
grant execute on function public.call_list_act(text,text,date,text) to authenticated;

-- Draw a card. The server checks it was earned and never deals the same card twice to one rep in a month.
create or replace function public.call_list_draw(p_reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare acc text := call_list_access(); me text; cfg jsonb := call_list_cfg(); d date := (now() at time zone 'America/New_York')::date; dn int; du int; ck int; nd int; tk int; x record;
begin
  select full_name into me from profiles where id = auth.uid();
  if acc is null or not coalesce((cfg->>'on')::boolean, false) or not cfg->'reps' ? me then raise exception 'Cards are for reps on the call list.'; end if;
  perform call_list_tally();
  select count(*) filter (where bucket = 'done'), count(*) filter (where bucket = 'due'), count(*) filter (where bucket = 'checking'), count(*) filter (where needs_date) into dn, du, ck, nd from call_list_standing() where rep = me;
  select count(*) into tk from call_list_points where rep = me and day = d and kind = 'talk';
  if p_reason = 'list' and (dn = 0 or (dn < (cfg->>'per_day')::int and du + ck > 0)) then raise exception '%', case when ck > 0 then 'Still looking for your last calls in Podium. Try again in a few minutes.' else 'Finish today''s list first.' end; end if;
  if p_reason = 'list' and nd > 0 then raise exception 'Set a follow-up date for everyone you called first.'; end if;
  if p_reason = 'talks' and tk < 2 then raise exception 'That takes two real conversations in Podium today.'; end if;
  if p_reason not in ('list','talks') then raise exception 'Unknown card.'; end if;
  select r.rank, s.suit into x from generate_series(2,14) r(rank) cross join generate_series(0,3) s(suit)
    where not exists (select 1 from call_list_cards c where c.rep = me and date_trunc('month', c.day) = date_trunc('month', d) and c.rank = r.rank and c.suit = s.suit) order by random() limit 1;
  insert into call_list_cards (rep, day, reason, rank, suit) values (me, d, p_reason, x.rank, x.suit) on conflict do nothing;
  return (select jsonb_build_array(rank, suit) from call_list_cards where rep = me and day = d and reason = p_reason);
end $$;
revoke all on function public.call_list_draw(text) from public, anon;
grant execute on function public.call_list_draw(text) to authenticated;

-- Everything the morning email to John needs. ready = Podium was read this morning. Customers already past a deadline before alerts
-- started are only counted. Read-only; the function call-list-alerts records what it sent.
create or replace function public.call_list_alert_rows(p_now timestamptz default now()) returns jsonb
language sql stable security definer set search_path = public as $$
  with x as (select (p_now at time zone 'America/New_York')::date as d, call_list_cfg() as cfg),
  s as (select s.*, exists (select 1 from call_list_alerts a where a.key = s.key and a.kind = s.alert and a.deadline = s.deadline) as told,
               s.deadline >= coalesce((x.cfg#>>'{alerts,start}')::date, x.d) as counts from call_list_standing(p_now) s cross join x where s.alert is not null)
  select jsonb_build_object('today', x.d, 'on', coalesce((x.cfg->>'on')::boolean, false), 'to', x.cfg#>'{alerts,to}', 'start', x.cfg#>>'{alerts,start}', 'too_old_days', (x.cfg->>'too_old_days')::int,
    'hour', extract(hour from p_now at time zone 'America/New_York'), 'minute', extract(minute from p_now at time zone 'America/New_York'),
    'ready', coalesce((select ok_at >= (x.d + time '06:30') at time zone 'America/New_York' from lead_touch_sync where source = 'podium_calls'), false),
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('key', key, 'kind', alert, 'deadline', deadline, 'rep', coalesce(rep,'No rep'), 'customer', customer, 'city', city, 'amount', amount,
        'phone', phone, 'follow_up', callback_on, 'last_call', (last_try at time zone 'America/New_York')::date, 'sent', (sent_at at time zone 'America/New_York')::date) order by amount desc nulls last), '[]') from s where counts and not told),
    'waiting', (select coalesce(jsonb_object_agg(rep, n), '{}') from (select coalesce(rep,'No rep') rep, count(*) n from s where counts and told group by 1) z),
    'backlog', (select coalesce(jsonb_object_agg(rep, n), '{}') from (select coalesce(rep,'No rep') rep, count(*) n from s where not counts group by 1) z)) from x $$;
revoke all on function public.call_list_alert_rows(timestamptz) from public, anon, authenticated;
grant execute on function public.call_list_alert_rows(timestamptz) to service_role;
