-- Crew names offered as one-tap chips on the close-out screen (Nathan confirmed the crews 2026-11-20). Names only, no pay.
insert into app_settings (key, value) values ('crew_roster', jsonb_build_object('names', jsonb_build_array(
  'Nelson Clement','Mike Johnson','Michael Younger','William Silva','Jimmie Ervin','Anthony Williams','Kyle Wagoner','Zach Trimm','Ed Higgins')))
on conflict (key) do update set value = excluded.value;
