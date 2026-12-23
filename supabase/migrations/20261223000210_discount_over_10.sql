-- Discounts over 10% are allowed with an approver (Nathan 2026-12-23), e.g. an incentive on top of a military discount.
-- submit-proposal refuses over 10% without one. APPLY BEFORE submit-proposal is redeployed.
alter table public.proposals drop constraint proposals_discount_pct_check;
alter table public.proposals add constraint proposals_discount_pct_check check (discount_pct between 0 and 100);
alter table public.proposals add constraint proposals_discount_over_10_approved
  check (discount_pct <= 10 or (discount_approval = 'approved' and coalesce(discount_approver_name, '') <> ''));
