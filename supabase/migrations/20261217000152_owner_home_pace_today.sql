-- Pace counts today only once the workday is over (5 PM ET), so the dial doesn't read "behind" every morning (Nathan Dec 17, card).
do $$ declare d text := pg_get_functiondef('public.owner_home'::regproc); begin
  d := replace(d, $r$count(*) filter (where d::date <= t) into wd, wd_done$r$,
    $r$count(*) filter (where d::date < t or (d::date = t and extract(hour from now() at time zone 'America/New_York') >= 17)) into wd, wd_done$r$);
  if d not like '%>= 17%' then raise exception 'patch did not apply'; end if;
  execute d;
end $$;
