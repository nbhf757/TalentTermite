-- WDI inspections in the app (Nathan 2026-12-03). Pre-listing = NPMA-33 + Moisture form + 27-point + a report for the
-- listing agent (must fix / borderline / home-inspector items, with prices). Buyer side = NPMA-33 + Moisture only.
-- Always Talent Pest Control. Fee $110 unless discounted (e.g. Corry), billed to whoever ordered it, paid at closing.
-- Nathan cleared reproducing the NPMA-33 form. Updated reports after treatment stay with the office for now.

create table if not exists wdi_inspections (
  id uuid primary key default gen_random_uuid(),
  number serial unique,
  client_ref uuid not null unique,
  kind text not null check (kind in ('prelisting','buyer')),
  customer_id uuid references customers(id),
  inspector_id uuid not null references profiles(id),
  inspector_name text not null,
  inspector_license text not null,
  inspected_on date not null,
  ordered_by text check (ordered_by in ('buyer','seller')),
  agent_name text, agent_email text, agent_phone text,
  fee numeric(8,2) not null default 110,
  fee_note text,
  npma jsonb not null,
  moisture jsonb not null,
  report jsonb,                     -- pre-listing report blocks as sent
  answers jsonb,                    -- 27-point answers (pre-listing)
  app_draft jsonb,
  pdf_paths jsonb not null default '{}',
  fr_document_ids jsonb not null default '{}',
  emailed_to text[] not null default '{}',
  notes text,
  created_at timestamptz not null default now()
);
alter table wdi_inspections enable row level security;
-- Written only by the submit-wdi function (service role). Staff can read.
create policy wdi_read on wdi_inspections for select to authenticated using (my_role() in ('rep','manager','office','admin'));

alter table fr_sync_log add column if not exists wdi_id uuid references wdi_inspections(id) on delete set null;

-- Inspector license numbers printed on the forms, by the inspector's full name as it is on their login.
insert into app_settings (key, value) values ('wdi_licenses', '{"licenses": {
  "William Rodriguez": "179608", "John Tessier": "112238C", "Tyler Jackson": "165160", "Tyler Jacson": "165160", "Chuck Roach": "37195"
}}'::jsonb) on conflict (key) do update set value = excluded.value;
