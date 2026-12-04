-- Educational content the rep can attach to the end of a proposal (Nathan 2026-12-04): third-party documents,
-- pictures and graphs (Clemson on wood moisture, Dept. of Energy on insulation...). Source files live in
-- SharePoint 03. Operations/Proposal Photos for Sales App/Educational Content/<topic>; copies go in the private
-- storage bucket 'education' for the proposal server. item_names = price items it is suggested with.
create table if not exists edu_content (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  source text not null default '',
  topic text not null,
  item_names text[] not null default '{}',
  file_path text not null,            -- path in the 'education' bucket
  kind text not null check (kind in ('pdf', 'image')),
  sort int not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table edu_content enable row level security;
create policy edu_read on edu_content for select to authenticated using (my_role() is not null);
create policy edu_admin on edu_content for all to authenticated using (my_role() = 'admin') with check (my_role() = 'admin');
insert into storage.buckets (id, name, public) values ('education', 'education', false) on conflict (id) do nothing;
-- Admins upload the files from the app (Prices > Educational material).
create policy edu_files_admin on storage.objects for all to authenticated
  using (bucket_id = 'education' and public.my_role() = 'admin') with check (bucket_id = 'education' and public.my_role() = 'admin');
