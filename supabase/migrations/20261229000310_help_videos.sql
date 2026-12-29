-- How-to videos in Help (Nathan 2026-12-29): short videos on using the app, added over time. Admins add, edit and remove
-- them in Help > Videos. Files live in the private 'help-videos' bucket; a longer video can be a web link instead.
create table if not exists help_videos (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) > 0),
  about text not null default '',
  roles text[] not null default '{}',        -- who sees it (profiles.role); empty = everyone. Admins always see all.
  file_path text unique,                     -- path in the 'help-videos' bucket, or
  link text check (link ~* '^https://'),     -- a web address that opens in a new tab
  seconds int,
  sort int not null default 0,
  active boolean not null default true,      -- off = hidden from everyone but admins
  created_at timestamptz not null default now(),
  check ((file_path is null) <> (link is null))
);
alter table help_videos enable row level security;
create policy help_videos_read on help_videos for select to authenticated
  using (my_role() = 'admin' or (active and my_role() is not null and (roles = '{}' or my_role() = any (roles))));
create policy help_videos_admin on help_videos for all to authenticated
  using (my_role() = 'admin') with check (my_role() = 'admin');

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('help-videos', 'help-videos', false, 52428800, array['video/mp4', 'video/quicktime'])
  on conflict (id) do nothing;
create policy help_video_files_admin on storage.objects for all to authenticated
  using (bucket_id = 'help-videos' and public.my_role() = 'admin') with check (bucket_id = 'help-videos' and public.my_role() = 'admin');
-- Anyone else can open a file only when they can see its row (help_videos RLS applies inside the subquery).
create policy help_video_files_read on storage.objects for select to authenticated
  using (bucket_id = 'help-videos' and exists (select 1 from public.help_videos v where v.file_path = storage.objects.name));

insert into app_secrets (key, value) select 'add_help_video', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
  where not exists (select 1 from app_secrets where key = 'add_help_video');
