-- Suggested callback causes (Nathan 2026-12-15, overnight): Claude read the FieldRoutes notes on every completed return visit
-- from Sep 16 to Dec 15 2026 (186) and suggested a cause. Suggestions are kept apart from callback_tags on purpose:
-- only a person's tag counts (crew game callback penalty, Service tab charts). Ian accepts or changes each one.
-- service_view now also reaches back before the schedule copy (Nov 30) through gps_fr_appts, for callbacks and job counts.

create table if not exists public.callback_suggestions (
  appointment_id text primary key,
  cause text not null,
  confidence text not null check (confidence in ('high', 'med', 'low')),
  reason text,
  suggested_by text not null default 'Claude',
  suggested_at timestamptz not null default now()
);
alter table public.callback_suggestions enable row level security;
drop policy if exists callback_suggestions_read on public.callback_suggestions;
create policy callback_suggestions_read on public.callback_suggestions for select using (public.my_role() in ('admin', 'manager', 'office'));

create or replace function public.service_view(p_from date default null, p_to date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  today date := (now() at time zone 'America/New_York')::date;
  d1 date := coalesce(p_from, today - ((extract(isodow from today)::int) - 1));
  d2 date := least(coalesce(p_to, today), today);
  g jsonb := (select value from sched_settings where key = 'crew_game');
  sv jsonb := coalesce((select value from sched_settings where key = 'service_view'), '{}'::jsonb);
  mat_since date := greatest(d1, coalesce((sv->>'materials_since')::date, d1));
  admin boolean := public.my_role() = 'admin';
  tax numeric := coalesce((select material_tax_pct from cost_settings limit 1), 0) / 100;
  out jsonb;
begin
  if not public.is_service_manager() then raise exception 'The service view is for the service manager. Ask Nathan for access.'; end if;
  if d2 - d1 > 92 then d1 := d2 - 92; end if;

  with people as (
    select c.crew who, 'crew' kind, t.raven_id from sched_crews c
      join trucks t on t.active and (t.crew = c.crew or t.crew like c.crew || ' (%') where c.kind = 'crew'
    union all
    select c.tech_name, 'pest', t.raven_id from sched_crews c join trucks t on t.active and t.usual_driver = c.tech_name where c.kind = 'pest'),
  work as (
    select a.day, case when c.kind = 'crew' then c.crew else c.tech_name end who, c.kind, count(*) appts
    from sched_appts a join sched_crews c on c.tech_name = a.tech_name
    where c.kind in ('crew', 'pest') and a.status in (0, 1) and a.day between d1 and d2 and extract(isodow from a.day) < 6
    group by 1, 2, 3),
  firststop as (
    select p.who, s.day, s.arrive, s.depart
    from people p join lateral (
      select distinct on (x.day) x.day, x.arrive, x.depart from gps_stops x
      where x.raven_id = p.raven_id and x.day between d1 and d2 order by x.day, x.arrive) s on true),
  leaves as (
    select who, day, min(depart) left_at from firststop
    where (arrive at time zone 'America/New_York')::time < '04:00' and (depart at time zone 'America/New_York')::time < '13:00'
    group by 1, 2),
  arrive as (
    select w.day, w.who, min(j.arrive) first_arrive
    from work w join job_site_visits j on j.day = w.day and not coalesce(j.parked_overnight, false)
      and (j.crew = w.who or (w.kind = 'crew' and j.crew like w.who || ' (%'))
    group by 1, 2),
  gpsdays as (select distinct p.who, d.day from people p join gps_truck_days d on d.raven_id = p.raven_id and d.day between d1 and d2),
  doors as (
    select w.day, w.who, w.kind, w.appts,
      to_char(l.left_at at time zone 'America/New_York', 'HH24:MI') left_at,
      to_char(a.first_arrive at time zone 'America/New_York', 'HH24:MI') first_arrive,
      exists (select 1 from gpsdays x where x.who = w.who and x.day = w.day) has_gps
    from work w left join leaves l on l.who = w.who and l.day = w.day left join arrive a on a.who = w.who and a.day = w.day
    where w.who in (select who from people)),  -- leaves out people with no truck GPS (e.g. Ian's own visits)
  win as (
    select a.appointment_id, a.day, case when c.kind = 'crew' then c.crew else c.tech_name end who, c.kind, a.customer_name, a.address,
      a.start_time::time ws, case when a.end_time::time <= a.start_time::time then a.start_time::time + interval '1 hour' else a.end_time::time end we,
      (select min(j.arrive) from job_site_visits j where j.fr_appointment_id = a.appointment_id and not coalesce(j.parked_overnight, false)) arr
    from sched_appts a join sched_crews c on c.tech_name = a.tech_name
    where c.kind in ('crew', 'pest') and a.status = 1 and a.day between d1 and d2
      and a.end_time is not null and a.end_time <> '20:00:00' and a.start_time is not null
      and not (c.kind = 'crew' and a.start_time = '08:00:00')  -- crews' 8:00 starts are placeholders; the 8:30 first-job rule covers them
      and (c.kind = 'pest' or c.crew in (select who from people))),
  winx as (
    select w.*, round(extract(epoch from ((w.arr at time zone 'America/New_York')::time - w.we)) / 60) late_min from win w where w.arr is not null),
  cbsrc as (
    select l.appointment_id, l.day, l.type_name, l.tech_name, l.crew ran_by, l.customer_id, l.customer_name, l.address, l.city, l.notes, l.cause, l.tag_note
    from callback_list l where l.day between d1 and d2
    union all  -- before the schedule copy starts (Nov 30 2026): completed return visits from the GPS-matching copy of FieldRoutes
    select gf.appointment_id, gf.day, gf.type_name, coalesce(gf.serviced_by_name, gf.tech_name), coalesce(c.crew, 'Other'), gf.customer_id,
      (select k.name from sched_customers k where k.customer_id = gf.customer_id), gf.address, null, nullif(trim(gf.raw->>'appointmentNotes'), ''), t.cause, t.note
    from gps_fr_appts gf left join sched_crews c on c.tech_name = coalesce(gf.serviced_by_name, gf.tech_name)
      left join callback_tags t on t.appointment_id = gf.appointment_id
    where gf.type_name ilike 'Reservice%' and gf.status = 1 and gf.day between d1 and d2
      and not exists (select 1 from sched_appts s where s.appointment_id = gf.appointment_id)),
  cb as (
    select s.*, public.crew_callback_owner(s.customer_id, s.day, s.ran_by) own,
      coalesce((select x.type_name from sched_appts x where x.customer_id = s.customer_id and x.type_name not ilike 'Reservice%' and x.status = 1 and x.day < s.day order by x.day desc limit 1),
               (select x.type_name from gps_fr_appts x where x.customer_id = s.customer_id and x.type_name not ilike 'Reservice%' and x.status = 1 and x.day < s.day order by x.day desc limit 1)) orig_type,
      sg.cause sug_cause, sg.confidence sug_conf, sg.reason sug_reason
    from cbsrc s left join callback_suggestions sg on sg.appointment_id = s.appointment_id),
  jobsdone as (
    select case when c.kind = 'pest' then 'Pest' else c.crew end grp, count(*) n
    from (select a.tech_name, a.type_name, a.status, a.day from sched_appts a where a.day between d1 and d2
          union all
          select coalesce(gf.serviced_by_name, gf.tech_name), gf.type_name, gf.status, gf.day from gps_fr_appts gf
          where gf.day between d1 and d2 and not exists (select 1 from sched_appts s where s.appointment_id = gf.appointment_id)) a
    join sched_crews c on c.tech_name = a.tech_name
    where (c.kind = 'pest' or c.crew in (select jsonb_object_keys(g->'shares'))) and a.status = 1 and a.type_name not ilike 'Reservice%'
    group by 1),
  crews as (select jsonb_object_keys(g->'shares') crew),
  donev as (
    select a.appointment_id, a.day, c.crew, a.customer_name, a.type_name,
      exists (select 1 from crew_material_visits v where v.appointment_id = a.appointment_id) logged
    from sched_appts a join sched_crews c on c.tech_name = a.tech_name join crews k on k.crew = c.crew
    where a.status = 1 and a.type_name not ilike 'Reservice%' and a.day between mat_since and d2),
  used as (
    select u.crew, coalesce(m.name, nullif(trim(u.other_name), ''), 'Unnamed') material, coalesce(m.unit, u.unit) unit, m.id is null uncosted,
      sum(u.qty) qty, case when admin then round(sum(u.qty * m.unit_cost * (1 + tax)), 2) end cost, count(distinct u.appointment_id) visits
    from crew_material_use u left join materials m on m.id = u.material_id
    where u.day between d1 and d2 group by 1, 2, 3, 4),
  planned as (
    select v.crew, p.material, p.unit, sum(p.planned) planned
    from crew_material_visits v cross join lateral public.crew_visit_material_items_v2(v.appointment_id) p
    where v.day between d1 and d2 and p.material is not null and p.planned is not null group by 1, 2, 3)
  select jsonb_build_object(
    'from', d1, 'to', d2, 'today', today, 'admin', admin, 'materials_since', mat_since,
    'rules', jsonb_build_object('ontime_target', coalesce(g->>'ontime_target', '08:30'), 'ontime_grace', coalesce((g->>'ontime_grace')::int, 15),
                                'late_after_window_min', coalesce((sv->>'late_after_window_min')::int, 0)),
    'gps_synced', (select to_char(max(t.synced_at) at time zone 'America/New_York', 'YYYY-MM-DD HH24:MI') from gps_truck_days t where t.day = today),
    'doors', (select coalesce(jsonb_agg(jsonb_strip_nulls(to_jsonb(d)) order by d.kind, d.who, d.day), '[]') from doors d),
    'windows', (select coalesce(jsonb_agg(jsonb_build_object('who', x.who, 'kind', x.kind, 'kept', x.kept, 'missed', x.missed, 'no_gps', x.no_gps) order by x.kind, x.who), '[]') from (
        select w.who, w.kind,
          count(*) filter (where x.late_min is not null and x.late_min <= coalesce((sv->>'late_after_window_min')::int, 0)) kept,
          count(*) filter (where x.late_min > coalesce((sv->>'late_after_window_min')::int, 0)) missed,
          count(*) filter (where x.late_min is null) no_gps
        from win w left join winx x on x.appointment_id = w.appointment_id group by 1, 2) x),
    'late', (select coalesce(jsonb_agg(jsonb_build_object('id', x.appointment_id, 'day', x.day, 'who', x.who, 'kind', x.kind, 'customer', x.customer_name, 'address', x.address,
        'window', to_char(x.ws, 'HH24:MI') || '-' || to_char(x.we, 'HH24:MI'), 'arrive', to_char(x.arr at time zone 'America/New_York', 'HH24:MI'), 'late_min', x.late_min)
        order by x.day desc, x.late_min desc), '[]')
      from winx x where x.late_min > coalesce((sv->>'late_after_window_min')::int, 0)),
    'callbacks', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', c.appointment_id, 'day', c.day, 'type', c.type_name, 'tech', c.tech_name, 'ran_by', c.ran_by,
        'customer', c.customer_name, 'address', concat_ws(', ', c.address, c.city), 'notes', nullif(trim(c.notes), ''), 'cause', c.cause, 'note', c.tag_note,
        'owner', c.own->>'crew', 'owner_day', c.own->>'day', 'owner_how', c.own->>'how', 'orig_type', c.orig_type,
        'suggested', c.sug_cause, 'suggested_conf', c.sug_conf, 'suggested_why', c.sug_reason)) order by c.day desc), '[]') from cb c),
    'jobs_done', (select coalesce(jsonb_object_agg(grp, n), '{}') from jobsdone),
    'materials', jsonb_build_object(
      'by_crew', (select coalesce(jsonb_agg(jsonb_build_object('crew', k.crew, 'done', coalesce(x.done, 0), 'logged', coalesce(x.logged, 0)) order by k.crew), '[]')
                  from crews k left join (select crew, count(*) done, count(*) filter (where logged) logged from donev group by 1) x on x.crew = k.crew),
      'unlogged', (select coalesce(jsonb_agg(jsonb_build_object('id', d.appointment_id, 'day', d.day, 'crew', d.crew, 'customer', d.customer_name, 'type', d.type_name)
                   order by d.day desc, d.crew), '[]') from donev d where not d.logged),
      'used', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('crew', u.crew, 'material', u.material, 'unit', u.unit, 'qty', u.qty, 'cost', u.cost,
                   'uncosted', u.uncosted, 'visits', u.visits,
                   'planned', (select p.planned from planned p where p.crew = u.crew and p.material = u.material)))
                   order by u.crew, u.material), '[]') from used u),
      'planned_only', (select coalesce(jsonb_agg(jsonb_build_object('crew', p.crew, 'material', p.material, 'unit', p.unit, 'planned', p.planned)), '[]')
                   from planned p where not exists (select 1 from used u where u.crew = p.crew and u.material = p.material)))
  ) into out;
  return out;
