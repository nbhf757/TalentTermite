-- Nathan 2026-12-16: Kyle's crew ("Wood crew": Kyle Wagoner, Zach Trimm, Ed Higgins) is now "Crawl Force".
-- Applied live 2026-12-16; kept here so a rebuilt DB matches. Truck names (e.g. "Wood Crew Box Truck") are the
-- Raven GPS device names that gps-sync matches on, so they are left alone; only the crew labels change.
update public.trucks          set crew = 'Crawl Force (Kyle)' where crew = 'Wood crew (Kyle)';
update public.job_site_visits set crew = 'Crawl Force (Kyle)' where crew = 'Wood crew (Kyle)';
update public.pnl_crew_rates  set crew = 'Crawl Force (Kyle)' where crew = 'Wood crew (Kyle)';
update public.sched_crews     set crew = 'Crawl Force' where crew = 'Wood crew';
update public.crew_leads      set crew = 'Crawl Force' where crew = 'Wood crew';
update public.crew_checkoffs  set crew = 'Crawl Force' where crew = 'Wood crew';
update public.review_credits  set who  = 'Crawl Force' where who  = 'Wood crew';
update public.sched_settings  set value = replace(value::text, '"Wood crew"', '"Crawl Force"')::jsonb where value::text like '%"Wood crew"%';
update public.crew_work_asks  set crew = 'Crawl Force' where crew = 'Wood crew';
update public.crew_day_excuses set crew = 'Crawl Force' where crew = 'Wood crew';
