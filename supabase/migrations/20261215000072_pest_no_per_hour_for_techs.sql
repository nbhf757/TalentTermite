-- Nathan 2026-12-15: "remove production per hour as a stat visible to them at all. We don't want to incentivize rushing
-- when we are trying to incentivize accuracy of time on site." Pest techs (incl. the lead, Mike) no longer get revenue,
-- $/hr or the per-hour rank, and rows are no longer ordered by it for them. Office (no pest_techs row) keeps everything.
do $$
declare d text := pg_get_functiondef('public.pest_scoreboard_as(date,date,text)'::regprocedure);
begin
  d := replace(d, $r$'rank_per_hour', x.rank_per_hour, 'rank_stops', x.rank_stops, 'rank_followups', x.rank_followups, 'rank_leads', x.rank_leads, 'time_pct', x.time_pct, 'time_scored', x.time_scored, 'time_on', x.time_on, 'time_rushed', x.time_rushed, 'rank_time', x.rank_time, 'of', x.n))$r$,
                  $r$'rank_per_hour', case when me.tech_name is null then x.rank_per_hour end, 'rank_stops', x.rank_stops, 'rank_followups', x.rank_followups, 'rank_leads', x.rank_leads, 'time_pct', x.time_pct, 'time_scored', x.time_scored, 'time_on', x.time_on, 'time_rushed', x.time_rushed, 'rank_time', x.rank_time, 'of', x.n))$r$);
  d := replace(d, $r$'sales_credit', x.sales_credit, 'rank_per_hour', x.rank_per_hour, 'rank_stops'$r$, $r$'sales_credit', x.sales_credit, 'rank_stops'$r$);
  d := replace(d, $r$'revenue', case when dollars then x.revenue end, 'per_hour', case when dollars then x.per_hour end,$r$,
                  $r$'revenue', case when dollars and me.tech_name is null then x.revenue end, 'per_hour', case when dollars and me.tech_name is null then x.per_hour end,$r$);
  d := replace(d, $r$order by x.rank_per_hour, x.tech), '[]') into rows$r$, $r$order by case when me.tech_name is null then x.rank_per_hour end, x.tech), '[]') into rows$r$);
  d := replace(d, $r$'dollars', dollars, 'me'$r$, $r$'dollars', dollars and me.tech_name is null, 'me'$r$);
  if d not like '%case when me.tech_name is null then x.rank_per_hour end, ''rank_stops''%' or d like '%''sales_credit'', x.sales_credit, ''rank_per_hour''%' then
    raise exception 'pest_scoreboard_as patch did not apply';
  end if;
  execute d;
end $$;
