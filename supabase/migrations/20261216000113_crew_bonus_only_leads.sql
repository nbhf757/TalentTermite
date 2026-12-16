-- Crew lead monthly bonus applies only to Vanguard (Nelson) and Damage Control (William).
-- Kyle's crew (Wood crew / Crawl Force) is paid differently (Nathan, Dec 16 2026): no bonus card.
update public.sched_settings
   set value = value || '{"crews":["Vanguard","Damage Control"]}'::jsonb
 where key = 'crew_bonus';

do $$
declare d text := pg_get_functiondef('public.crew_bonus(text,date)'::regprocedure);
begin
  d := replace(d,
    $a$  if me is null then raise exception 'You are not set up as a crew lead yet. Ask Nathan to add you.'; end if;$a$,
    $a$  if me is null then raise exception 'You are not set up as a crew lead yet. Ask Nathan to add you.'; end if;
  if not (coalesce((select value->'crews' from public.sched_settings where key = 'crew_bonus'), '["Vanguard","Damage Control"]'::jsonb) ? me)
    then raise exception 'The crew lead bonus is not set up for %.', me; end if;$a$);
  d := replace(d,
    $a$(select distinct crew c from crew_leads) z$a$,
    $a$(select jsonb_array_elements_text(value->'crews') c from public.sched_settings where key = 'crew_bonus') z$a$);
  if d !~ 'is not set up for' or d !~ 'jsonb_array_elements_text\(value->''crews''\)' then
    raise exception 'crew_bonus patch did not apply';
  end if;
  execute d;
end $$;
