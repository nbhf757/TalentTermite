-- FieldRoutes allows 5,000 reads a day (Nathan 2026-12-31). Each sync run saves how many requests it made and FieldRoutes' own running
-- total for the day, so we can see the real number and how much of it is not ours. Server only: no app access.
create table if not exists public.fr_read_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  fn text not null, mode text, calls int not null, read_today int
);
alter table public.fr_read_log enable row level security;
revoke all on public.fr_read_log from anon, authenticated;
create index if not exists fr_read_log_at on public.fr_read_log (at);
