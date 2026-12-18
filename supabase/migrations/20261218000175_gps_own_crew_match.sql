-- William Silva's notes (Dec 18 2026, crew lead feedback):
--  1. Tonya Wiggins (Dec 16): Damage Control finished at 3:06, but Crawl Force came at 4:18 PM for the crawl door. Both
--     crews had their own appointment at the house, and the GPS matcher gave Crawl Force's trucks to William's
--     appointment (same address, same distance, first one wins). His check-in looked 2 hours late.
--     Fix: a truck's stop goes first to an appointment run by that truck's own crew (or its usual driver).
--  2. Sentricon installs done during a bigger GS/TMR ticket at the same house: the GPS stop sometimes landed on the
--     Sentricon appointment, so the Sentricon's few-minute FieldRoutes clock was graded against the whole site visit.
--     Fix: prefer the bigger ticket over a Sentricon install at the same house; and crew_bonus check-in compliance
--     (migration 176) grades one site visit per house per day.
create or replace view public.gps_stop_match as
 SELECT s.id, s.raven_id, s.raven_name, s.day, s.arrive, s.depart, s.minutes, s.lat, s.lon, s.n_points,
    m.appointment_id, m.customer_id, m.address, m.who, m.type_name, m.appt_day, m.dist_m,
        CASE
            WHEN m.appointment_id IS NULL THEN 'unmatched'::text
            WHEN m.appt_day = s.day THEN 'same_day'::text
            ELSE 'later_day'::text
        END AS match_kind
   FROM gps_stops s
     LEFT JOIN trucks tk ON tk.raven_id = s.raven_id
     LEFT JOIN LATERAL ( SELECT a.appointment_id, a.customer_id, a.address,
            COALESCE(NULLIF(a.serviced_by_name, ''::text), a.tech_name) AS who,
            a.type_name, a.day AS appt_day,
            gps_dist_m(s.lat, s.lon, a.lat, a.lng) AS dist_m,
            COALESCE(COALESCE(NULLIF(a.serviced_by_name, ''::text), a.tech_name) = tk.usual_driver
              OR EXISTS (SELECT 1 FROM sched_crews c WHERE c.tech_name IN (a.tech_name, a.serviced_by_name)
                           AND (tk.crew = c.crew OR tk.crew LIKE c.crew || ' (%')), false) AS own  -- null sorts first under DESC
           FROM gps_fr_appts a
          WHERE a.status >= 0 AND a.lat IS NOT NULL AND a.day >= (s.day - 14) AND a.day <= s.day
            AND gps_dist_m(s.lat, s.lon, a.lat, a.lng) <= 200::double precision
          ORDER BY (a.day = s.day) DESC, 8 DESC, (a.type_id = ANY (ARRAY['39'::text, '1479'::text])),
            (a.type_name ILIKE 'Sentricon Install%'), (gps_dist_m(s.lat, s.lon, a.lat, a.lng))
         LIMIT 1) m ON true;
