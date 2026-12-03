-- Correct and re-issue WDI reports (Nathan 2026-12-03). Office, manager or admin reopens a saved WDI in the app, fixes
-- it and re-issues: the row is updated in place, the old version is kept in revisions, and the PDFs are rebuilt marked
-- "Revised". The inspector's signature is stored at wdi/<number>/sig.png when first saved so re-issues can reuse it.
alter table wdi_inspections add column if not exists revision int not null default 0;
alter table wdi_inspections add column if not exists revisions jsonb not null default '[]';  -- [{rev, at, by, by_name, reason, client_ref, prior:{...}}]
alter table wdi_inspections add column if not exists revised_at timestamptz;
