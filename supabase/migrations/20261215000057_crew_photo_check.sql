-- Before/after photo check for crew leads (Nathan 2026-12-15: photos go to CompanyCam). Cache of the crew-photos edge
-- function: per appointment and day, the CompanyCam job found at the address and today's photo count / first / last.
-- Service role only (RLS on, no policies); the app reads it through the edge function.
create table if not exists public.crew_photo_check (
  appointment_id text not null,
  day date not null,
  project_id text,
  project_url text,
  camera text,
  photos int not null default 0,
  first_at timestamptz,
  last_at timestamptz,
  checked_at timestamptz not null default now(),
  primary key (appointment_id)
);
alter table public.crew_photo_check enable row level security;
