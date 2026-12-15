-- Review texts sent through Podium from the company number (Nathan 2026-12-15: "tie it into Podium so the tech doesn't
-- have to give out their number"). Edge fn review-link POST {send:true}. Podium location uids go in
-- sched_settings reviews.podium_location = {"foundation": "<uid>", "pest": "<uid>"} once Nathan has the API keys.
alter table public.review_asks add column if not exists sent_via text, add column if not exists sent_at timestamptz,
  add column if not exists sent_by uuid;
