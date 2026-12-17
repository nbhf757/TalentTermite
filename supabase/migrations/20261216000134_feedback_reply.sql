-- "Your suggestion was heard" emails (Nathan 2026-12-16): edge fn feedback-reply emails the person who left feedback.
-- Columns record what was last sent. Existing notes are marked as already told, so turning this on emails only new steps.
alter table public.feedback add column if not exists notified_status text;
alter table public.feedback add column if not exists notified_at timestamptz;
alter table public.feedback add column if not exists notify_note text;
update public.feedback set notified_status = case status when 'received' then 'heard' when 'in_progress' then 'working' when 'needs_nathan' then 'working'
  when 'shipped' then 'shipped' when 'declined' then 'declined' end, notify_note = 'before feedback emails started'
where notified_status is null;
insert into public.app_secrets (key, value) values ('feedback_reply', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')) on conflict (key) do nothing;
