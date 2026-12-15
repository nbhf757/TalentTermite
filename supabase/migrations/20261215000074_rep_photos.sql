-- Rep photos for the customer (Nathan 2026-12-15): the rep takes or picks photos of things at this home, adds a note,
-- and they go on the proposal / pre-listing report under "What we saw". Private bucket; each rep uploads to their own
-- folder (<user id>/<ms>-<n>.jpg). Everyone signed in to the app can view them (office reopening a proposal or WDI);
-- the PDFs are made by submit-proposal / submit-wdi with the service role.
insert into storage.buckets(id, name, public) values ('rep-photos', 'rep-photos', false) on conflict (id) do nothing;

create policy rep_photos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'rep-photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy rep_photos_read on storage.objects for select to authenticated
  using (bucket_id = 'rep-photos' and ((storage.foldername(name))[1] = auth.uid()::text or public.my_role() is not null));
create policy rep_photos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'rep-photos' and (storage.foldername(name))[1] = auth.uid()::text);
