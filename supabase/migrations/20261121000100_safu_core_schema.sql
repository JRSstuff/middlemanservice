-- =====================================================================
-- SAFU core schema, Row-Level Security and Four-Eyes review
-- Owner: Lanz Sarip (Algorithms and Data) | Tracker task #9 (and #32 for the Four-Eyes parts)
-- Project: SAFU: Secure Asset Fund for Users (CS111 Section 1D, Startup Team 2)
--
-- Target: a FRESH Supabase project (Postgres 15 or newer, roles anon / authenticated /
-- service_role, schema auth). Apply with `supabase db push` or `supabase db reset`.
--
-- Rules from the SAFU Concept Paper that this file enforces in the database:
--   * Money is integer centavos (bigint). Never floating point.
--   * Uninsured deals above PHP 10,000 (1,000,000 centavos) are blocked.
--   * Only the legal deal-state transitions of the 8-stage protocol are allowed.
--   * Three roles: buyer, seller, staff. Staff are never buyers or sellers.
--   * Proof video: 4-character code, accepted only within 15 minutes of issue.
--   * Videos are fingerprinted (SHA-256); the same file bytes cannot be uploaded twice.
--   * Discounts are capped (15 to 20% of deal value). One buyer offer, one seller counter.
--   * Four-Eyes: no staff member can approve a case they prepared (a CHECK constraint).
--   * Clients cannot write deals, videos, disputes or the audit log. Only server-side
--     functions and Edge Functions (service role) do.
--
-- WRITING TO deals: a status change and its money fields must be set in ONE UPDATE
-- statement (for example status = 'RELEASED' together with seller_release_centavos,
-- buyer_refund_centavos and closed_at), because the table constraints are checked
-- per statement.
-- =====================================================================

-- ---------- Enumerated types ----------
create type public.user_role as enum ('buyer', 'seller', 'staff');

create type public.listing_status as enum
  ('draft', 'pending_review', 'active', 'sold', 'withdrawn', 'rejected');

create type public.deal_status as enum (
  'AWAITING_FUNDING',   -- before Stage 1
  'ESCROW_HELD',        -- Stage 1 (48h shipping timer runs)
  'PROOF_VERIFIED',     -- Stage 2 done
  'SHIPPED',            -- Stage 3 done (valid waybill)
  'DELIVERED',          -- courier-confirmed delivery (24h unboxing window)
  'WARRANTY',           -- Stages 4/5 (7-day window)
  'NEGOTIATION',        -- Stage 6
  'STAFF_ARBITRATION',  -- Stage 6, escalated
  'RETURN_IN_TRANSIT',  -- Stage 7
  'RETURN_INSPECTION',  -- Stage 7
  'RELEASED',           -- Stage 8 or claim rejected: full payment to seller
  'REFUNDED',           -- full refund to buyer
  'SETTLED',            -- split between buyer and seller
  'CANCELLED'           -- never funded
);

create type public.video_kind as enum ('seller_proof', 'packing', 'unboxing', 'return');
create type public.disclosure_kind as enum ('unit', 'add_on');
create type public.dispute_issue_type as enum ('physical_condition', 'functional_failure');
create type public.dispute_status as enum ('negotiating', 'awaiting_staff', 'resolved');

-- ---------- Tables ----------

