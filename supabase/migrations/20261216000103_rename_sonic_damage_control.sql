-- Nathan 2026-12-16: crew "Sonic" (William Silva, Anthony Williams, Jimmie Ervin) is now "Damage Control".
-- Applied live 2026-12-16; kept here so a rebuilt DB matches.
update public.trucks          set crew = 'Damage Control (William)' where crew = 'Sonic (William)';
update public.job_site_visits set crew = 'Damage Control (William)' where crew = 'Sonic (William)';
update public.pnl_crew_rates  set crew = 'Damage Control (William)' where crew = 'Sonic (William)';
update public.pnl_crew_rates  set note = replace(note, 'Sonic', 'Damage Control') where note like '%Sonic%';
update public.sched_crews     set crew = 'Damage Control' where crew = 'Sonic';
update public.crew_leads      set crew = 'Damage Control' where crew = 'Sonic';
update public.crew_checkoffs  set crew = 'Damage Control' where crew = 'Sonic';
update public.review_credits  set who  = 'Damage Control' where who  = 'Sonic';
update public.sched_settings  set value = replace(value::text, '"Sonic"', '"Damage Control"')::jsonb where value::text like '%"Sonic"%';
