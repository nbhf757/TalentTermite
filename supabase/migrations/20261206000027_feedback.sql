-- Rep feedback loop (Nathan 2026-12-06). Every screen has a Feedback button: the rep types or dictates a note, the app
-- adds a screenshot, the screen, the proposal and who sent it. The submit-feedback Edge Function saves the row here
-- (screenshot in the private 'feedback' bucket) and opens a GitHub issue. The scheduled triage run then sorts each note
-- (bug / tweak / feature / pricing), moves its status along, and writes the rep-facing answer in `response`.
-- Reps see their own notes and status in the app; admins see all of them.
create table if not exists feedback (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  user_id uuid not null references auth.users(id),
  user_name text not null default '',
  user_role text not null default '',
  message text not null check (length(trim(message)) between 1 and 4000),
  screen text not null default '',              -- e.g. 'Work', 'Proposal', 'WDIs'
  proposal_ref text,                            -- proposal number or the on-device client_ref
  context jsonb not null default '{}',          -- device, app build, screen size
  screenshot_path text,                         -- path in the 'feedback' bucket
  client_ref uuid unique,                       -- set by the app so a retry never makes a second note
  status text not null default 'received'
    check (status in ('received', 'in_progress', 'shipped', 'needs_nathan', 'declined')),
  category text check (category in ('bug', 'tweak', 'feature', 'pricing')),
  response text,                                -- what the rep sees: "here's what changed" or why not
  github_issue_number int,
  github_issue_url text,
  pr_url text,
  shipped_at timestamptz,
  conflicts_with uuid references feedback(id), -- two reps asking for opposite things: flagged to Nathan, not picked
  triage_notes text                             -- internal, not shown to reps
);
create index if not exists feedback_user_idx on feedback (user_id, created_at desc);
create index if not exists feedback_open_idx on feedback (status) where status in ('received', 'in_progress', 'needs_nathan');

alter table feedback enable row level security;
-- Reps read their own notes; admins read all. Writes go through the Edge Function / triage (service role) only.
create policy feedback_read on feedback for select to authenticated
  using (my_role() is not null and (user_id = auth.uid() or my_role() = 'admin'));
-- Admins can change status/response from the app later without the triage run.
create policy feedback_admin_update on feedback for update to authenticated
  using (my_role() = 'admin') with check (my_role() = 'admin');

create or replace function feedback_touch() returns trigger language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  if new.status = 'shipped' and old.status is distinct from 'shipped' then new.shipped_at := coalesce(new.shipped_at, now()); end if;
  return new;
end $$;
create trigger feedback_touch before update on feedback for each row execute function feedback_touch();

-- Screenshots: private bucket, written by the Edge Function; reps can view their own, admins all.
insert into storage.buckets (id, name, public) values ('feedback', 'feedback', false) on conflict (id) do nothing;
create policy feedback_files_read on storage.objects for select to authenticated
  using (bucket_id = 'feedback' and (public.my_role() = 'admin' or (storage.foldername(name))[1] = auth.uid()::text));
