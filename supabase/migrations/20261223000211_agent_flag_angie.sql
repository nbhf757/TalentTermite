-- The 'angi' lead-site rule also rejected agents named Angie (Angie Archibald, Angie Pope), so their WDIs showed as untagged. Match the site only. LIVE Dec 23 2026.
create or replace function public.fr_flag_is_agent(code text)
returns boolean language sql immutable set search_path to 'public' as $$
  select coalesce(code, '') <> ''
    and code !~* '^\s*(client|buyer|seller|first time|1st time|mortgage|condo|not eligible|vip|price increase|pestpac|preferred|website|bad debt|tpc |tfs |bni|weston|ewell|fsbo|aref|lender|loan|refinance|referral|do not|no agent|no sale|no charge|homeowner|investor|warranty|builder|commercial|military|senior|discount|google|facebook|yelp|angi\M|angie''?s list|nextdoor|thumbtack|repeat|termite|dehumidifier)'
    and code !~* '(quote|treatment|price increase|pest control|import)'
$$;