end $$;

insert into public.callback_suggestions (appointment_id, cause, confidence, reason) values
('1051482','Workmanship: missed or incomplete work','high','QA found missed attic rulers, items left behind and loose drip edge'),
('1051962','Workmanship: missed or incomplete work','med','Crawl door left open and wire/block gaps not sealed on our last visit'),
('1053228','Equipment: dehu, sump or pump failure','med','Wireless humidity monitor not working'),
('1054298','Other','med','Finishing scheduled work (resize entry, install dehu), not a fix'),
('1054429','Customer expectations or customer-caused','low','Stations reinstalled after other work was done on the property'),
('1051999','Material or product problem','low','Missing Sentricon station lid replaced'),
('1053283','Workmanship: missed or incomplete work','high','QA: vents not sealed, sand on vapor, pipe not sealed'),
('1054506','Other','low','Dehu could not go in, access too small; scope or sales issue'),
('1051812','Customer expectations or customer-caused','med','Construction in the back yard; stations added there'),
('1053153','Workmanship: missed or incomplete work','high','Crawl door from the agreement never installed and a large gap missed'),
('1054380','Workmanship: missed or incomplete work','med','Missed area plus rodents chewed through our foam'),
('1054442','Workmanship: missed or incomplete work','low','Vents left unfinished on the original visit'),
('1054572','Other','low','Extra sealing and custom crawl door, likely planned'),
('1054747','Workmanship: missed or incomplete work','high','Stations never numbered or mapped at install'),
('1054616','Workmanship: missed or incomplete work','med','Station placement in front yard fixed'),
('1054624','Workmanship: missed or incomplete work','med','Stations fixed per pest tech notes'),
('1054715','Workmanship: missed or incomplete work','high','Attic cubby gap never sealed'),
('1054781','Other','med','Planned visit to finish the job'),
('1054621','Workmanship: missed or incomplete work','med','QA: cubby feces and insulation not done as sold'),
('1054729','Workmanship: missed or incomplete work','low','Crawl door anchor needed repair'),
('1054731','Workmanship: missed or incomplete work','high','Missed vapor seam and condensate line run wrong'),
('1054896','Workmanship: missed or incomplete work','high','QA: insulation left, vapor not sealed to wall, unfinished areas'),
('1055011','Other','low','No notes'),
('1054975','Workmanship: missed or incomplete work','med','Clearance under beam not dug to 14 inches'),
('1054990','Workmanship: missed or incomplete work','high','Attic cubby gap never sealed (second trip)'),
('1054716','Pest pressure, not our miss','low','Rodent activity; open foundation corners and traps reset'),
('1054749','Workmanship: missed or incomplete work','high','Only 4 of 9 Sentricon stations found; 6 added'),
('1054861','Water event or weather','high','Rain stopped drip edge work'),
('1054943','Other','low','Continuing joist and band board work; short on lumber'),
('1055145','Other','low','No notes'),
('1054792','Other','low','Manager visit on floor bulging from framing'),
('1054793','Other','low','Beam replacement with Ian'),
('1054984','Workmanship: missed or incomplete work','med','Missed vent screen and gaps around HVAC; rodents pushed foam out'),
('1055173','Other','low','Finishing joists; lumber brought back'),
('1055236','Other','low','Sister one joist'),
('1054956','Pest pressure, not our miss','high','Rats chewed through foundation corner exclusion'),
('1054994','Workmanship: missed or incomplete work','high','Utility exit never sealed and corners missed'),
('1055092','Workmanship: missed or incomplete work','high','QA: insulation over ducts, vent not fully screened, sand on vapor'),
('1055118','Workmanship: missed or incomplete work','high','Pest tech found almost no Sentricon stations; 9 installed'),
('1055156','Workmanship: missed or incomplete work','high','Vapor seams not taped'),
('1055199','Pest pressure, not our miss','high','Active termites again; AG station installed'),
('1055285','Other','low','Crawl door install'),
('1055080','Workmanship: missed or incomplete work','low','Vents not foam boarded from inside'),
('1055261','Customer expectations or customer-caused','med','Customer had already filled the hole themselves'),
('1055284','Workmanship: missed or incomplete work','high','We broke duct work in the attic'),
('1055360','Workmanship: missed or incomplete work','high','Sentricon stations never numbered or mapped'),
('1055215','Workmanship: missed or incomplete work','high','Sentricon spacing does not meet install requirements'),
('1055289','Other','low','New R19 insulation install, likely added work'),
('1055330','Workmanship: missed or incomplete work','med','QA: joists, wing nuts and dehu left unplugged'),
('1055418','Workmanship: missed or incomplete work','med','QA: feces left on vapor, hood not caulked'),
('1055262','Workmanship: missed or incomplete work','high','Blew too much insulation onto HVAC'),
('1055423','Equipment: dehu, sump or pump failure','high','Dehumidifier interface fault; panel replaced'),
('1055504','Workmanship: missed or incomplete work','med','Crawl door and panel not secured'),
('1055516','Workmanship: missed or incomplete work','low','Gaps found by inspector after exclusion'),
('1055526','Pest pressure, not our miss','high','New termite mud tube inside; damaged station'),
('1055584','Workmanship: missed or incomplete work','med','Additional Sentricon stations needed front and back'),
('1055596','Workmanship: missed or incomplete work','high','QA: gaps, open vapor and a torn duct line'),
('1055757','Other','low','One rim joist'),
('1055527','Workmanship: missed or incomplete work','high','QA: sand and debris left on vapor'),
('1055593','Customer expectations or customer-caused','med','Customer unhappy with crawl door; condensation water'),
('1055648','Workmanship: missed or incomplete work','high','Insulation and sand left; fungus treatment never done'),
('1055662','Pest pressure, not our miss','high','Rodents chewed foam at entry point'),
('1055672','Workmanship: missed or incomplete work','high','QA: two joists missed and beam over-notched'),
('1055864','Workmanship: missed or incomplete work','low','Wing nuts missing on crawl door'),
('1055607','Workmanship: missed or incomplete work','high','Sentricon stations under a foot apart in places'),
('1055773','Other','low','Vent install needed concrete cut; job scope'),
('1055732','Other','med','Follow-up check on strong post lift; settlement'),
('1055883','Customer expectations or customer-caused','med','Dogs dug up stations; customer could not find them'),
('1056013','Other','high','Planned finish from the day before'),
('1055650','Workmanship: missed or incomplete work','high','Insulation hangers, sand and debris left on new vapor'),
('1055815','Workmanship: missed or incomplete work','high','Missed attic gap'),
('1055902','Workmanship: missed or incomplete work','med','11 stations missing or buried; reinstalled'),
('1055919','Workmanship: missed or incomplete work','high','Sand left on vapor (manager supervised)'),
('1056099','Workmanship: missed or incomplete work','med','Termite drill holes not filled'),
('1055916','Workmanship: missed or incomplete work','high','Door pins, vent screen, vapor gaps and HVAC screen missed'),
('1056055','Workmanship: missed or incomplete work','high','Wall vapor not attached and stations over 10 ft apart'),
('1056138','Workmanship: missed or incomplete work','high','Treatment not finished on low end of crawl'),
('1055996','Workmanship: missed or incomplete work','low','Stations replaced and reset flush per pest tech'),
('1056042','Workmanship: missed or incomplete work','med','Crawl door on wrong, gaps and holes in vapor'),
('1056097','Workmanship: missed or incomplete work','med','Open vent not screened'),
('1056300','Workmanship: missed or incomplete work','high','Trash left and one vent missed'),
('1056306','Workmanship: missed or incomplete work','med','Customer says only the entry of the crawl was sanitized'),
('1056129','Pest pressure, not our miss','med','Rat urine cleanup'),
('1056178','Workmanship: missed or incomplete work','high','QA: dirt on vapor, dehu duct kit missing, vents not sealed'),
('1056221','Workmanship: missed or incomplete work','high','Insulation on trunk line and attic card missing'),
('1056226','Workmanship: missed or incomplete work','high','QA: vapor gap, dirt left, condensate line kinked'),
('1056242','Workmanship: missed or incomplete work','med','Crawl door and AC screen not installed'),
('1056056','Pest pressure, not our miss','high','Rodent droppings again'),
('1056149','Workmanship: missed or incomplete work','high','QA: long list (vents, seams, spikes, pump, dehu, sand)'),
('1057209','Workmanship: missed or incomplete work','high','Dehus not level and sand on vapor'),
('1057304','Pest pressure, not our miss','high','Dead rat; exclusion check'),
('1056388','Workmanship: missed or incomplete work','high','Gutter guard and nails not installed right'),
('1057366','Other','med','Customer''s outlet (GFCI) tripped, dehu fine'),
('1057300','Other','low','Damaged Sentricon stations replaced and added'),
('1057302','Workmanship: missed or incomplete work','high','Condensate line and dirt on vapor, final QA'),
('1057329','Workmanship: missed or incomplete work','high','QA: insulation left in drip pan and on walk boards'),
('1057494','Other','low','Finishing vapor barrier job'),
('1057170','Workmanship: missed or incomplete work','high','Drain line laid on a Sentricon station, dirt and supplies left'),
('1057467','Workmanship: missed or incomplete work','high','Crew left a drill at the job'),
('1057363','Workmanship: missed or incomplete work','low','Sentricon stations fixed per Ian''s notes'),
('1057404','Equipment: dehu, sump or pump failure','med','Hygrometer replaced'),
('1057535','Workmanship: missed or incomplete work','high','Areas never sealed and vent foam never done'),
('1057540','Workmanship: missed or incomplete work','high','YCS treatment not finished, vapor not cleaned'),
('1057670','Pest pressure, not our miss','med','Rodent entry points, droppings and sanitizing'),
('1057591','Workmanship: missed or incomplete work','med','About 5 Sentricon stations short'),
('1057594','Workmanship: missed or incomplete work','high','QA: condensate line, missed vent, cut vapor, droppings'),
('1057595','Other','med','Station not installed the first time; soil too hard'),
('1057610','Other','med','Rubber mulch upkeep, routine'),
('1057661','Equipment: dehu, sump or pump failure','med','Dehu temperature meter not working'),
('1057700','Workmanship: missed or incomplete work','high','QA: crawl door gap, torn duct, station in drip line'),
('1057714','Workmanship: missed or incomplete work','med','Sentricon stations replaced and moved back per Ian'),
('1057733','Other','med','Station not installed the first time; soil too hard'),
('1057687','Workmanship: missed or incomplete work','high','Stations about 20 ft apart instead of 8 to 10'),
('1057719','Pest pressure, not our miss','med','New rodent entry points sealed'),
('1057779','Pest pressure, not our miss','med','Rats back in; some areas never sealed'),
('1057839','Material or product problem','low','Station with a broken lid replaced'),
('1057870','Customer expectations or customer-caused','high','Stations removed for irrigation work'),
('1057879','Other','med','Previous company''s stations redone'),
('1057935','Other','high','Planned final treatment after landscaping (pretreat)'),
('1057942','Workmanship: missed or incomplete work','high','QA: YCS overspray on vapor and missed entry point'),
('1057884','Customer expectations or customer-caused','high','Customer covered stations with soil, weed barrier and rocks'),
('1057893','Customer expectations or customer-caused','high','Station hit by mowers'),
('1057943','Workmanship: missed or incomplete work','high','Stations missing based on spacing'),
('1057862','Other','med','Customer asked to check that lids were closed'),
('1057977','Workmanship: missed or incomplete work','high','Tech broke the attic light bulb; entry point left'),
('1057978','Workmanship: missed or incomplete work','med','Porch not sealed off from the crawl'),
('1058107','Pest pressure, not our miss','low','One entry point in a wall'),
('1058125','Other','low','No notes'),
('1059221','Workmanship: missed or incomplete work','high','Rodent droppings in garage not cleaned the first time'),
('1058277','Other','med','Dehu filter replaced'),
('1058255','Pest pressure, not our miss','med','Droppings in wall cavity and exterior holes'),
('1058269','Customer expectations or customer-caused','med','Stations pulled up'),
('1059320','Other','low','Crawl door install'),
('1058147','Pest pressure, not our miss','med','Droppings, vent rescreen and entry points'),
('1058292','Workmanship: missed or incomplete work','med','5 stations around deck not installed'),
('1059267','Workmanship: missed or incomplete work','med','Unfinished attic sanitizing and drip edge'),
('1059397','Workmanship: missed or incomplete work','med','Gaps by garage stairs needed resealing'),
('1058223','Workmanship: missed or incomplete work','med','Station set an inch high and lopsided'),
('1059361','Pest pressure, not our miss','med','Rodents back; resealed and insulation rehung again'),
('1059480','Workmanship: missed or incomplete work','high','QA: exposed ground under porch, post not taped, debris on vapor'),
('1059524','Workmanship: missed or incomplete work','med','Vapor barrier was not installed'),
('1059471','Pest pressure, not our miss','med','Possum getting in through a vent'),
('1059339','Workmanship: missed or incomplete work','low','Vent covers needed caulking to stay in'),
('1059432','Workmanship: missed or incomplete work','med','More Sentricon stations needed'),
('1059452','Workmanship: missed or incomplete work','med','Vapor seams not taped'),
('1059489','Workmanship: missed or incomplete work','med','Drip edge left unfinished'),
('1059567','Other','med','Light bulbs replaced'),
('1059627','Workmanship: missed or incomplete work','high','Crawl vent still not sealed'),
('1059584','Workmanship: missed or incomplete work','med','Sentricon stations fixed per John''s notes'),
('1059673','Customer expectations or customer-caused','med','Stations covered by deck fencing or missing'),
('1059684','Workmanship: missed or incomplete work','high','Crew knocked the dehu condensate line out of the wall'),
('1059596','Other','high','Wrong square footage measured at sale; 800 sq ft added'),
('1059676','Workmanship: missed or incomplete work','high','Missed or lifted vapor seams, dirt left on vapor'),
('1059685','Workmanship: missed or incomplete work','high','Foam not backed with excluder; rodents chewed through'),
('1059457','Workmanship: missed or incomplete work','high','Entry point around AC lines never sealed'),
('1059617','Other','med','Replace insulation removed for rodent feces'),
('1059631','Workmanship: missed or incomplete work','high','Missed section of subfloor'),
('1059622','Workmanship: missed or incomplete work','med','Drip edge left unfinished'),
('1059744','Pest pressure, not our miss','high','Squirrels knocked screening out'),
('1059848','Other','med','Mesh perimeter work continued over two visits'),
('1059885','Other','low','No notes'),
('1059834','Workmanship: missed or incomplete work','high','Vent never secured; chewing at gaps by the crawl door'),
('1059982','Other','low','Fungus treatment for guest house, likely added work'),
('1059900','Workmanship: missed or incomplete work','high','Supplemental beam not shimmed to the joists'),
('1059793','Customer expectations or customer-caused','med','Station by the patio removed'),
('1059865','Other','low','Attic rodent traps set'),
('1059975','Workmanship: missed or incomplete work','high','Sand left on new vapor'),
('1060032','Workmanship: missed or incomplete work','med','At least 4 stations missing in front yard'),
('1059822','Workmanship: missed or incomplete work','med','6 stations could not be found'),
('1060135','Workmanship: missed or incomplete work','high','Stations never installed in some areas'),
('1060225','Workmanship: missed or incomplete work','high','Stations too far apart; one added between each'),
('1060283','Material or product problem','med','Vent covers fell out'),
('1059918','Other','med','Finishing screening job'),
('1059972','Workmanship: missed or incomplete work','high','4 stations missing and several set an inch high'),
('1060315','Pest pressure, not our miss','med','Rodent droppings and an active termite tube'),
('1060322','Workmanship: missed or incomplete work','high','Attic card missing and stations over 10 ft apart'),
('1060345','Workmanship: missed or incomplete work','high','Fallen insulation, vapor gaps and an unsealed vent'),
('1060389','Workmanship: missed or incomplete work','high','Several stations missing'),
('1060493','Pest pressure, not our miss','med','AG station for termite activity'),
('1060403','Pest pressure, not our miss','med','Rodent entry points in garage'),
('1060552','Workmanship: missed or incomplete work','high','Porch drill hole never sealed; condensate line too short'),
('1060619','Material or product problem','high','Marker pen dried out; finish install and numbering'),
('1060337','Workmanship: missed or incomplete work','med','Attic card missing and insulation not level'),
('1060365','Workmanship: missed or incomplete work','med','Loose joist; recheck of finished work'),
('1060398','Pest pressure, not our miss','med','Rodent activity; vent covers and sanitizing'),
('1060529','Workmanship: missed or incomplete work','med','Additional stations needed')
on conflict (appointment_id) do update set cause=excluded.cause, confidence=excluded.confidence, reason=excluded.reason, suggested_at=now();
