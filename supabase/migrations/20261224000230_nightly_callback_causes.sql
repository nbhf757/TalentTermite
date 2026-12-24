-- Nightly callback causes (Nathan 2026-12-24, AI idea #7). Turns on edge function callback-causes, which writes
-- callback_suggestions only. callback_tags (crew game points, crew bonus) still changes only when a person taps Accept.
-- Until this is applied the function can only be test-run ({dry:true}); a real run has no columns to save into.

alter table public.callback_suggestions
  add column if not exists issue text,      -- what was being fixed (fixed list in functions/callback-causes/rules.ts)
  add column if not exists photos int,      -- how many CompanyCam photos were looked at
  add column if not exists note_key text;   -- changes when the FieldRoutes notes change, so late notes get a second read

-- The one-time December sort had no "issue": fill it from the reason lines so the Service tab can count repeats now.
-- First match wins. Leaves note_key empty, so the nightly run never touches these rows.
update public.callback_suggestions set issue = case
  when reason ~* 'sentricon|station|bait|lid' then 'Sentricon stations'
  when reason ~* 'dehu|condensate|humidity|hygrometer' then 'Dehumidifier or drain line'
  when reason ~* 'crawl door|wing nut|door pins|door' then 'Crawl door'
  when reason ~* 'sand |sand$|debris|dirt|trash|feces|dropping|left behind|left on|items left|supplies left|left a drill' then 'Debris or droppings left'
  when reason ~* 'vapor' then 'Vapor barrier'
  when reason ~* 'drip edge|gutter' then 'Gutters and drip edge'
  when reason ~* 'insulation' then 'Insulation'
  when reason ~* 'vent' then 'Vents'
  when reason ~* 'joist|beam|lumber|post |post$|subfloor|framing|band board' then 'Beams, joists and posts'
  when reason ~* 'sump|pump' then 'Sump or drainage'
  when reason ~* 'ycs|fungus|sanitiz' then 'Fungus or sanitizing treatment'
  when reason ~* 'termite|treatment' then 'Termite treatment'
  when reason ~* 'gap|seal|entry|exclusion|foam|chew|rodent|rat|squirrel|corner|hole' then 'Entry points and sealing'
  else 'Something else' end
where issue is null and suggested_by = 'Claude';

-- Service tab: send the issue with each callback. Patches the live text in place so other threads' edits are kept.
do $$
declare f text; n text;
begin
  f := pg_get_functiondef('public.service_view_all(date,date)'::regprocedure);
  if f ~ 'sug_issue' then return; end if;
  n := replace(f, 'sg.reason sug_reason', 'sg.reason sug_reason, sg.issue sug_issue');
  n := replace(n, '''suggested_why'', c.sug_reason', '''suggested_why'', c.sug_reason, ''issue'', c.sug_issue');
  if n !~ 'sg.issue sug_issue' or n !~ '''issue'', c.sug_issue' then raise exception 'service_view_all patch did not apply'; end if;
  execute n;
end $$;

-- 10:10 UTC = 5:10 AM ET in winter (6:10 in summer), after the 09:40 UTC schedule sync. Looks back 14 days, so a missed night catches up.
select cron.schedule('callback-causes-nightly', '10 10 * * *', $c$select net.http_post(
  url := 'https://twfqqacjsthstlywiice.supabase.co/functions/v1/callback-causes',
  headers := jsonb_build_object('Content-Type','application/json','x-sync-key',(select value from public.app_secrets where key='gps_sync')),
  body := '{}'::jsonb, timeout_milliseconds := 150000)$c$);
