-- Nathan 2026-12-15:
--  1. Lead alert emails go to Lindsey + John Tessier (not Ian).
--  2. Every tech sees how many leads each other tech has sent and sold ("I think that would inspire competition").
--     Still no dollars, revenue or other numbers for other techs.
update public.sched_settings
  set value = jsonb_set(value, '{alert_to}', '["lindsey@talenttermite.com", "johntessier@talenttermite.com"]'::jsonb)
  where key = 'pest_game';

do $mig$
declare d text := pg_get_functiondef('public.pest_scoreboard_as(date, date, text)'::regprocedure);
begin
  if position('''leads'', x.leads, ''leads_sold'', x.leads_sold, ''rank_per_hour''' in d) = 0 then
    d := replace(d, $x$else jsonb_build_object('tech', x.tech, 'rank_per_hour'$x$,
                    $x$else jsonb_build_object('tech', x.tech, 'leads', x.leads, 'leads_sold', x.leads_sold, 'rank_per_hour'$x$);
    if position('''leads'', x.leads, ''leads_sold'', x.leads_sold, ''rank_per_hour''' in d) = 0 then
      raise exception 'pest_scoreboard_as did not match';
    end if;
    execute d;
  end if;
end $mig$;
