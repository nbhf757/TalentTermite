-- Matt Thornton feedback (Dec 17 2026): "I completed a stop, but it does not show on the app so I can send the review link."
-- The app only saw FieldRoutes every 30 minutes (40-day window). Now:
--  1) today's appointments are re-pulled every 10 minutes during the work day (small, today only), and
--  2) the tech can ask for a fresh pull from the app (pest_refresh_today), at most once every 2 minutes for everyone.
create or replace function public.sched_sync_today() returns bigint
language sql security definer set search_path = public as $$
  select public.sched_call(jsonb_build_object('mode','appts',
    'from', (now() at time zone 'America/New_York')::date::text,
    'to',   (now() at time zone 'America/New_York')::date::text)) $$;
revoke all on function public.sched_sync_today() from public, anon, authenticated;

create or replace function public.pest_refresh_today() returns jsonb
language plpgsql security definer set search_path = public as $$
declare last timestamptz := (select (value->>'at')::timestamptz from sched_settings where key = 'pest_refresh_last');
begin
  if auth.uid() is null then raise exception 'Sign in again.'; end if;
  if last is not null and now() - last < interval '2 minutes' then
    return jsonb_build_object('started', false, 'wait', ceil(extract(epoch from (last + interval '2 minutes' - now()))));
  end if;
  insert into sched_settings(key, value) values ('pest_refresh_last', jsonb_build_object('at', now()))
    on conflict (key) do update set value = excluded.value;
  perform public.sched_sync_today();
  return jsonb_build_object('started', true);
end $$;
revoke all on function public.pest_refresh_today() from public, anon;
grant execute on function public.pest_refresh_today() to authenticated;

select cron.schedule('sched-appts-today', '5,15,25,35,45,55 11-23 * * 1-6', 'select public.sched_sync_today()');
