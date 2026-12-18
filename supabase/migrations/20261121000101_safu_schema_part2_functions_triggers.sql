-- ---------- Helper functions (used by policies) ----------
-- SECURITY DEFINER with an empty search_path: every name below is schema-qualified.

create or replace function public.safu_role()
returns public.user_role
language sql stable security definer set search_path = ''
as $$
  select p.role from public.profiles p where p.id = (select auth.uid());
$$;

create or replace function public.is_staff()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(public.safu_role() = 'staff', false);
$$;

create or replace function public.is_age_verified()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.age_verified_at is not null
  );
$$;

create or replace function public.is_deal_party(p_deal_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.deals d
    where d.id = p_deal_id
      and (select auth.uid()) in (d.buyer_id, d.seller_id)
  );
$$;

create or replace function public.shares_deal_with(p_other_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.deals d
    where (d.buyer_id = (select auth.uid()) and d.seller_id = p_other_id)
       or (d.seller_id = (select auth.uid()) and d.buyer_id = p_other_id)
  );
$$;

-- Staff may open a deal's evidence only when a dispute exists on it.
create or replace function public.staff_can_access_deal(p_deal_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.is_staff()
         and exists (select 1 from public.disputes x where x.deal_id = p_deal_id);
$$;

create or replace function public.can_read_listing(p_listing_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.listings l
    where l.id = p_listing_id
      and (   l.status = 'active'
           or l.seller_id = (select auth.uid())
           or public.is_staff()
           or exists (select 1 from public.deals d
                      where d.listing_id = l.id and d.buyer_id = (select auth.uid())))
  );
$$;

create or replace function public.owns_editable_listing(p_listing_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.listings l
    where l.id = p_listing_id
      and l.seller_id = (select auth.uid())
      and l.status in ('draft', 'pending_review')
  );
$$;

-- ---------- Trigger functions ----------

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Creates the profile when a Supabase Auth user signs up. Only buyer or seller can be
-- requested at signup. Staff accounts are promoted by an administrator, never by the client.
create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, role, display_name)
  values (
    new.id,
    case when new.raw_user_meta_data ->> 'role' = 'seller'
         then 'seller'::public.user_role
         else 'buyer'::public.user_role end,
    coalesce(nullif(btrim(left(new.raw_user_meta_data ->> 'display_name', 80)), ''), 'SAFU user')
  );
  return new;
end;
$$;

-- Guards every insert and update on deals: valid parties, fixed core fields,
-- and only the legal state transitions of the 8-stage protocol.
create or replace function public.deals_guard()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_buyer_role     public.user_role;
  v_seller_role    public.user_role;
  v_listing_seller uuid;
  v_listing_price  bigint;
begin
  if tg_op = 'INSERT' then
    select p.role into v_buyer_role  from public.profiles p where p.id = new.buyer_id;
    select p.role into v_seller_role from public.profiles p where p.id = new.seller_id;
    select l.seller_id, l.price_centavos into v_listing_seller, v_listing_price
      from public.listings l where l.id = new.listing_id;

    if v_buyer_role is distinct from 'buyer' then
      raise exception 'The buyer of a deal must have the buyer role' using errcode = 'SF010';
    end if;
    if v_seller_role is distinct from 'seller' then
      raise exception 'The seller of a deal must have the seller role' using errcode = 'SF010';
    end if;
    if v_listing_seller is distinct from new.seller_id then
      raise exception 'The deal seller must own the listing' using errcode = 'SF010';
    end if;
    if v_listing_price is distinct from new.amount_centavos then
      raise exception 'The deal amount must equal the listing price' using errcode = 'SF010';
    end if;
    if new.status <> 'AWAITING_FUNDING' then
      raise exception 'A new deal must start as AWAITING_FUNDING' using errcode = 'SF011';
    end if;
    return new;
  end if;

  -- UPDATE
  if new.listing_id <> old.listing_id or new.buyer_id <> old.buyer_id
     or new.seller_id <> old.seller_id or new.amount_centavos <> old.amount_centavos then
    raise exception 'listing, buyer, seller and amount of a deal cannot be changed'
      using errcode = 'SF010';
  end if;

  if new.status <> old.status then
    if not ((old.status::text || '>' || new.status::text) = any (array[
      'AWAITING_FUNDING>ESCROW_HELD',
      'AWAITING_FUNDING>CANCELLED',
      'ESCROW_HELD>PROOF_VERIFIED',
      'ESCROW_HELD>REFUNDED',
      'PROOF_VERIFIED>SHIPPED',
      'PROOF_VERIFIED>REFUNDED',
      'SHIPPED>DELIVERED',
      'DELIVERED>WARRANTY',
      'WARRANTY>RELEASED',
      'WARRANTY>NEGOTIATION',
      'NEGOTIATION>SETTLED',
      'NEGOTIATION>STAFF_ARBITRATION',
      'STAFF_ARBITRATION>SETTLED',
      'STAFF_ARBITRATION>RELEASED',
      'STAFF_ARBITRATION>RETURN_IN_TRANSIT',
      'RETURN_IN_TRANSIT>RETURN_INSPECTION',
      'RETURN_INSPECTION>REFUNDED',
      'RETURN_INSPECTION>SETTLED'
    ])) then
      raise exception 'Illegal deal transition % to %', old.status, new.status
        using errcode = 'SF011';
    end if;
  end if;
  return new;
