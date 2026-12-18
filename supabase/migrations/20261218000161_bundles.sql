-- Bundle packages (Ricky's feedback, Nathan 2026-12-18 chose "You set bundles, reps pick"): whoever edits prices builds
-- a package of price items (e.g. poly + sanitize + borate + dehu); the rep adds the whole thing with one tap and the
-- customer sees it as one package with one price. Items are priced as usual (no bundle discount).
create table if not exists public.bundles (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  pitch text,
  item_ids uuid[] not null default '{}',
  sort_order int not null default 100,
  active boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.bundles enable row level security;
create policy bundles_read on public.bundles for select using (my_role() = any (array['rep','manager','office','admin']));
create policy bundles_admin on public.bundles for all using (can_edit_prices()) with check (can_edit_prices());
grant select, insert, update, delete on public.bundles to authenticated;
