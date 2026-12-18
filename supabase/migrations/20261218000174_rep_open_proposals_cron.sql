-- John's Monday open-proposals email: every Monday 7:30 AM ET (12:30 UTC; 8:30 AM in summer time). Nathan chose
-- "Start Monday Dec 21" on Dec 18 2026. The function sends once per rep per week (rep_open_proposal_emails).
select cron.unschedule('rep-open-proposals-monday') where exists (select 1 from cron.job where jobname = 'rep-open-proposals-monday');
select cron.schedule('rep-open-proposals-monday', '30 12 * * 1', $$select net.http_post(url := 'https://twfqqacjsthstlywiice.supabase.co/functions/v1/rep-open-proposals', headers := jsonb_build_object('Content-Type','application/json','x-sync-key',(select value from public.app_secrets where key='gps_sync')), body := '{}'::jsonb, timeout_milliseconds := 120000)$$);
