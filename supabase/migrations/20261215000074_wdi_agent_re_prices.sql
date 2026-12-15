-- WDI walkthrough feedback (Nathan 2026-12-15).
-- 1. Real estate prices: a WDI (and a repair proposal paid at closing) uses re_unit_price when it is set.
--    re_only items (Sentricon RE) show only there.
alter table public.price_items add column if not exists re_unit_price numeric;
alter table public.price_items add column if not exists re_only boolean not null default false;
-- From Nathan's "Talent Termite RE Pricing (9/17/2025)" sheet. Only prices that differ from the regular book.
update public.price_items p set re_unit_price = v.re
from (values
  ('Termidor HE Termite Treatment', 8.10),
  ('Fungus/Beetle Treatment', 0.75),
  ('DSV Fog (under 1,500 sq ft)', 275),
  ('DSV Fog (over 1,500 sq ft)', 360),
  ('Vapor Barrier (10 mil), staked', 1.10),
  ('Vapor Barrier Removal Only', 0.45),
  ('Dehumidifier (with electrician)', 3190),
  ('Dehumidifier (no outlet needed)', 2750),
  ('Vent Covers', 38.50),
  ('Sump Pump (with electrician)', 2860),
  ('French Drain (outside)', 27.50),
  ('Screen Crawl Vents', 35),
  ('Floor Joist 2x8x16', 225), ('Floor Joist 2x10x16', 225), ('Floor Joist 2x12x12', 225), ('Floor Joist 2x12x16', 225),
  ('Beam', 525),
  ('Crawl Space Insulation Removal', 1.35)
) as v(name, re) where p.name = v.name;

-- Sentricon RE: $1,400 install with one year of coverage, then sold to the buyer. Only on WDIs / closing proposals.
insert into public.price_items (section, name, description, unit, qty_source, unit_price, active, sort_order, re_only, rep_notes)
select 'pest', 'Sentricon Real Estate (install + 1 year)',
  'Sentricon termite bait system installed, with one year of monitoring and coverage. Inspection at 6 months. After the first year the buyer becomes responsible for the renewal.',
  'lump', 'manual', 1400, true, coalesce((select max(sort_order) from public.price_items where section = 'pest'), 0) + 1, true,
  'Real estate only (with termites). After closing, sell the buyer the ongoing Sentricon renewal.'
where not exists (select 1 from public.price_items where name = 'Sentricon Real Estate (install + 1 year)');
-- Termidor on a slab home (Nathan 2026-12-15): slab is a foundation type and takes less product
-- (Termidor HE = 2 gal finished per 10 ln ft), $6.60/lf RE, $425 minimum. Real estate only until a regular price is set.
insert into public.price_items (section, name, description, unit, qty_source, unit_price, re_unit_price, min_price, active, sort_order, re_only, rep_notes)
select 'pest', 'Termidor HE Termite Treatment (slab)',
  'Termidor HE liquid termite treatment around a slab foundation.',
  'lf', 'exterior_lf', 6.60, 6.60, 425, true, coalesce((select sort_order from public.price_items where name = 'Termidor HE Termite Treatment'), 0), true,
  'Slab homes only: less product than a crawl space (Termidor HE = 2 gal finished per 10 ln ft).'
where not exists (select 1 from public.price_items where name = 'Termidor HE Termite Treatment (slab)');

-- 2. Fungus treatment goes under Moisture on the Work step.
update public.price_items set section = 'moisture' where name = 'Fungus/Beetle Treatment';

-- 3. Agent for a property: the last WDI on that customer or address, else the newest agent flag on the
--    FieldRoutes customer (email and phone from re_agents or an earlier WDI with that agent).
create or replace function public.wdi_agent_for(p_fr text, p_address text)
returns table(name text, email text, phone text, source text)
language sql stable security definer set search_path = public as $$
  with last_wdi as (
    select w.agent_name, w.agent_email, w.agent_phone
    from wdi_inspections w join customers c on c.id = w.customer_id
    where coalesce(w.agent_name, '') <> ''
      and ((p_fr is not null and p_fr <> '' and c.fr_customer_id = p_fr)
        or (coalesce(trim(p_address), '') <> '' and lower(trim(c.address)) = lower(trim(p_address))))
    order by w.created_at desc limit 1
  ), flag as (
    select f.code as agent_name, f.flag_id
    from fr_customer_flags cf join fr_flags f on f.flag_id = cf.flag_id
    where p_fr is not null and p_fr <> '' and cf.customer_id = p_fr and fr_flag_is_agent(f.code)
    order by f.flag_id::int desc limit 1
  ), flag_contact as (
    select fl.agent_name,
      coalesce(a.email, (select w.agent_email from wdi_inspections w where lower(w.agent_name) = lower(fl.agent_name) and w.agent_email is not null order by w.created_at desc limit 1)) as email,
      coalesce(a.phone, (select w.agent_phone from wdi_inspections w where lower(w.agent_name) = lower(fl.agent_name) and w.agent_phone is not null order by w.created_at desc limit 1)) as phone
    from flag fl left join re_agents a on a.fr_flag_id::text = fl.flag_id
  )
  select agent_name, agent_email, agent_phone, 'last WDI' from last_wdi
  union all
  select agent_name, email, phone, 'FieldRoutes agent flag' from flag_contact where not exists (select 1 from last_wdi)
  limit 1;
$$;
revoke all on function public.wdi_agent_for(text, text) from public, anon;
grant execute on function public.wdi_agent_for(text, text) to authenticated;
