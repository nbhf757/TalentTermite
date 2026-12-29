-- GO-LIVE ONLY (Nathan's OK first). Every 10 minutes, 7 AM to 9 PM ET: pull customers added since yesterday from FieldRoutes (the same
-- 'leads' read the nightly run does), and read Podium, office@ and FieldRoutes notes for follow-ups.
select cron.schedule('new-leads-customers', '2-59/10 11-23,0-1 * * *', $$select public.sales_call(jsonb_build_object('mode','leads',
  'from',((now() at time zone 'America/New_York')::date - 1)::text,'to',((now() at time zone 'America/New_York')::date)::text))$$);
select cron.schedule('new-leads-sync', '4-59/10 11-23,0-1 * * *', $$select net.http_post(url := 'https://twfqqacjsthstlywiice.supabase.co/functions/v1/new-leads-sync',
  headers := jsonb_build_object('Content-Type','application/json','x-sync-key',(select value from public.app_secrets where key='gps_sync')), body := '{}'::jsonb, timeout_milliseconds := 120000)$$);
-- Nightly catch-up over 3 days, for a call or email that came well before the lead was typed in.
select cron.schedule('new-leads-catch-up', '50 9 * * *', $$select net.http_post(url := 'https://twfqqacjsthstlywiice.supabase.co/functions/v1/new-leads-sync',
  headers := jsonb_build_object('Content-Type','application/json','x-sync-key',(select value from public.app_secrets where key='gps_sync')), body := '{"days":3}'::jsonb, timeout_milliseconds := 150000)$$);
