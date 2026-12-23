-- John gets an email whenever a proposal is saved at 10% off or more, military included (Nathan 2026-12-23).
-- One email per proposal and percent. Change who gets it or the percent in app_settings.discount_alert.
alter table public.proposals add column if not exists discount_alerted_pct numeric(5,2);
insert into public.app_settings (key, value) values ('discount_alert', '{"to":["johntessier@talenttermite.com"],"min_pct":10}')
  on conflict (key) do nothing;

create or replace function public.discount_alert_call() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.discount_pct >= coalesce((select (value->>'min_pct')::numeric from public.app_settings where key = 'discount_alert'), 10) then
    perform net.http_post(url := 'https://twfqqacjsthstlywiice.supabase.co/functions/v1/discount-alert', body := jsonb_build_object('id', new.id));
  end if;
  return null;
exception when others then
  raise warning 'discount alert: %', sqlerrm; -- never blocks saving a proposal
  return null;
end $$;
revoke all on function public.discount_alert_call() from public, anon, authenticated;

drop trigger if exists discount_alert on public.proposals;
create trigger discount_alert after insert or update of discount_pct on public.proposals
  for each row when (new.discount_pct > 0 and new.discount_pct is distinct from new.discount_alerted_pct)
  execute function public.discount_alert_call();
