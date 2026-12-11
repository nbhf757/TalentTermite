-- Job board after "sold" (Nathan 2026-12-11, architecture plan Phase 1).
-- One row per signed proposal: where the job is (stage), when it got there (stage_times), and the readiness checklist
-- the office works through before scheduling. Office, managers and admins edit; crews never see it.
-- Stages: sold -> materials -> ready -> scheduled -> in_progress -> closed -> costed.
-- The crew close-out moves a job to 'closed' automatically; everything else is moved by the office.

create table if not exists job_progress (
  proposal_id uuid primary key references proposals(id) on delete cascade,
  stage text not null default 'sold'
    check (stage in ('sold','materials','ready','scheduled','in_progress','closed','costed')),
  stage_times jsonb not null default '{}',      -- { stage: iso timestamp } when the job first reached each stage
  checklist jsonb not null default '{}',        -- { financing, deposit, permit, materials_ordered, materials_received: boolean }
  scheduled_date date,
  notes text,
  updated_by uuid references profiles(id) default auth.uid(),
  updated_at timestamptz not null default now()
);
alter table job_progress enable row level security;
create policy job_progress_rw on job_progress for all to authenticated
  using (my_role() in ('office','manager','admin')) with check (my_role() in ('office','manager','admin'));

-- Stamp the time a job first reaches each stage, and who moved it.
create or replace function public.job_progress_stamp() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.stage is distinct from old.stage then
    if not (new.stage_times ? new.stage) then
      new.stage_times := new.stage_times || jsonb_build_object(new.stage, now());
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger job_progress_stamp before insert or update on job_progress for each row execute function public.job_progress_stamp();

-- Every signed proposal gets a board row (backfill now, and on signing from here on).
insert into job_progress (proposal_id, stage, stage_times, updated_by)
select p.id, case when j.proposal_id is not null then 'closed' else 'sold' end,
       jsonb_build_object('sold', p.signed_at) || case when j.proposal_id is not null then jsonb_build_object('closed', j.submitted_at) else '{}'::jsonb end,
       null
from proposals p left join job_closeout j on j.proposal_id = p.id
where p.status = 'signed'
on conflict (proposal_id) do nothing;

create or replace function public.job_progress_on_sign() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'signed' and (tg_op = 'INSERT' or old.status is distinct from 'signed') then
    insert into job_progress (proposal_id, stage, stage_times, updated_by)
    values (new.id, 'sold', jsonb_build_object('sold', coalesce(new.signed_at, now())), null)
    on conflict (proposal_id) do nothing;
  end if;
  return new;
end $$;
create trigger proposals_job_progress after insert or update of status on proposals
  for each row execute function public.job_progress_on_sign();

-- Crew close-out moves the job to 'closed' (never backwards from 'costed').
create or replace function public.job_progress_on_closeout() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into job_progress (proposal_id, stage, updated_by) values (new.proposal_id, 'closed', null)
  on conflict (proposal_id) do update set stage = 'closed' where job_progress.stage <> 'costed';
  return new;
end $$;
create trigger job_closeout_progress after insert on job_closeout
  for each row execute function public.job_progress_on_closeout();
