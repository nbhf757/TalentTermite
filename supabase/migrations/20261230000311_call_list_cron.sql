-- GO-LIVE ONLY, after 20261230000310: award talk points from Podium calls every 10 minutes, 7 AM to 9 PM ET, just after new-leads-sync.
select cron.schedule('call-list-tally', '8-59/10 11-23,0-1 * * *', $$select public.call_list_tally()$$);
-- John's morning email, weekdays in the 8 AM ET hour (the function checks the hour, so it holds through daylight saving). It retries twice if Podium has not been read yet.
select cron.schedule('call-list-alerts', '*/20 12,13 * * 1-5', $$select net.http_post(url := 'https://twfqqacjsthstlywiice.supabase.co/functions/v1/call-list-alerts',
  headers := jsonb_build_object('Content-Type','application/json','x-sync-key',(select value from public.app_secrets where key='gps_sync')), body := '{}'::jsonb, timeout_milliseconds := 60000)$$);
