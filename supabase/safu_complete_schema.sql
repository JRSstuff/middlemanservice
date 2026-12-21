-- ============================================================================
-- SAFU (Secure Asset Fund for Users) — Unified Complete Database Schema
-- Single, idempotent, UTF-8 (no BOM) SQL script for Supabase Postgres 15+
-- Project ref: myqpebeqjqglxslvhwdn
--
-- Unifies:
--   - profiles, safu_settings (service_fee_bps = 250, discount_cap_bps 1500-2000, minor_credit_cap_bps = 500)
--   - listings, serials, disclosures, blacklisted_serials
--   - deals (received_at, hardware_warranty_eligible, unbox_by_at, warranty_ends_at, payment_ref, payout_ref)
--   - payments, payment_events, seller_payout_methods, delivery_proofs
--   - videos (unified private bucket: proof-videos), video_challenges
--   - disputes, dispute_reviews (Four-Eyes CHECK: approved_by <> proposed_by)
--   - deal_timeline, staff_actions, staff_case_queue view
--   - RLS policies & storage policies for proof-videos
--   - RPCs: transition_deal, confirm_deal_receipt, propose_review, approve_review, auto_release_expired_deals
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. Enumerated Types (idempotent)
-- ----------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE public.user_role AS ENUM ('buyer', 'seller', 'staff', 'admin');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.listing_status AS ENUM ('draft', 'pending_review', 'active', 'sold', 'withdrawn', 'rejected');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.deal_status AS ENUM (
    'CREATED',
    'PAYMENT_SUBMITTED',
    'PAYMENT_REJECTED',
    'FUNDED',
    'HELD',
    'DELIVERED',
    'CONFIRMED',
    'PAYOUT_PENDING',
    'RELEASED',
    'DISPUTED',
    'CANCELLED',
    'REFUNDED',
    'EXPIRED'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.proof_type AS ENUM ('photo', 'file', 'tracking_number', 'notes');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.video_kind AS ENUM ('seller_proof', 'packing', 'unboxing', 'return', 'buyer_inspection');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.disclosure_kind AS ENUM ('unit', 'add_on');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.dispute_status AS ENUM (
    'open',
    'negotiating',
    'awaiting_staff',
    'under_review',
    'resolved_buyer',
    'resolved_seller',
    'resolved'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ----------------------------------------------------------------------------
-- 2. Core Tables
-- ----------------------------------------------------------------------------

-- Profiles (one per user; role locked against client self-escalation)
CREATE TABLE IF NOT EXISTS public.profiles (
  id              uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email           text,
  display_name    text NOT NULL DEFAULT 'SAFU User'
                    CHECK (char_length(btrim(display_name)) BETWEEN 1 AND 120),
  avatar_url      text,
  phone           text,
  role            public.user_role NOT NULL DEFAULT 'buyer',
  age_verified_at timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

-- Single-row platform rules table
CREATE TABLE IF NOT EXISTS public.safu_settings (
  id                   boolean PRIMARY KEY DEFAULT true CHECK (id),
  service_fee_bps      integer NOT NULL DEFAULT 250
                         CHECK (service_fee_bps = 250),           -- locked canonical 2.5%
  discount_cap_bps     integer NOT NULL DEFAULT 2000
                         CHECK (discount_cap_bps BETWEEN 1500 AND 2000), -- 15% to 20%
  minor_credit_cap_bps integer NOT NULL DEFAULT 500
                         CHECK (minor_credit_cap_bps BETWEEN 0 AND 2000),
  unbox_window_hours   integer NOT NULL DEFAULT 24
                         CHECK (unbox_window_hours > 0),
  warranty_window_days integer NOT NULL DEFAULT 7
                         CHECK (warranty_window_days > 0),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT safu_settings_minor_not_above_cap CHECK (minor_credit_cap_bps <= discount_cap_bps)
);

INSERT INTO public.safu_settings (id, service_fee_bps, discount_cap_bps, minor_credit_cap_bps)
VALUES (true, 250, 2000, 500)
ON CONFLICT (id) DO NOTHING;

-- Listings
CREATE TABLE IF NOT EXISTS public.listings (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id      uuid NOT NULL REFERENCES public.profiles(id),
  title          text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 3 AND 200),
  brand          text NOT NULL DEFAULT 'Generic' CHECK (char_length(btrim(brand)) BETWEEN 1 AND 80),
  model          text NOT NULL DEFAULT 'Standard' CHECK (char_length(btrim(model)) BETWEEN 1 AND 120),
  condition      text NOT NULL DEFAULT 'used' CHECK (condition IN ('new', 'like_new', 'used')),
  description    text CHECK (description IS NULL OR char_length(description) <= 4000),
  price_centavos bigint NOT NULL CHECK (price_centavos > 0),
  price_currency text NOT NULL DEFAULT 'PHP' CHECK (char_length(price_currency) = 3),
  serial_number  text,
  disclosure     text,
  status         public.listing_status NOT NULL DEFAULT 'active',
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);

-- Component serial numbers
CREATE TABLE IF NOT EXISTS public.serials (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id    uuid NOT NULL REFERENCES public.listings(id) ON DELETE CASCADE,
  component     text NOT NULL CHECK (char_length(btrim(component)) BETWEEN 1 AND 60),
  serial_number text NOT NULL CHECK (char_length(btrim(serial_number)) BETWEEN 3 AND 80),
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (listing_id, component)
);
CREATE INDEX IF NOT EXISTS serials_serial_norm_idx ON public.serials (lower(btrim(serial_number)));

-- Seller disclosures
CREATE TABLE IF NOT EXISTS public.disclosures (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id  uuid NOT NULL REFERENCES public.listings(id) ON DELETE CASCADE,
  kind        public.disclosure_kind NOT NULL DEFAULT 'unit',
  description text NOT NULL CHECK (char_length(btrim(description)) BETWEEN 3 AND 1000),
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- Blacklisted serials (staff managed)
CREATE TABLE IF NOT EXISTS public.blacklisted_serials (
  serial_norm text PRIMARY KEY
                CHECK (serial_norm = lower(btrim(serial_norm)) AND char_length(serial_norm) >= 3),
  reason      text NOT NULL CHECK (char_length(btrim(reason)) >= 3),
  added_by    uuid REFERENCES public.profiles(id),
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- Deals (unified money/lifecycle columns, integer centavos only)
CREATE TABLE IF NOT EXISTS public.deals (
  id                         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id                 uuid REFERENCES public.listings(id),
  buyer_id                   uuid NOT NULL REFERENCES public.profiles(id),
  seller_id                  uuid NOT NULL REFERENCES public.profiles(id),
  title                      text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 3 AND 200),
  description                text,
  terms                      text NOT NULL CHECK (char_length(btrim(terms)) >= 10),
  status                     public.deal_status NOT NULL DEFAULT 'CREATED',
  price_amount               bigint NOT NULL CHECK (price_amount > 0),          -- integer centavos
  price_currency             text NOT NULL DEFAULT 'PHP' CHECK (char_length(price_currency) = 3),
  service_fee_amount         bigint NOT NULL DEFAULT 0 CHECK (service_fee_amount >= 0),
  insured                    boolean NOT NULL DEFAULT false,
  payment_provider_ref       text,
  payment_session_id         text,
  payment_ref                text,
  payout_ref                 text,
  waybill_number             text,
  waybill_uploaded_at        timestamptz,
  expires_at                 timestamptz,
  paid_at                    timestamptz,
  ship_by_at                 timestamptz,
  delivered_at               timestamptz,
  received_at                timestamptz,
  hardware_warranty_eligible boolean NOT NULL DEFAULT false,
  unbox_by_at                timestamptz,
  warranty_ends_at           timestamptz,
  confirmed_at               timestamptz,
  buyer_refund_centavos      bigint CHECK (buyer_refund_centavos IS NULL OR buyer_refund_centavos >= 0),
  seller_release_centavos    bigint CHECK (seller_release_centavos IS NULL OR seller_release_centavos >= 0),
  closed_at                  timestamptz,
  created_at                 timestamptz NOT NULL DEFAULT now(),
  updated_at                 timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT deals_buyer_not_seller CHECK (buyer_id <> seller_id),
  CONSTRAINT deals_receipt_after_shipping CHECK (
    received_at IS NULL OR (delivered_at IS NOT NULL AND received_at >= delivered_at)
  ),
  CONSTRAINT deals_split_both_or_neither CHECK (
    (buyer_refund_centavos IS NULL) = (seller_release_centavos IS NULL)
  ),
  CONSTRAINT deals_split_adds_up CHECK (
    buyer_refund_centavos IS NULL OR buyer_refund_centavos + seller_release_centavos = price_amount
  )
);
CREATE INDEX IF NOT EXISTS deals_buyer_idx ON public.deals (buyer_id);
CREATE INDEX IF NOT EXISTS deals_seller_idx ON public.deals (seller_id);
CREATE INDEX IF NOT EXISTS deals_status_idx ON public.deals (status);

-- Ensure columns exist if upgrading an older database
ALTER TABLE public.deals
  ADD COLUMN IF NOT EXISTS listing_id uuid REFERENCES public.listings(id),
  ADD COLUMN IF NOT EXISTS insured boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS payment_ref text,
  ADD COLUMN IF NOT EXISTS payout_ref text,
  ADD COLUMN IF NOT EXISTS waybill_number text,
  ADD COLUMN IF NOT EXISTS waybill_uploaded_at timestamptz,
  ADD COLUMN IF NOT EXISTS paid_at timestamptz,
  ADD COLUMN IF NOT EXISTS ship_by_at timestamptz,
  ADD COLUMN IF NOT EXISTS received_at timestamptz,
  ADD COLUMN IF NOT EXISTS hardware_warranty_eligible boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS unbox_by_at timestamptz,
  ADD COLUMN IF NOT EXISTS warranty_ends_at timestamptz,
  ADD COLUMN IF NOT EXISTS buyer_refund_centavos bigint,
  ADD COLUMN IF NOT EXISTS seller_release_centavos bigint,
  ADD COLUMN IF NOT EXISTS closed_at timestamptz;

-- Payments ledger (unique bank references, Four-Eyes review columns)
CREATE TABLE IF NOT EXISTS public.payments (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  deal_id            uuid NOT NULL REFERENCES public.deals(id) ON DELETE CASCADE,
  direction          text NOT NULL CHECK (direction IN ('in', 'out', 'refund')),
  amount_centavos    bigint NOT NULL CHECK (amount_centavos > 0),
  currency           text NOT NULL DEFAULT 'PHP',
  reference_number   text NOT NULL,
  proof_path         text,
  status             text NOT NULL DEFAULT 'submitted'
                       CHECK (status IN ('submitted', 'verified', 'rejected', 'completed')),
  submitted_by       uuid REFERENCES public.profiles(id),
  reviewed_by        uuid REFERENCES public.profiles(id),
  second_approver_id uuid REFERENCES public.profiles(id),
  reviewed_at        timestamptz,
  reject_reason      text,
  metadata           jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT payments_reference_unique UNIQUE (reference_number),
  CONSTRAINT payments_four_eyes CHECK (
    second_approver_id IS NULL OR reviewed_by IS NULL OR second_approver_id <> reviewed_by
  )
);
CREATE INDEX IF NOT EXISTS payments_deal_idx ON public.payments (deal_id);
CREATE INDEX IF NOT EXISTS payments_status_idx ON public.payments (status);

-- Payment idempotency events
CREATE TABLE IF NOT EXISTS public.payment_events (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  deal_id         uuid REFERENCES public.deals(id) ON DELETE SET NULL,
  idempotency_key text NOT NULL UNIQUE,
  event_type      text NOT NULL,
  actor_id        uuid REFERENCES public.profiles(id),
  payload         jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at      timestamptz NOT NULL DEFAULT now()
);

-- Seller payout methods
CREATE TABLE IF NOT EXISTS public.seller_payout_methods (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id      uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  account_name   text NOT NULL,
  institution    text NOT NULL,
  account_number text NOT NULL,
  qr_image_path  text,
  is_default     boolean NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);

-- Delivery proofs
CREATE TABLE IF NOT EXISTS public.delivery_proofs (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  deal_id         uuid NOT NULL REFERENCES public.deals(id) ON DELETE CASCADE,
  seller_id       uuid NOT NULL REFERENCES public.profiles(id),
  proof_type      public.proof_type NOT NULL DEFAULT 'tracking_number',
  file_path       text,
  tracking_number text,
  carrier         text,
  notes           text,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS delivery_proofs_deal_idx ON public.delivery_proofs (deal_id);

-- Video challenge codes (4-character, 15-minute expiry)
CREATE TABLE IF NOT EXISTS public.video_challenges (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  deal_id     uuid NOT NULL REFERENCES public.deals(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES public.profiles(id),
  code        text NOT NULL CHECK (char_length(code) = 4),
  issued_at   timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL DEFAULT (now() + interval '15 minutes'),
  consumed_at timestamptz,
  CONSTRAINT video_challenges_expiry_valid CHECK (expires_at > issued_at)
);
CREATE INDEX IF NOT EXISTS video_challenges_deal_idx ON public.video_challenges (deal_id);

-- Proof videos (unified private bucket: proof-videos)
CREATE TABLE IF NOT EXISTS public.videos (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  deal_id            uuid NOT NULL REFERENCES public.deals(id) ON DELETE CASCADE,
  uploader_id        uuid NOT NULL REFERENCES public.profiles(id),
  kind               public.video_kind NOT NULL,
  storage_path       text NOT NULL UNIQUE,
  mime_type          text NOT NULL CHECK (mime_type IN ('video/mp4', 'video/webm')),
  size_bytes         bigint NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 52428800), -- 50 MB max
  fingerprint_sha256 text NOT NULL CHECK (fingerprint_sha256 ~ '^[0-9a-f]{64}$'),
  challenge_code     text CHECK (challenge_code IS NULL OR char_length(challenge_code) = 4),
  code_issued_at     timestamptz,
  uploaded_at        timestamptz NOT NULL DEFAULT now(),
  deleted_at         timestamptz, -- set by 90-day retention job
  CONSTRAINT videos_fingerprint_unique UNIQUE (fingerprint_sha256),
  CONSTRAINT videos_seller_proof_has_code CHECK (
    kind <> 'seller_proof' OR (challenge_code IS NOT NULL AND code_issued_at IS NOT NULL)
  ),
  CONSTRAINT videos_code_window_15_minutes CHECK (
    code_issued_at IS NULL OR (code_issued_at <= uploaded_at AND uploaded_at <= code_issued_at + interval '15 minutes')
  )
);
CREATE INDEX IF NOT EXISTS videos_deal_idx ON public.videos (deal_id);

-- Disputes
CREATE TABLE IF NOT EXISTS public.disputes (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  deal_id            uuid NOT NULL REFERENCES public.deals(id) ON DELETE CASCADE,
  raised_by          uuid NOT NULL REFERENCES public.profiles(id),
  issue_type         text NOT NULL DEFAULT 'undisclosed_defect'
                       CHECK (issue_type IN ('undisclosed_defect', 'not_as_described', 'damaged_in_transit', 'physical_condition', 'functional_failure', 'other')),
  reason             text NOT NULL CHECK (char_length(btrim(reason)) >= 10),
  report_day         smallint NOT NULL DEFAULT 1 CHECK (report_day BETWEEN 1 AND 7),
  buyer_offer_bps    integer CHECK (buyer_offer_bps IS NULL OR buyer_offer_bps BETWEEN 100 AND 2000),
  seller_counter_bps integer CHECK (seller_counter_bps IS NULL OR seller_counter_bps BETWEEN 100 AND 2000),
  agreed_bps         integer CHECK (agreed_bps IS NULL OR agreed_bps BETWEEN 100 AND 2000),
  negotiation_status text NOT NULL DEFAULT 'awaiting_seller'
                       CHECK (negotiation_status IN ('awaiting_seller', 'awaiting_buyer', 'agreed', 'escalated')),
  escalation_reason  text,
  respond_by         timestamptz,
  status             public.dispute_status NOT NULL DEFAULT 'open',
  resolution_notes   text,
  resolved_by        uuid REFERENCES public.profiles(id),
  created_at         timestamptz NOT NULL DEFAULT now(),
  resolved_at        timestamptz,
  CONSTRAINT disputes_counter_needs_offer CHECK (seller_counter_bps IS NULL OR buyer_offer_bps IS NOT NULL),
  CONSTRAINT disputes_counter_lower_than_offer CHECK (seller_counter_bps IS NULL OR seller_counter_bps < buyer_offer_bps)
);
CREATE INDEX IF NOT EXISTS disputes_deal_idx ON public.disputes (deal_id);

-- Four-Eyes dispute reviews (HARD DATABASE CONSTRAINT: approved_by <> proposed_by)
CREATE TABLE IF NOT EXISTS public.dispute_reviews (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dispute_id              uuid NOT NULL REFERENCES public.disputes(id) ON DELETE CASCADE,
  proposed_by             uuid NOT NULL REFERENCES public.profiles(id),
  proposed_outcome        text NOT NULL
                            CHECK (proposed_outcome IN ('discount', 'reject_claim', 'return_ordered', 'full_refund', 'restocking_settlement')),
  proposed_discount_bps   integer CHECK (proposed_discount_bps IS NULL OR proposed_discount_bps BETWEEN 1 AND 2000),
  proposed_minor_cosmetic boolean NOT NULL DEFAULT false,
  proposed_notes          text CHECK (proposed_notes IS NULL OR char_length(proposed_notes) <= 2000),
  proposed_at             timestamptz NOT NULL DEFAULT now(),
  approved_by             uuid REFERENCES public.profiles(id),
  approval_decision       text CHECK (approval_decision IS NULL OR approval_decision IN ('approved', 'rejected')),
  approved_at             timestamptz,
  approval_notes          text CHECK (approval_notes IS NULL OR char_length(approval_notes) <= 2000),
  applied_at              timestamptz,
  CONSTRAINT dispute_reviews_discount_matches_outcome CHECK (
    (proposed_outcome = 'discount') = (proposed_discount_bps IS NOT NULL)
  ),
  CONSTRAINT dispute_reviews_minor_only_for_discount CHECK (
    NOT proposed_minor_cosmetic OR proposed_outcome = 'discount'
  ),
  CONSTRAINT dispute_reviews_decision_complete CHECK (
    (approved_by IS NULL) = (approval_decision IS NULL)
    AND (approved_by IS NULL) = (approved_at IS NULL)
  ),
  CONSTRAINT dispute_reviews_four_eyes CHECK (
    approved_by IS NULL OR approved_by <> proposed_by
  ),
  CONSTRAINT dispute_reviews_applied_only_if_approved CHECK (
    applied_at IS NULL OR approval_decision = 'approved'
  )
);
CREATE UNIQUE INDEX IF NOT EXISTS dispute_reviews_one_open_per_dispute
  ON public.dispute_reviews (dispute_id) WHERE approval_decision IS NULL;
CREATE INDEX IF NOT EXISTS dispute_reviews_dispute_idx ON public.dispute_reviews (dispute_id);

-- Deal timeline (append-friendly)
CREATE TABLE IF NOT EXISTS public.deal_timeline (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  deal_id     uuid NOT NULL REFERENCES public.deals(id) ON DELETE CASCADE,
  actor_id    uuid REFERENCES public.profiles(id),
  from_status public.deal_status,
  to_status   public.deal_status NOT NULL,
  action      text NOT NULL,
  note        text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS deal_timeline_deal_idx ON public.deal_timeline (deal_id, created_at);

-- Staff audit log (append-only)
CREATE TABLE IF NOT EXISTS public.staff_actions (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_id       uuid NOT NULL REFERENCES public.profiles(id),
  action         text NOT NULL,
  target_deal_id uuid REFERENCES public.deals(id) ON DELETE SET NULL,
  payment_id     uuid REFERENCES public.payments(id) ON DELETE SET NULL,
  metadata       jsonb NOT NULL DEFAULT '{}'::jsonb,
  ip_address     text,
  user_agent     text,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS staff_actions_deal_idx ON public.staff_actions (target_deal_id);

-- ----------------------------------------------------------------------------
-- 3. Unified Storage Bucket: proof-videos (Private, 50MB, MP4/WebM)
-- ----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'proof-videos',
  'proof-videos',
  false,
  52428800,
  ARRAY['video/mp4', 'video/webm']
)
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = 52428800,
  allowed_mime_types = ARRAY['video/mp4', 'video/webm'];

-- ----------------------------------------------------------------------------
-- 4. Helper Functions
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.safu_role()
RETURNS public.user_role
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT p.role FROM public.profiles p WHERE p.id = (SELECT auth.uid());
$$;

CREATE OR REPLACE FUNCTION public.is_staff()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT COALESCE(public.safu_role() IN ('staff', 'admin'), false);
$$;

CREATE OR REPLACE FUNCTION public.is_deal_party(p_deal_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.deals d
    WHERE d.id = p_deal_id AND (SELECT auth.uid()) IN (d.buyer_id, d.seller_id)
  );
$$;

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DO $$ BEGIN
  CREATE TRIGGER profiles_updated_at BEFORE UPDATE ON public.profiles
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TRIGGER listings_updated_at BEFORE UPDATE ON public.listings
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TRIGGER deals_updated_at BEFORE UPDATE ON public.deals
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Prevent non-staff from escalating their own role via profile update
CREATE OR REPLACE FUNCTION public.prevent_role_self_escalation()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.role IS DISTINCT FROM OLD.role AND NOT public.is_staff() THEN
    RAISE EXCEPTION 'Only administrators can change user roles' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DO $$ BEGIN
  CREATE TRIGGER profiles_no_role_escalation BEFORE UPDATE ON public.profiles
    FOR EACH ROW EXECUTE FUNCTION public.prevent_role_self_escalation();
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ----------------------------------------------------------------------------
-- 5. Core RPC Functions
-- ----------------------------------------------------------------------------

-- transition_deal: canonical 13-state transition RPC with role & payout-lock enforcement
CREATE OR REPLACE FUNCTION public.transition_deal(
  p_deal_id       uuid,
  p_target_status public.deal_status,
  p_action        text,
  p_note          text DEFAULT NULL,
  p_metadata      jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_deal    public.deals%ROWTYPE;
  v_prev_status public.deal_status;
  v_uid     uuid := (SELECT auth.uid());
  v_role    public.user_role := public.safu_role();
  v_is_staff boolean := public.is_staff();
  v_now     timestamptz := clock_timestamp();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_deal FROM public.deals WHERE id = p_deal_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Deal not found' USING ERRCODE = 'P0002';
  END IF;
  v_prev_status := v_deal.status;

  -- Terminal lock (DEF-06): payout/status cannot change after RELEASED/REFUNDED/CANCELLED
  IF v_deal.status IN ('RELEASED', 'REFUNDED', 'CANCELLED') THEN
    RAISE EXCEPTION 'Deal is already in terminal state % and cannot be modified', v_deal.status
      USING ERRCODE = 'SF011';
  END IF;

  -- Verify participant or staff
  IF NOT v_is_staff AND v_uid NOT IN (v_deal.buyer_id, v_deal.seller_id) THEN
    RAISE EXCEPTION 'Not authorized for this deal' USING ERRCODE = '42501';
  END IF;

  -- Staff-only financial transitions
  IF p_target_status IN ('HELD', 'PAYMENT_REJECTED', 'RELEASED', 'REFUNDED', 'EXPIRED') AND NOT v_is_staff THEN
    RAISE EXCEPTION 'Only SAFU staff can transition to %', p_target_status USING ERRCODE = '42501';
  END IF;

  -- Buyer-only confirmation / submission
  IF p_target_status = 'PAYMENT_SUBMITTED' AND v_uid <> v_deal.buyer_id AND NOT v_is_staff THEN
    RAISE EXCEPTION 'Only the buyer can submit payment proof' USING ERRCODE = '42501';
  END IF;

  -- Allowed transition matrix
  IF NOT ((v_deal.status::text || '>' || p_target_status::text) = ANY (ARRAY[
    'CREATED>PAYMENT_SUBMITTED',
    'CREATED>CANCELLED',
    'CREATED>EXPIRED',
    'PAYMENT_SUBMITTED>HELD',
    'PAYMENT_SUBMITTED>PAYMENT_REJECTED',
    'PAYMENT_SUBMITTED>CANCELLED',
    'PAYMENT_REJECTED>PAYMENT_SUBMITTED',
    'PAYMENT_REJECTED>CANCELLED',
    'HELD>DELIVERED',
    'HELD>DISPUTED',
    'HELD>REFUNDED',
    'HELD>EXPIRED',
    'DELIVERED>CONFIRMED',
    'DELIVERED>PAYOUT_PENDING',
    'DELIVERED>DISPUTED',
    'CONFIRMED>PAYOUT_PENDING',
    'CONFIRMED>RELEASED',
    'PAYOUT_PENDING>RELEASED',
    'PAYOUT_PENDING>DISPUTED',
    'DISPUTED>PAYOUT_PENDING',
    'DISPUTED>RELEASED',
    'DISPUTED>REFUNDED',
    'EXPIRED>REFUNDED'
  ])) THEN
    RAISE EXCEPTION 'Illegal transition from % to %', v_deal.status, p_target_status
      USING ERRCODE = 'SF011';
  END IF;

  -- Four-Eyes check on RELEASED payout if metadata or payments recorded a different verifier
  IF p_target_status = 'RELEASED' THEN
    IF EXISTS (
      SELECT 1 FROM public.payments p
      WHERE p.deal_id = p_deal_id AND p.direction = 'in' AND p.status = 'verified' AND p.reviewed_by = v_uid
    ) THEN
      RAISE EXCEPTION 'Four-Eyes violation: deposit verifier cannot approve payout for the same deal'
        USING ERRCODE = 'SF004';
    END IF;
  END IF;

  UPDATE public.deals SET
    status                     = p_target_status,
    paid_at                    = CASE WHEN p_target_status = 'HELD' AND paid_at IS NULL THEN v_now ELSE paid_at END,
    ship_by_at                 = CASE WHEN p_target_status = 'HELD' AND ship_by_at IS NULL THEN v_now + interval '48 hours' ELSE ship_by_at END,
    delivered_at               = CASE WHEN p_target_status = 'DELIVERED' AND delivered_at IS NULL THEN v_now ELSE delivered_at END,
    unbox_by_at                = CASE WHEN p_target_status = 'DELIVERED' AND unbox_by_at IS NULL THEN v_now + interval '24 hours' ELSE unbox_by_at END,
    warranty_ends_at           = CASE WHEN p_target_status = 'DELIVERED' AND warranty_ends_at IS NULL THEN v_now + interval '7 days' ELSE warranty_ends_at END,
    confirmed_at               = CASE WHEN p_target_status IN ('CONFIRMED', 'PAYOUT_PENDING') AND confirmed_at IS NULL AND v_deal.status = 'DELIVERED' THEN v_now ELSE confirmed_at END,
    closed_at                  = CASE WHEN p_target_status IN ('RELEASED', 'REFUNDED', 'CANCELLED') THEN v_now ELSE closed_at END,
    payment_ref                = COALESCE(p_metadata ->> 'bankReference', p_metadata ->> 'referenceNumber', payment_ref),
    payout_ref                 = COALESCE(p_metadata ->> 'payoutReference', payout_ref),
    seller_release_centavos    = CASE WHEN p_target_status = 'RELEASED' THEN price_amount WHEN p_target_status = 'REFUNDED' THEN 0 ELSE seller_release_centavos END,
    buyer_refund_centavos      = CASE WHEN p_target_status = 'REFUNDED' THEN price_amount WHEN p_target_status = 'RELEASED' THEN 0 ELSE buyer_refund_centavos END,
    updated_at                 = v_now
  WHERE id = p_deal_id
  RETURNING * INTO v_deal;

  INSERT INTO public.deal_timeline (deal_id, actor_id, from_status, to_status, action, note)
  VALUES (p_deal_id, v_uid, v_prev_status, p_target_status, p_action, p_note);

  IF v_is_staff THEN
    INSERT INTO public.staff_actions (staff_id, action, target_deal_id, metadata)
    VALUES (v_uid, 'TRANSITION_' || p_target_status::text, p_deal_id, COALESCE(p_metadata, '{}'::jsonb));
  END IF;

  RETURN jsonb_build_object('success', true, 'deal', to_jsonb(v_deal), 'role', v_role);
END;
$$;

-- confirm_deal_receipt: records physical receipt separately from shipment & payout approval
CREATE OR REPLACE FUNCTION public.confirm_deal_receipt(
  p_deal_id           uuid,
  p_verified_at       timestamptz DEFAULT NULL,
  p_verification_note text DEFAULT NULL
)
RETURNS timestamptz
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_deal  public.deals%ROWTYPE;
  v_now   timestamptz;
  v_staff boolean := public.is_staff();
  v_uid   uuid := (SELECT auth.uid());
BEGIN
  SELECT * INTO v_deal FROM public.deals WHERE id = p_deal_id FOR UPDATE;
  IF NOT FOUND OR v_uid IS NULL OR (v_uid <> v_deal.buyer_id AND NOT v_staff) THEN
    RAISE EXCEPTION 'Only the buyer or staff can record receipt' USING ERRCODE = '42501';
  END IF;
  IF v_deal.received_at IS NOT NULL THEN
    RETURN v_deal.received_at;
  END IF;

  v_now := clock_timestamp();
  IF p_verified_at IS NOT NULL OR p_verification_note IS NOT NULL THEN
    IF NOT v_staff OR p_verified_at IS NULL OR p_verified_at > v_now
       OR char_length(COALESCE(btrim(p_verification_note), '')) NOT BETWEEN 10 AND 500 THEN
      RAISE EXCEPTION 'Staff must supply the verified receipt time and its source';
    END IF;
  ELSIF v_staff OR v_deal.status <> 'DELIVERED' THEN
    RAISE EXCEPTION 'Receipt can be confirmed only after shipment';
  END IF;

  IF v_deal.status NOT IN ('DELIVERED', 'CONFIRMED', 'PAYOUT_PENDING', 'RELEASED')
     OR v_deal.delivered_at IS NULL
     OR COALESCE(p_verified_at, v_now) < v_deal.delivered_at THEN
    RAISE EXCEPTION 'Receipt must be after the recorded shipment';
  END IF;

  UPDATE public.deals
    SET received_at = COALESCE(p_verified_at, v_now),
        unbox_by_at = COALESCE(unbox_by_at, COALESCE(p_verified_at, v_now) + interval '24 hours'),
        warranty_ends_at = COALESCE(warranty_ends_at, COALESCE(p_verified_at, v_now) + interval '7 days'),
        hardware_warranty_eligible = true
  WHERE id = p_deal_id
  RETURNING received_at INTO v_now;

  INSERT INTO public.deal_timeline (deal_id, actor_id, from_status, to_status, action, note)
  VALUES (
    p_deal_id,
    v_uid,
    v_deal.status,
    v_deal.status,
    CASE WHEN v_staff THEN 'Staff recorded verified receipt' ELSE 'Buyer confirmed receipt' END,
    p_verification_note
  );
  RETURN v_now;
END;
$$;

-- propose_review: Four-Eyes step 1
CREATE OR REPLACE FUNCTION public.propose_review(
  p_dispute_id     uuid,
  p_outcome        text,
  p_discount_bps   integer DEFAULT NULL,
  p_minor_cosmetic boolean DEFAULT false,
  p_notes          text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_uid       uuid := (SELECT auth.uid());
  v_cap       integer;
  v_minor_cap integer;
  v_review_id uuid;
  v_deal_id   uuid;
BEGIN
  IF v_uid IS NULL OR NOT public.is_staff() THEN
    RAISE EXCEPTION 'Only staff can prepare a review' USING ERRCODE = 'SF001';
  END IF;

  SELECT dsp.deal_id INTO v_deal_id
    FROM public.disputes dsp
    WHERE dsp.id = p_dispute_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Dispute not found' USING ERRCODE = 'SF002';
  END IF;

  IF p_outcome = 'discount' THEN
    SELECT s.discount_cap_bps, s.minor_credit_cap_bps
      INTO v_cap, v_minor_cap
      FROM public.safu_settings s WHERE s.id = true;
    IF p_discount_bps IS NULL OR p_discount_bps < 1 THEN
      RAISE EXCEPTION 'A discount outcome requires at least 1 basis point' USING ERRCODE = 'SF003';
    END IF;
    IF p_discount_bps > v_cap THEN
      RAISE EXCEPTION 'Discount % bps exceeds cap % bps', p_discount_bps, v_cap USING ERRCODE = 'SF003';
    END IF;
    IF p_minor_cosmetic AND p_discount_bps > v_minor_cap THEN
      RAISE EXCEPTION 'Minor/cosmetic credit exceeds cap % bps', v_minor_cap USING ERRCODE = 'SF003';
    END IF;
  ELSIF p_discount_bps IS NOT NULL OR p_minor_cosmetic THEN
    RAISE EXCEPTION 'Only discount outcomes may include discount bps or minor flag' USING ERRCODE = 'SF002';
  END IF;

  INSERT INTO public.dispute_reviews
    (dispute_id, proposed_by, proposed_outcome, proposed_discount_bps, proposed_minor_cosmetic, proposed_notes)
  VALUES
    (p_dispute_id, v_uid, p_outcome, p_discount_bps, p_minor_cosmetic, p_notes)
  RETURNING id INTO v_review_id;

  INSERT INTO public.staff_actions (staff_id, action, target_deal_id, metadata)
  VALUES (v_uid, 'PROPOSE_REVIEW', v_deal_id, jsonb_build_object('review_id', v_review_id, 'outcome', p_outcome, 'discount_bps', p_discount_bps));

  RETURN v_review_id;
END;
$$;

-- approve_review: Four-Eyes step 2 (strictly different staff member)
CREATE OR REPLACE FUNCTION public.approve_review(
  p_review_id uuid,
  p_approve   boolean,
  p_notes     text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_uid         uuid := (SELECT auth.uid());
  v_proposed_by uuid;
  v_decision    text;
  v_deal_id     uuid;
  v_buyer_id    uuid;
  v_seller_id   uuid;
BEGIN
  IF v_uid IS NULL OR NOT public.is_staff() THEN
    RAISE EXCEPTION 'Only staff can approve a review' USING ERRCODE = 'SF001';
  END IF;

  SELECT r.proposed_by, r.approval_decision, dl.id, dl.buyer_id, dl.seller_id
    INTO v_proposed_by, v_decision, v_deal_id, v_buyer_id, v_seller_id
    FROM public.dispute_reviews r
    JOIN public.disputes dsp ON dsp.id = r.dispute_id
    JOIN public.deals dl ON dl.id = dsp.deal_id
    WHERE r.id = p_review_id
    FOR UPDATE OF r;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Review not found' USING ERRCODE = 'SF002';
  END IF;
  IF v_decision IS NOT NULL THEN
    RAISE EXCEPTION 'This review has already been decided' USING ERRCODE = 'SF002';
  END IF;
  IF v_proposed_by = v_uid THEN
    RAISE EXCEPTION 'Four-Eyes violation: a staff member cannot approve a case they prepared' USING ERRCODE = 'SF004';
  END IF;
  IF v_uid IN (v_buyer_id, v_seller_id) THEN
    RAISE EXCEPTION 'Four-Eyes violation: party to the deal cannot approve review' USING ERRCODE = 'SF004';
  END IF;

  UPDATE public.dispute_reviews
    SET approved_by       = v_uid,
        approval_decision = CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,
        approved_at       = now(),
        approval_notes    = p_notes
  WHERE id = p_review_id;

  INSERT INTO public.staff_actions (staff_id, action, target_deal_id, metadata)
  VALUES (v_uid, CASE WHEN p_approve THEN 'APPROVE_REVIEW' ELSE 'REJECT_REVIEW' END, v_deal_id, jsonb_build_object('review_id', p_review_id));
END;
$$;

-- auto_release_expired_deals: moves DELIVERED deals past 7-day warranty SLA with no open dispute to PAYOUT_PENDING
CREATE OR REPLACE FUNCTION public.auto_release_expired_deals()
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_count integer := 0;
  v_deal  record;
BEGIN
  FOR v_deal IN
    SELECT d.id
      FROM public.deals d
      WHERE d.status = 'DELIVERED'
        AND d.warranty_ends_at IS NOT NULL
        AND d.warranty_ends_at <= clock_timestamp()
        AND NOT EXISTS (
          SELECT 1 FROM public.disputes x
          WHERE x.deal_id = d.id AND x.status IN ('open', 'negotiating', 'awaiting_staff', 'under_review')
        )
      FOR UPDATE OF d SKIP LOCKED
  LOOP
    UPDATE public.deals
      SET status = 'PAYOUT_PENDING',
          confirmed_at = COALESCE(confirmed_at, clock_timestamp()),
          updated_at = clock_timestamp()
    WHERE id = v_deal.id;

    INSERT INTO public.deal_timeline (deal_id, actor_id, from_status, to_status, action, note)
    VALUES (
      v_deal.id,
      NULL,
      'DELIVERED',
      'PAYOUT_PENDING',
      'Auto-Release Triggered (7-Day Warranty Expired)',
      'No open dispute within the 7-day hardware warranty SLA. Payout queued for Four-Eyes staff approval.'
    );
    v_count := v_count + 1;
  END LOOP;
  RETURN v_count;
END;
$$;

-- ----------------------------------------------------------------------------
-- 6. Staff Case Queue View (security_invoker = true)
-- ----------------------------------------------------------------------------
DROP VIEW IF EXISTS public.staff_case_queue;
CREATE VIEW public.staff_case_queue
WITH (security_invoker = true) AS
SELECT
  dsp.id                  AS dispute_id,
  dsp.deal_id,
  dl.status               AS deal_status,
  dl.price_amount         AS amount_centavos,
  dsp.issue_type,
  dsp.report_day,
  dsp.buyer_offer_bps,
  dsp.seller_counter_bps,
  dsp.created_at          AS opened_at,
  rv.id                   AS review_id,
  rv.proposed_by,
  rv.proposed_outcome,
  rv.proposed_discount_bps,
  rv.proposed_at,
  rv.approval_decision,
  rv.applied_at
FROM public.disputes dsp
JOIN public.deals dl ON dl.id = dsp.deal_id
LEFT JOIN LATERAL (
  SELECT r.*
    FROM public.dispute_reviews r
    WHERE r.dispute_id = dsp.id
    ORDER BY r.proposed_at DESC, r.id DESC
    LIMIT 1
) rv ON true;

-- ----------------------------------------------------------------------------
-- 7. Row-Level Security Policies
-- ----------------------------------------------------------------------------
ALTER TABLE public.profiles              ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.safu_settings         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.listings              ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.serials               ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.disclosures           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.blacklisted_serials   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.deals                 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments              ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_events        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seller_payout_methods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_proofs       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.video_challenges      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.videos                ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.disputes              ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dispute_reviews       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.deal_timeline         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_actions         ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS profiles_select ON public.profiles;
CREATE POLICY profiles_select ON public.profiles FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS profiles_update_own ON public.profiles;
CREATE POLICY profiles_update_own ON public.profiles FOR UPDATE TO authenticated
  USING (id = (SELECT auth.uid()))
  WITH CHECK (id = (SELECT auth.uid()));

DROP POLICY IF EXISTS safu_settings_select ON public.safu_settings;
CREATE POLICY safu_settings_select ON public.safu_settings FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS listings_select ON public.listings;
CREATE POLICY listings_select ON public.listings FOR SELECT TO authenticated
  USING (status = 'active' OR seller_id = (SELECT auth.uid()) OR public.is_staff());

DROP POLICY IF EXISTS listings_insert ON public.listings;
CREATE POLICY listings_insert ON public.listings FOR INSERT TO authenticated
  WITH CHECK (seller_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS listings_update ON public.listings;
CREATE POLICY listings_update ON public.listings FOR UPDATE TO authenticated
  USING (seller_id = (SELECT auth.uid()) OR public.is_staff());

DROP POLICY IF EXISTS serials_select ON public.serials;
CREATE POLICY serials_select ON public.serials FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS disclosures_select ON public.disclosures;
CREATE POLICY disclosures_select ON public.disclosures FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS blacklisted_serials_staff ON public.blacklisted_serials;
CREATE POLICY blacklisted_serials_staff ON public.blacklisted_serials FOR ALL TO authenticated
  USING (public.is_staff())
  WITH CHECK (public.is_staff());

DROP POLICY IF EXISTS deals_select ON public.deals;
CREATE POLICY deals_select ON public.deals FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) IN (buyer_id, seller_id) OR public.is_staff());

DROP POLICY IF EXISTS deals_insert ON public.deals;
CREATE POLICY deals_insert ON public.deals FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT auth.uid()) IN (buyer_id, seller_id)
    AND received_at IS NULL
    AND delivered_at IS NULL
  );

DROP POLICY IF EXISTS payments_select ON public.payments;
CREATE POLICY payments_select ON public.payments FOR SELECT TO authenticated
  USING (public.is_deal_party(deal_id) OR public.is_staff());

DROP POLICY IF EXISTS payments_insert ON public.payments;
CREATE POLICY payments_insert ON public.payments FOR INSERT TO authenticated
  WITH CHECK (
    (direction = 'in' AND public.is_deal_party(deal_id))
    OR public.is_staff()
  );

DROP POLICY IF EXISTS payments_update_staff ON public.payments;
CREATE POLICY payments_update_staff ON public.payments FOR UPDATE TO authenticated
  USING (public.is_staff())
  WITH CHECK (public.is_staff());

DROP POLICY IF EXISTS payment_events_select ON public.payment_events;
CREATE POLICY payment_events_select ON public.payment_events FOR SELECT TO authenticated
  USING (public.is_staff() OR (deal_id IS NOT NULL AND public.is_deal_party(deal_id)));

DROP POLICY IF EXISTS seller_payout_own ON public.seller_payout_methods;
CREATE POLICY seller_payout_own ON public.seller_payout_methods FOR ALL TO authenticated
  USING (seller_id = (SELECT auth.uid()) OR public.is_staff())
  WITH CHECK (seller_id = (SELECT auth.uid()) OR public.is_staff());

DROP POLICY IF EXISTS delivery_proofs_select ON public.delivery_proofs;
CREATE POLICY delivery_proofs_select ON public.delivery_proofs FOR SELECT TO authenticated
  USING (public.is_deal_party(deal_id) OR public.is_staff());

DROP POLICY IF EXISTS delivery_proofs_insert ON public.delivery_proofs;
CREATE POLICY delivery_proofs_insert ON public.delivery_proofs FOR INSERT TO authenticated
  WITH CHECK (seller_id = (SELECT auth.uid()) OR public.is_staff());

DROP POLICY IF EXISTS video_challenges_select ON public.video_challenges;
CREATE POLICY video_challenges_select ON public.video_challenges FOR SELECT TO authenticated
  USING (public.is_deal_party(deal_id) OR public.is_staff());

DROP POLICY IF EXISTS videos_select ON public.videos;
CREATE POLICY videos_select ON public.videos FOR SELECT TO authenticated
  USING (public.is_deal_party(deal_id) OR public.is_staff());

DROP POLICY IF EXISTS disputes_select ON public.disputes;
CREATE POLICY disputes_select ON public.disputes FOR SELECT TO authenticated
  USING (public.is_deal_party(deal_id) OR public.is_staff());

DROP POLICY IF EXISTS disputes_insert ON public.disputes;
CREATE POLICY disputes_insert ON public.disputes FOR INSERT TO authenticated
  WITH CHECK (raised_by = (SELECT auth.uid()) AND public.is_deal_party(deal_id));

DROP POLICY IF EXISTS dispute_reviews_select ON public.dispute_reviews;
CREATE POLICY dispute_reviews_select ON public.dispute_reviews FOR SELECT TO authenticated
  USING (public.is_staff());

DROP POLICY IF EXISTS deal_timeline_select ON public.deal_timeline;
CREATE POLICY deal_timeline_select ON public.deal_timeline FOR SELECT TO authenticated
  USING (public.is_deal_party(deal_id) OR public.is_staff());

DROP POLICY IF EXISTS staff_actions_staff ON public.staff_actions;
CREATE POLICY staff_actions_staff ON public.staff_actions FOR SELECT TO authenticated
  USING (public.is_staff());

-- Storage policies for private proof-videos bucket
DROP POLICY IF EXISTS proof_videos_select ON storage.objects;
CREATE POLICY proof_videos_select ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'proof-videos'
    AND (
      public.is_staff()
      OR public.is_deal_party((string_to_array(name, '/'))[1]::uuid)
    )
  );

DROP POLICY IF EXISTS proof_videos_insert ON storage.objects;
CREATE POLICY proof_videos_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'proof-videos'
    AND (
      public.is_staff()
      OR public.is_deal_party((string_to_array(name, '/'))[1]::uuid)
    )
  );

-- Grants
GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT ON public.safu_settings, public.staff_case_queue TO authenticated;
GRANT EXECUTE ON FUNCTION public.safu_role() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_staff() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_deal_party(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.transition_deal(uuid, public.deal_status, text, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_deal_receipt(uuid, timestamptz, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.propose_review(uuid, text, integer, boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.approve_review(uuid, boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.auto_release_expired_deals() TO service_role;