end;
$$;

-- Writes every deal creation and status change to the append-only audit log.
create or replace function public.deals_audit()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.deal_events (deal_id, actor_id, event_type, to_status, detail)
    values (new.id, (select auth.uid()), 'deal_created', new.status,
            jsonb_build_object('amount_centavos', new.amount_centavos));
  elsif new.status <> old.status then
    insert into public.deal_events (deal_id, actor_id, event_type, from_status, to_status)
    values (new.id, (select auth.uid()), 'status_changed', old.status, new.status);
  end if;
  return null;
end;
$$;

create or replace function public.deal_events_immutable()
returns trigger
language plpgsql
as $$
begin
  raise exception 'deal_events is append-only' using errcode = 'SF012';
end;
$$;

-- A review's proposal can never be edited. Only the approval fields (and applied_at) change.
create or replace function public.dispute_reviews_guard()
returns trigger
language plpgsql
as $$
begin
  if new.dispute_id <> old.dispute_id
     or new.proposed_by <> old.proposed_by
     or new.proposed_outcome <> old.proposed_outcome
     or new.proposed_discount_bps is distinct from old.proposed_discount_bps
     or new.proposed_minor_cosmetic <> old.proposed_minor_cosmetic
     or new.proposed_notes is distinct from old.proposed_notes
     or new.proposed_at <> old.proposed_at then
    raise exception 'A proposed review cannot be edited' using errcode = 'SF012';
  end if;
  if old.approval_decision is not null
     and (new.approved_by is distinct from old.approved_by
          or new.approval_decision is distinct from old.approval_decision
          or new.approved_at is distinct from old.approved_at) then
    raise exception 'A decided review cannot be changed' using errcode = 'SF012';
  end if;
  return new;
end;
$$;

-- ---------- Triggers ----------
create trigger profiles_set_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();
create trigger listings_set_updated_at before update on public.listings
  for each row execute function public.set_updated_at();
create trigger deals_set_updated_at before update on public.deals
  for each row execute function public.set_updated_at();

create trigger deals_guard_trg before insert or update on public.deals
  for each row execute function public.deals_guard();
create trigger deals_audit_trg after insert or update on public.deals
  for each row execute function public.deals_audit();

create trigger deal_events_no_update before update or delete on public.deal_events
  for each row execute function public.deal_events_immutable();
create trigger dispute_reviews_guard_trg before update on public.dispute_reviews
  for each row execute function public.dispute_reviews_guard();

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- Four-Eyes functions (called by the staff dashboard) ----------
-- Error codes: SF001 not staff | SF002 invalid state or not found | SF003 discount over cap
--              SF004 Four-Eyes rule violated

