-- Open proposals from outside the app (Nathan 2026-12-14: "we are moving all open proposals, not just app proposals,
-- under the sales category"). SmarterLaunch and ArcSite are only reachable from PC1005's desktop connectors, so a
-- PC1005 scheduled task copies their OPEN proposals here (read-only toward both). The app lists them under
-- Sales > Open proposals next to the app's own. Each run replaces that source's rows, so won/lost ones drop off.
create table if not exists public.outside_proposals (
  source text not null check (source in ('smarterlaunch', 'arcsite')),
  external_id text not null,
  customer text, address text, rep text,
  amount numeric(12,2), sent_at date, status text, url text,
  fr_customer_id text,
  synced_at timestamptz not null default now(),
  primary key (source, external_id)
);
alter table public.outside_proposals enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'outside_proposals' and policyname = 'outside_proposals_read') then
    create policy outside_proposals_read on public.outside_proposals for select using (public.my_role() in ('office', 'manager', 'admin'));
  end if;
end $$;
-- No insert/update/delete policy: only the PC1005 sync (service role) writes.
