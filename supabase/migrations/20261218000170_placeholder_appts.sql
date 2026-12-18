-- Nathan 2026-12-18: placeholder FieldRoutes appointments never count as time on site.
--  * Electrician Plug In (type 1479): always a placeholder (outside electrician wires the dehu).
--  * Dehumidifier Maintenance (type 39): placeholder when the same customer has a
--    General Service* / TMR Services / Reservice* appt the same day or the day before
--    ($0 "start the 6-month clock" open-and-shut by the tech).
--    The real 6-month DHM (~$285, no job right before it) is timed like any other stop.
-- Applied live 2026-12-18 (migrations placeholder_appts_not_time_on_site + placeholder_appts_include_reservice),
-- then job_site_visits rebuilt 2026-06-15..2026-12-17 with refresh_job_site_visits.

create or replace function public.fr_is_placeholder(p_type_id text, p_customer_id text, p_day date)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select case
    when p_type_id = '1479' then true
    when p_type_id = '39' then exists (
      select 1 from gps_fr_appts b
       where b.customer_id = p_customer_id and b.day between p_day - 1 and p_day and b.status in (0, 1)
         and b.type_name ~* '^(General Service|TMR Services|Reservice)')
      or exists (
      select 1 from sched_appts b
       where b.customer_id = p_customer_id and b.day between p_day - 1 and p_day and b.status in (0, 1)
         and b.type_name ~* '^(General Service|TMR Services|Reservice)')
    else false end $$;

-- GPS stop -> appointment matching: when a DHM/EPI and a real job share the house, the time goes to the real job.
create or replace view public.gps_stop_match as
 SELECT s.id, s.raven_id, s.raven_name, s.day, s.arrive, s.depart, s.minutes, s.lat, s.lon, s.n_points,
    m.appointment_id, m.customer_id, m.address, m.who, m.type_name, m.appt_day, m.dist_m,
        CASE
            WHEN (m.appointment_id IS NULL) THEN 'unmatched'::text
            WHEN (m.appt_day = s.day) THEN 'same_day'::text
            ELSE 'later_day'::text
        END AS match_kind
   FROM (gps_stops s
     LEFT JOIN LATERAL ( SELECT a.appointment_id, a.customer_id, a.address,
            COALESCE(NULLIF(a.serviced_by_name, ''::text), a.tech_name) AS who,
            a.type_name, a.day AS appt_day,
            gps_dist_m(s.lat, s.lon, a.lat, a.lng) AS dist_m
           FROM gps_fr_appts a
          WHERE ((a.status >= 0) AND (a.lat IS NOT NULL) AND ((a.day >= (s.day - 14)) AND (a.day <= s.day)) AND (gps_dist_m(s.lat, s.lon, a.lat, a.lng) <= (200)::double precision))
          ORDER BY (a.day = s.day) DESC, (a.type_id IN ('39', '1479')) ASC, (gps_dist_m(s.lat, s.lon, a.lat, a.lng))
         LIMIT 1) m ON (true));

-- short_stops, short_stops_gps (6 PM short-stop email), pest_time_days, pest_time_accuracy:
-- each got one extra filter on its appointment CTE, otherwise unchanged:
--   and not public.fr_is_placeholder(<appt>.type_id, <appt>.customer_id, <appt>.day)
-- Full live definitions: select pg_get_functiondef('public.short_stops_gps(date)'::regprocedure); etc.
