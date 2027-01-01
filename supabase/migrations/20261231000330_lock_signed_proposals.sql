-- Signed proposals can't be changed or deleted with a staff login, and prices, discounts and approvals on any proposal are
-- written only by the server (app checkup, Nathan 2026-12-31). The server function submit-proposal uses the service role
-- and the call list runs as its owner, so neither is affected. Safe to run twice. Undo: see the end of this file.

-- 1. Staff logins keep reading. They write only what the app's own buttons write: lost, void, follow-up date, ticket number.
revoke insert, update, delete, truncate on public.proposals, public.proposal_lines, public.signatures, public.drawings,
  public.inspection_answers, public.inspection_header from anon, authenticated;
grant update (status, lost_at, lost_reason, voided_at, void_reason, sign_token_hash,
  follow_up_on, follow_up_note, follow_up_set_by, follow_up_set_at, fr_ticket_id) on public.proposals to authenticated;

-- 2. With those, a signed proposal stays signed, nothing is marked signed without a signature, and a signing link can only be turned off.
create or replace function public.proposal_signed_lock() returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user not in ('anon', 'authenticated') then return new; end if;
  if old.status = 'signed' and (new.status, new.lost_at, new.lost_reason, new.voided_at, new.void_reason, new.sign_token_hash)
      is distinct from (old.status, old.lost_at, old.lost_reason, old.voided_at, old.void_reason, old.sign_token_hash) then
    raise exception 'Proposal #% is signed, so it can''t be changed.', old.number using errcode = 'P0001';
  end if;
  if new.status is distinct from old.status and new.status not in ('lost', 'void') then
    raise exception 'Only a signature can mark a proposal signed or sent.' using errcode = 'P0001';
  end if;
  if new.sign_token_hash is distinct from old.sign_token_hash and new.sign_token_hash is not null then
    raise exception 'Signing links are made by the server.' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function public.proposal_signed_lock() from public, anon, authenticated;
create or replace trigger proposals_signed_lock before update on public.proposals
  for each row execute function public.proposal_signed_lock();

-- Undo:
-- drop trigger proposals_signed_lock on public.proposals; drop function public.proposal_signed_lock();
-- revoke update on public.proposals from authenticated;
-- grant insert, update, delete on public.proposals, public.proposal_lines, public.signatures, public.drawings,
--   public.inspection_answers, public.inspection_header to authenticated;
