-- Dominic Robinson no longer works at Talent (Nathan 2026-12-15; last FieldRoutes visit 2026-09-17). Keep the row so his
-- old appointments still label correctly, but take him off the pest tech lists, scoreboard and route picker.
update public.sched_crews set kind = 'former', crew = 'Former (no longer here)' where tech_name = 'Dominic Robinson';
