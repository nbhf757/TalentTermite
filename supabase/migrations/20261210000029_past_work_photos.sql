-- Past-work photos (Nathan 2026-12-10): the office drops before/after photos into the SharePoint folders under
-- FS-Talent General/03. Operations/Proposal Photos for Sales App (one folder per type of work). The sync-past-work
-- Edge Function copies them here every 15 minutes (pg_cron). Proposals show the folders that match the work quoted
-- on a "Our past work" page, and reps can flip through all of them on the iPad. Nothing is uploaded in the app.
create table if not exists past_work_photos (
  id uuid primary key default gen_random_uuid(),
  sp_item_id text not null unique,            -- SharePoint drive item id
  folder_key text not null,                   -- see app/src/lib/pastWork.ts FOLDERS
  name text not null,                         -- file name in SharePoint
  kind text not null check (kind in ('image', 'video')),
  storage_path text not null,                 -- path in the 'past-work' bucket
  sp_etag text,
  sp_modified timestamptz,
  bytes int,
  active boolean not null default true,
  synced_at timestamptz not null default now()
);
create index if not exists past_work_folder_idx on past_work_photos (folder_key, sp_modified desc) where active;
alter table past_work_photos enable row level security;
create policy past_work_read on past_work_photos for select to authenticated using (my_role() is not null);

-- Last sync result, for the admin screen and troubleshooting.
create table if not exists past_work_sync (
  id bigint generated always as identity primary key,
  ran_at timestamptz not null default now(),
  ok boolean not null,
  added int not null default 0,
  updated int not null default 0,
  removed int not null default 0,
  note text
);
alter table past_work_sync enable row level security;
create policy past_work_sync_read on past_work_sync for select to authenticated using (my_role() = 'admin');

insert into storage.buckets (id, name, public) values ('past-work', 'past-work', false) on conflict (id) do nothing;
create policy past_work_files_read on storage.objects for select to authenticated
  using (bucket_id = 'past-work' and public.my_role() is not null);

-- Server-only values (RLS on, no policies: only the service role and SQL can read them).
create table if not exists app_secrets (key text primary key, value text not null);
alter table app_secrets enable row level security;
insert into app_secrets (key, value) values ('sync_past_work', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')) on conflict (key) do nothing;

-- Every 15 minutes.
create extension if not exists pg_cron;
select cron.schedule('sync-past-work', '*/15 * * * *', $$select net.http_post(
  url := 'https://twfqqacjsthstlywiice.supabase.co/functions/v1/sync-past-work',
  body := '{}'::jsonb,
  headers := jsonb_build_object('Content-Type', 'application/json', 'x-sync-key', (select value from public.app_secrets where key = 'sync_past_work')),
  timeout_milliseconds := 120000)$$);
