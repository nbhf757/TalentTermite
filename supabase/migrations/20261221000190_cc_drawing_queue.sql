-- Drawing to CompanyCam (Nathan 2026-12-21): every drawing picture sent to a home's CompanyCam job is logged here, and
-- one whose address has no CompanyCam job yet waits here (sent_at null) until the hourly retry finds the job.
-- Written only by the cc-drawing and submit-proposal functions (service role); no app access.
create table if not exists public.cc_drawing_queue (
  id uuid primary key default gen_random_uuid(),
  proposal_id uuid references public.proposals(id) on delete set null,
  bucket text not null,
  path text not null,
  address text not null,
  city text,
  caption text not null,
  created_by uuid,
  created_at timestamptz not null default now(),
  tries int not null default 0,
  last_try timestamptz,
  last_error text,
  sent_at timestamptz,
  cc_project_id text,
  cc_photo_id text
);
create index if not exists cc_drawing_queue_waiting on public.cc_drawing_queue (created_at) where sent_at is null;
alter table public.cc_drawing_queue enable row level security;

select cron.schedule('cc-drawing-retry', '17 * * * *', $$select net.http_post(url := 'https://twfqqacjsthstlywiice.supabase.co/functions/v1/cc-drawing', headers := jsonb_build_object('Content-Type','application/json','x-sync-key',(select value from public.app_secrets where key='gps_sync')), body := '{"action":"retry"}'::jsonb, timeout_milliseconds := 120000)$$);
