-- APPLY AT DEPLOY (turns the feedback emails on). Every 5 minutes, 7 AM-9 PM ET (11-02 UTC), every day.
-- Re-run the backfill first so notes that changed before this moment don't all email at once.
update public.feedback set notified_status = case status when 'received' then 'heard' when 'in_progress' then 'working' when 'needs_nathan' then 'working'
  when 'shipped' then 'shipped' when 'declined' then 'declined' end, notify_note = 'before feedback emails started'
where notified_status is null and created_at < now() - interval '1 hour';
select cron.schedule('feedback-reply', '*/5 0-2,11-23 * * *', $$select net.http_post(
  url := 'https://twfqqacjsthstlywiice.supabase.co/functions/v1/feedback-reply',
  body := '{}'::jsonb,
  headers := jsonb_build_object('Content-Type', 'application/json', 'x-sync-key', (select value from public.app_secrets where key = 'feedback_reply')),
  timeout_milliseconds := 60000)$$);
