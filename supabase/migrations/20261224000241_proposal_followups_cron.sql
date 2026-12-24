-- AT GO-LIVE ONLY, after the function is deployed and checked. Drafts at 7:20 AM ET Monday to Saturday (8:20 in summer time).
-- The function does nothing while app_settings.proposal_followups.on is false.
select cron.schedule('proposal-followups', '20 12 * * 1-6', $$select net.http_post(url := 'https://twfqqacjsthstlywiice.supabase.co/functions/v1/proposal-followups', headers := jsonb_build_object('Content-Type','application/json','x-sync-key',(select value from public.app_secrets where key='gps_sync')), body := '{"action":"run"}'::jsonb, timeout_milliseconds := 300000)$$);