-- Step 1: staff member A prepares the outcome for a case.
create or replace function public.propose_review(
  p_dispute_id     uuid,
  p_outcome        text,
  p_discount_bps   integer default null,
  p_minor_cosmetic boolean default false,
  p_notes          text    default null
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid       uuid := (select auth.uid());
  v_status    public.deal_status;
  v_cap       integer;
  v_minor_cap integer;
  v_review_id uuid;
begin
  if v_uid is null or not public.is_staff() then
    raise exception 'Only staff can prepare a review' using errcode = 'SF001';
  end if;

  select dl.status into v_status
    from public.disputes dsp
    join public.deals dl on dl.id = dsp.deal_id
   where dsp.id = p_dispute_id
     for update of dl;
  if not found then
    raise exception 'Dispute not found' using errcode = 'SF002';
  end if;

  if p_outcome in ('discount', 'reject_claim', 'return_ordered') then
    if v_status <> 'STAFF_ARBITRATION' then
      raise exception 'Outcome % needs the deal to be in STAFF_ARBITRATION', p_outcome
        using errcode = 'SF002';
    end if;
  elsif p_outcome in ('full_refund', 'restocking_settlement') then
    if v_status <> 'RETURN_INSPECTION' then
      raise exception 'Outcome % needs the deal to be in RETURN_INSPECTION', p_outcome
        using errcode = 'SF002';
    end if;
  else
    raise exception 'Unknown outcome %', p_outcome using errcode = 'SF002';
  end if;

  if p_outcome = 'discount' then
    select s.discount_cap_bps, s.minor_credit_cap_bps into v_cap, v_minor_cap
      from public.safu_settings s where s.id;
    if p_discount_bps is null or p_discount_bps < 1 then
      raise exception 'A discount outcome needs a discount of at least 1 basis point'
        using errcode = 'SF003';
    end if;
    if p_discount_bps > v_cap then
      raise exception 'Discount % bps is above the cap of % bps', p_discount_bps, v_cap
        using errcode = 'SF003';
    end if;
    if p_minor_cosmetic and p_discount_bps > v_minor_cap then
      raise exception 'A minor or cosmetic issue earns a small credit only (max % bps)', v_minor_cap
        using errcode = 'SF003';
    end if;
  elsif p_discount_bps is not null or p_minor_cosmetic then
    raise exception 'Only a discount outcome can carry a discount or the minor flag'
      using errcode = 'SF002';
  end if;

  if exists (select 1 from public.dispute_reviews r
              where r.dispute_id = p_dispute_id
                and r.approval_decision = 'approved' and r.applied_at is null) then
    raise exception 'An approved review is waiting to be applied to this deal'
      using errcode = 'SF002';
  end if;

  begin
    insert into public.dispute_reviews
      (dispute_id, proposed_by, proposed_outcome, proposed_discount_bps,
       proposed_minor_cosmetic, proposed_notes)
    values
      (p_dispute_id, v_uid, p_outcome, p_discount_bps, p_minor_cosmetic, p_notes)
    returning id into v_review_id;
  exception when unique_violation then
    raise exception 'This case already has an open review' using errcode = 'SF002';
  end;

  insert into public.deal_events (deal_id, actor_id, event_type, detail)
  select dsp.deal_id, v_uid, 'review_proposed',
         jsonb_build_object('review_id', v_review_id, 'outcome', p_outcome,
                            'discount_bps', p_discount_bps)
    from public.disputes dsp where dsp.id = p_dispute_id;

  return v_review_id;
end;
$$;

-- Step 2: a DIFFERENT staff member approves or rejects.
create or replace function public.approve_review(
  p_review_id uuid,
  p_approve   boolean,
  p_notes     text default null
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid         uuid := (select auth.uid());
  v_proposed_by uuid;
  v_decision    text;
  v_deal_id     uuid;
  v_buyer_id    uuid;
  v_seller_id   uuid;
begin
  if v_uid is null or not public.is_staff() then
    raise exception 'Only staff can approve a review' using errcode = 'SF001';
  end if;
  if p_approve is null then
    raise exception 'Approve or reject must be given' using errcode = 'SF002';
  end if;

  select r.proposed_by, r.approval_decision, dl.id, dl.buyer_id, dl.seller_id
    into v_proposed_by, v_decision, v_deal_id, v_buyer_id, v_seller_id
    from public.dispute_reviews r
    join public.disputes dsp on dsp.id = r.dispute_id
    join public.deals dl on dl.id = dsp.deal_id
   where r.id = p_review_id
     for update of r;
  if not found then
    raise exception 'Review not found' using errcode = 'SF002';
  end if;
  if v_decision is not null then
    raise exception 'This review is already decided' using errcode = 'SF002';
  end if;
  if v_proposed_by = v_uid then
    raise exception 'Four-Eyes rule: a staff member cannot approve a case they prepared'
      using errcode = 'SF004';
  end if;
  if v_uid in (v_buyer_id, v_seller_id) then
    raise exception 'Four-Eyes rule: a staff member cannot approve a case they are a party to'
      using errcode = 'SF004';
  end if;

  update public.dispute_reviews
     set approved_by       = v_uid,
         approval_decision = case when p_approve then 'approved' else 'rejected' end,
         approved_at       = now(),
         approval_notes    = p_notes
   where id = p_review_id;

  insert into public.deal_events (deal_id, actor_id, event_type, detail)
  values (v_deal_id, v_uid, 'review_decided',
          jsonb_build_object('review_id', p_review_id,
                             'decision', case when p_approve then 'approved' else 'rejected' end));
end;
$$;

-- ---------- Case queue for the staff dashboard ----------
create view public.staff_case_queue
with (security_invoker = true) as
select
  dsp.id                  as dispute_id,
  dsp.deal_id,
  dl.status               as deal_status,
  dl.amount_centavos,
  dsp.issue_type,
  dsp.report_day,
  dsp.buyer_offer_bps,
  dsp.seller_counter_bps,
  dsp.opened_at,
  rv.id                   as review_id,
  rv.proposed_by,
  rv.proposed_outcome,
  rv.proposed_discount_bps,
  rv.proposed_at,
  rv.approval_decision,
  rv.applied_at
from public.disputes dsp
join public.deals dl on dl.id = dsp.deal_id
left join lateral (
  select r.*
    from public.dispute_reviews r
   where r.dispute_id = dsp.id
   order by r.proposed_at desc, r.id desc
   limit 1
) rv on true
where dl.status in ('STAFF_ARBITRATION', 'RETURN_INSPECTION');

