-- ArcSite proposals mostly arrive without a FieldRoutes customer id (197 of 1,845 on Dec 16).
-- Fill it from the street address when exactly one FieldRoutes customer has that street line.
create or replace function public.street_key(a text) returns text language sql immutable as $$
  select nullif(lower(regexp_replace(trim(split_part(coalesce(a, ''), ',', 1)), '\s+', ' ', 'g')), '')
$$;

create index if not exists sched_customers_street_key on public.sched_customers (public.street_key(address));

create or replace function public.outside_proposal_fill_customer() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare k text := public.street_key(new.address); ids text[];
begin
  if new.fr_customer_id is null and k is not null then
    select array_agg(distinct customer_id) into ids from public.sched_customers where public.street_key(address) = k;
    if array_length(ids, 1) = 1 then new.fr_customer_id := ids[1]; end if;
  end if;
  return new;
end $$;

create or replace trigger outside_proposals_history_fill before insert or update on public.outside_proposals_history
  for each row execute function public.outside_proposal_fill_customer();

create or replace trigger outside_proposals_fill before insert or update on public.outside_proposals
  for each row execute function public.outside_proposal_fill_customer();

-- One-time fill for rows already there (the trigger does the matching).
update public.outside_proposals_history set fr_customer_id = fr_customer_id where fr_customer_id is null;
update public.outside_proposals set fr_customer_id = fr_customer_id where fr_customer_id is null;