-- One profile per Supabase Auth user. The role is set by the signup trigger below.
create table public.profiles (
  id              uuid primary key references auth.users (id) on delete cascade,
  role            public.user_role not null default 'buyer',
  display_name    text not null default 'SAFU user'
                    check (char_length(btrim(display_name)) between 1 and 80),
  age_verified_at timestamptz,          -- set by the server-side simulated 18+ ID check
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

-- Single-row settings table (rules that the Concept Paper gives as a range).
create table public.safu_settings (
  id                   boolean primary key default true check (id),
  discount_cap_bps     integer not null default 1500
                         check (discount_cap_bps between 1500 and 2000),   -- 15% to 20%
  minor_credit_cap_bps integer not null default 500
                         check (minor_credit_cap_bps between 0 and 2000),  -- TEAM ASSUMPTION (OQ-8)
  constraint safu_settings_minor_not_above_cap
    check (minor_credit_cap_bps <= discount_cap_bps)
);
insert into public.safu_settings (id) values (true);

create table public.listings (
  id             uuid primary key default gen_random_uuid(),
  seller_id      uuid not null references public.profiles (id),
  title          text not null check (char_length(btrim(title)) between 3 and 120),
  brand          text not null check (char_length(btrim(brand)) between 1 and 60),
  model          text not null check (char_length(btrim(model)) between 1 and 80),
  description    text check (description is null or char_length(description) <= 4000),
  price_centavos bigint not null check (price_centavos > 0),
  status         public.listing_status not null default 'draft',
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

-- Component serial numbers logged for a listing (unit, battery, SSD, and so on).
create table public.serials (
  id            uuid primary key default gen_random_uuid(),
  listing_id    uuid not null references public.listings (id) on delete cascade,
  component     text not null check (char_length(btrim(component)) between 1 and 60),
  serial_number text not null check (char_length(btrim(serial_number)) between 3 and 80),
  created_at    timestamptz not null default now(),
  unique (listing_id, component)
);
create index serials_serial_norm_idx on public.serials (lower(btrim(serial_number)));

-- Seller disclosure of the unit itself and of every add-on (charger, cooling pad, bag...).
create table public.disclosures (
  id          uuid primary key default gen_random_uuid(),
  listing_id  uuid not null references public.listings (id) on delete cascade,
  kind        public.disclosure_kind not null,
  description text not null check (char_length(btrim(description)) between 3 and 1000),
  created_at  timestamptz not null default now()
);

-- Serials that SAFU staff have blacklisted (stolen or locked devices). Read by the risk engine.
create table public.blacklisted_serials (
  serial_norm text primary key
                check (serial_norm = lower(btrim(serial_norm)) and char_length(serial_norm) >= 3),
  reason      text not null check (char_length(btrim(reason)) >= 3),
  added_by    uuid references public.profiles (id),
  created_at  timestamptz not null default now()
);

create table public.deals (
  id                      uuid primary key default gen_random_uuid(),
  listing_id              uuid not null references public.listings (id),
  buyer_id                uuid not null references public.profiles (id),
  seller_id               uuid not null references public.profiles (id),
  amount_centavos         bigint not null check (amount_centavos > 0),
  insured                 boolean not null default false,  -- declared-value insurance
  status                  public.deal_status not null default 'AWAITING_FUNDING',
  paid_at                 timestamptz,   -- payment confirmed; starts the 48h shipping timer
  ship_by_at              timestamptz,   -- paid_at + 48 hours (extended if paused)
  waybill_number          text,
  waybill_uploaded_at     timestamptz,
  delivered_at            timestamptz,   -- courier-confirmed delivery
  unbox_by_at             timestamptz,   -- delivered_at + 24 hours
  warranty_ends_at        timestamptz,   -- delivered_at + 7 days (also the auto-release time)
  courier_exception_at    timestamptz,   -- not null while timers are paused
  buyer_refund_centavos   bigint,        -- final split, set when the deal closes
  seller_release_centavos bigint,
  closed_at               timestamptz,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  constraint deals_buyer_not_seller check (buyer_id <> seller_id),
  -- Declared-value insurance is mandatory above PHP 10,000 (= 1,000,000 centavos).
  constraint deals_insurance_rule check (amount_centavos <= 1000000 or insured),
  constraint deals_paid_after_funding
    check (status in ('AWAITING_FUNDING', 'CANCELLED') or paid_at is not null),
  constraint deals_cancelled_is_unpaid check (status <> 'CANCELLED' or paid_at is null),
  constraint deals_ship_by_after_paid
    check (ship_by_at is null or (paid_at is not null and ship_by_at > paid_at)),
  constraint deals_delivery_timers_set
    check (delivered_at is null or (unbox_by_at is not null and warranty_ends_at is not null)),
  constraint deals_post_delivery_states_have_delivery
    check (status not in ('DELIVERED', 'WARRANTY', 'NEGOTIATION', 'STAFF_ARBITRATION',
                          'RETURN_IN_TRANSIT', 'RETURN_INSPECTION')
           or delivered_at is not null),
  constraint deals_split_both_or_neither
    check ((buyer_refund_centavos is null) = (seller_release_centavos is null)),
  constraint deals_split_adds_up
    check (buyer_refund_centavos is null
           or (buyer_refund_centavos >= 0 and seller_release_centavos >= 0
               and buyer_refund_centavos + seller_release_centavos = amount_centavos)),
  constraint deals_terminal_has_split
    check (status not in ('RELEASED', 'REFUNDED', 'SETTLED')
           or (closed_at is not null and buyer_refund_centavos is not null
               and seller_release_centavos is not null)),
  constraint deals_released_pays_seller_in_full
    check (status <> 'RELEASED' or seller_release_centavos = amount_centavos),
  constraint deals_refunded_pays_buyer_in_full
    check (status <> 'REFUNDED' or buyer_refund_centavos = amount_centavos)
);
create index deals_buyer_idx   on public.deals (buyer_id);
create index deals_seller_idx  on public.deals (seller_id);
create index deals_listing_idx on public.deals (listing_id);
create index deals_status_idx  on public.deals (status);

-- Proof videos. Rows are written only by the upload-validation Edge Function (service role).
create table public.videos (
  id                 uuid primary key default gen_random_uuid(),
  deal_id            uuid not null references public.deals (id),
  uploader_id        uuid not null references public.profiles (id),
  kind               public.video_kind not null,
  storage_path       text not null unique,
  mime_type          text not null,
  size_bytes         bigint not null check (size_bytes > 0),
  fingerprint_sha256 text not null check (fingerprint_sha256 ~ '^[0-9a-f]{64}$'),
  challenge_code     text check (challenge_code is null or char_length(challenge_code) = 4),
  code_issued_at     timestamptz,
  uploaded_at        timestamptz not null default now(),
  deleted_at         timestamptz,   -- set by the 90-day retention job after the file is removed
  constraint videos_seller_proof_has_code
    check (kind <> 'seller_proof' or (challenge_code is not null and code_issued_at is not null)),
  constraint videos_code_not_from_future
    check (code_issued_at is null or code_issued_at <= uploaded_at),
  -- The 4-character code expires 15 minutes after it is issued.
  constraint videos_code_window_15_minutes
    check (code_issued_at is null or uploaded_at <= code_issued_at + interval '15 minutes'),
  -- The same file bytes can never be reused for another upload (replay protection).
  constraint videos_fingerprint_unique unique (fingerprint_sha256)
);
create index videos_deal_idx on public.videos (deal_id);

-- One dispute per deal. Written by server-side functions (negotiation logic), not by clients.
create table public.disputes (
  id                uuid primary key default gen_random_uuid(),
  deal_id           uuid not null unique references public.deals (id),
  opened_by         uuid not null references public.profiles (id),
  issue_type        public.dispute_issue_type not null,
  issue_description text not null
                      check (char_length(btrim(issue_description)) between 10 and 4000),
  report_day        smallint not null check (report_day between 1 and 7),
  buyer_offer_bps   integer check (buyer_offer_bps between 1 and 2000),     -- one offer
  seller_counter_bps integer check (seller_counter_bps between 0 and 2000), -- one counter
  status            public.dispute_status not null default 'negotiating',
  opened_at         timestamptz not null default now(),
  resolved_at       timestamptz,
  -- Day 1 covers physical condition. Days 2 to 7 cover functional failures only.
  constraint disputes_functional_after_day_one
    check (report_day = 1 or issue_type = 'functional_failure'),
  constraint disputes_counter_needs_offer
    check (seller_counter_bps is null or buyer_offer_bps is not null),
  constraint disputes_counter_not_above_offer
    check (seller_counter_bps is null or seller_counter_bps <= buyer_offer_bps),
  constraint disputes_resolved_has_time check (status <> 'resolved' or resolved_at is not null)
);

-- Four-Eyes review: one staff member prepares, a DIFFERENT staff member approves.
create table public.dispute_reviews (
  id                      uuid primary key default gen_random_uuid(),
  dispute_id              uuid not null references public.disputes (id),
  proposed_by             uuid not null references public.profiles (id),
  proposed_outcome        text not null
                            check (proposed_outcome in ('discount', 'reject_claim', 'return_ordered',
                                                        'full_refund', 'restocking_settlement')),
  proposed_discount_bps   integer check (proposed_discount_bps between 1 and 2000),
  proposed_minor_cosmetic boolean not null default false,
  proposed_notes          text check (proposed_notes is null or char_length(proposed_notes) <= 2000),
  proposed_at             timestamptz not null default now(),
  approved_by             uuid references public.profiles (id),
  approval_decision       text check (approval_decision in ('approved', 'rejected')),
  approved_at             timestamptz,
  approval_notes          text check (approval_notes is null or char_length(approval_notes) <= 2000),
  applied_at              timestamptz,   -- set by the escrow transition function once it applies the outcome
  constraint dispute_reviews_discount_matches_outcome
    check ((proposed_outcome = 'discount') = (proposed_discount_bps is not null)),
  constraint dispute_reviews_minor_only_for_discount
    check (not proposed_minor_cosmetic or proposed_outcome = 'discount'),
  constraint dispute_reviews_decision_complete
    check ((approved_by is null) = (approval_decision is null)
           and (approved_by is null) = (approved_at is null)),
  -- FOUR-EYES: the approver can never be the person who prepared the case.
  constraint dispute_reviews_four_eyes check (approved_by is null or approved_by <> proposed_by),
  constraint dispute_reviews_applied_only_if_approved
    check (applied_at is null or approval_decision = 'approved')
);
create unique index dispute_reviews_one_open_per_dispute
  on public.dispute_reviews (dispute_id) where approval_decision is null;
create index dispute_reviews_dispute_idx on public.dispute_reviews (dispute_id);

-- Append-only audit log of everything that happens to a deal.
create table public.deal_events (
  id          bigint generated always as identity primary key,
  deal_id     uuid not null references public.deals (id),
  actor_id    uuid references public.profiles (id),   -- null means the system (a timer or job)
  event_type  text not null check (char_length(event_type) between 1 and 60),
  from_status public.deal_status,
  to_status   public.deal_status,
  detail      jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);
create index deal_events_deal_idx on public.deal_events (deal_id, created_at);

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
      from public.listings l where
