-- Close the ways someone without a Talent login could reach data.
-- 1. wdi_agent_inspections runs as its owner and was open to everyone. The app never reads it directly; only
--    security definer functions do, so nobody but the server needs it.
revoke all on public.wdi_agent_inspections from public, anon, authenticated;

-- 2. Internal helpers with no login check. Only agent_view() and agent_claim() (security definer) use them.
revoke execute on function public.agent_new_list_v3(date) from public, anon, authenticated;
revoke execute on function public.agent_call_stats(text, integer) from public, anon, authenticated;
revoke execute on function public.agent_phone_tag(text, text, text) from public, anon, authenticated;
grant execute on function public.agent_new_list_v3(date), public.agent_call_stats(text, integer),
  public.agent_phone_tag(text, text, text) to service_role;

-- 3. Functions the app calls after sign-in: signed-in people only.
do $$
declare f text;
begin
  foreach f in array array[
    'agent_claim(text,text,text,text,text,text)', 'agent_claim_decide(uuid,boolean,text)', 'agent_view(text,integer)',
    'fr_is_placeholder(text,text,date)', 'is_home_user()', 'is_service_manager()', 'my_agent_rep()', 'owner_home()',
    'pest_pay_viewer()', 'pest_referral_mark_paid(text,numeric,text)', 'pest_referral_pay(date,date)',
    'pest_referral_undo_paid(uuid)', 'pest_time_rule(date)', 'service_access()', 'service_view(date,date)']
  loop
    execute format('grant execute on function public.%s to authenticated, service_role', f);
    execute format('revoke execute on function public.%s from public, anon', f);
  end loop;
end $$;

-- 4. my_role() is null for a login with no active profile, and "null not in (...)" never raises. Treat null as no role.
--    Only that one expression changes; the rest of each function stays exactly as it is live.
do $$
declare f text; d text; n text;
begin
  foreach f in array array[
    'agent_claim_decide(uuid,boolean,text)', 'agent_phone_tag(text,text,text)',
    'crew_approve_stop(double precision,double precision,text)', 'wdi_growth(date)', 'wdi_recruitment()']
  loop
    d := pg_get_functiondef(('public.' || f)::regprocedure);
    n := replace(d, 'public.my_role() not in (', 'coalesce(public.my_role(), '''') not in (');
    if n = d and position('coalesce(public.my_role(), '''') not in (' in d) = 0 then
      raise exception 'role check not found in %', f;
    end if;
    execute n;
  end loop;
end $$;

-- 5. Same idea for four calls that had no profile check: a login without an active profile gets nothing back.
--    The scoreboard refresh job runs with no login at all, so it keeps working.
do $$
declare p text[]; d text;
begin
  foreach p slice 1 in array array[
    ['pest_scoreboard_as(date,date,text)', 'select public.pest_cached(''board'', p_from, p_to, p_as)',
     'select case when auth.uid() is null or public.my_role() is not null then public.pest_cached(''board'', p_from, p_to, p_as) end'],
    ['pest_game(date,date,text)', 'select public.pest_cached(''game'', p_from, p_to, p_as)',
     'select case when auth.uid() is null or public.my_role() is not null then public.pest_cached(''game'', p_from, p_to, p_as) end'],
    ['wdi_agent_for(text,text)', 'where coalesce(w.agent_name, '''') <> ''''',
     'where public.my_role() is not null and coalesce(w.agent_name, '''') <> '''''],
    ['wdi_agent_for(text,text)', 'where p_fr is not null and p_fr <> '''' and cf.customer_id = p_fr',
     'where public.my_role() is not null and p_fr is not null and p_fr <> '''' and cf.customer_id = p_fr']]
  loop
    d := pg_get_functiondef(('public.' || p[1])::regprocedure);
    if position(p[3] in d) > 0 then continue; end if;
    if position(p[2] in d) = 0 then raise exception 'text not found in %', p[1]; end if;
    execute replace(d, p[2], p[3]);
  end loop;
end $$;

-- 6. The same null slip written the other way round ("not office" when office is null), plus the pest refresh button,
--    which only checked that someone was signed in.
do $$
declare p text[]; d text;
begin
  foreach p slice 1 in array array[
    ['crew_checkoff(text,text,text[],text,text)', 'public.my_role() in (', 'coalesce(public.my_role(), '''') in ('],
    ['crew_log_materials(text,jsonb)', 'public.my_role() in (', 'coalesce(public.my_role(), '''') in ('],
    ['crew_visit_materials(text)', 'public.my_role() in (', 'coalesce(public.my_role(), '''') in ('],
    ['pest_lead_set_counts(uuid,boolean,text)', 'public.my_role() in (', 'coalesce(public.my_role(), '''') in ('],
    ['pest_refresh_today()', 'if auth.uid() is null then', 'if auth.uid() is null or public.my_role() is null then']]
  loop
    d := pg_get_functiondef(('public.' || p[1])::regprocedure);
    if position(p[3] in d) > 0 then continue; end if;
    if position(p[2] in d) = 0 then raise exception 'text not found in %', p[1]; end if;
    execute replace(d, p[2], p[3]);
  end loop;
end $$;
