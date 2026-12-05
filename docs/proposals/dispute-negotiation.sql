-- =====================================================================
-- Proposal: Server-side Dispute Negotiation extensions for Week 2 UI
-- Reference: src/lib/dispute-rules.ts & src/lib/dispute-negotiation-api.ts
-- Base schema: supabase/migrations/20261121000100_safu_core_schema.sql
--
-- Purpose:
--   Align Lanz's `public.disputes` table (which already stores
--   `buyer_offer_bps` and `seller_counter_bps` in basis points) with
--   the Week 2 negotiation rules:
--     1. 15-20% discount cap (1500..2000 bps)
--     2. 1 buyer offer + 1 seller counter (strictly lower than buyer offer)
--     3. 7-day post-delivery report window
--     4. 24-hour response deadline per turn + automatic staff escalation
--     5. Seller-pays-return-shipping flag on undisclosed defects
--
-- Note: This is a proposal for Lanz (Database / Algorithms & Data) to
-- review before adding a migration.
-- =====================================================================

-- 1. Columns needed by the Week 2 negotiation UI on `public.disputes`
ALTER TABLE public.disputes
  ADD COLUMN IF NOT EXISTS respond_by TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS agreed_bps INTEGER CHECK (agreed_bps BETWEEN 1500 AND 2000),
  ADD COLUMN IF NOT EXISTS escalation_reason TEXT CHECK (
    escalation_reason IN (
      'buyer_requested',
      'seller_requested',
      'seller_no_counter_possible',
      'response_timeout'
    )
  ),
  ADD COLUMN IF NOT EXISTS seller_counter_note TEXT CHECK (
    seller_counter_note IS NULL OR char_length(seller_counter_note) <= 200
  );

-- 2. Enforce the 15-20% cap (1500..2000 bps) on offers and counters
-- (In 20261121000100_safu_core_schema.sql, buyer_offer_bps allows 1..2000
-- and seller_counter_bps allows 0..2000. Tighten if 15-20% applies to all offers.)
ALTER TABLE public.disputes
  DROP CONSTRAINT IF EXISTS disputes_buyer_offer_bps_cap,
  ADD CONSTRAINT disputes_buyer_offer_bps_cap
    CHECK (buyer_offer_bps IS NULL OR buyer_offer_bps BETWEEN 1500 AND 2000),
  DROP CONSTRAINT IF EXISTS disputes_seller_counter_bps_cap,
  ADD CONSTRAINT disputes_seller_counter_bps_cap
    CHECK (seller_counter_bps IS NULL OR (
      seller_counter_bps BETWEEN 1500 AND 2000
      AND seller_counter_bps < buyer_offer_bps
    ));

-- 3. Auto-escalate negotiations whose 24-hour response window expired
-- Schedule via pg_cron or Supabase Scheduled Edge Function every 5 minutes.
CREATE OR REPLACE FUNCTION public.escalate_expired_dispute_negotiations()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_count INTEGER := 0;
BEGIN
  UPDATE public.disputes
  SET
    status = 'awaiting_staff',
    escalation_reason = 'response_timeout',
    respond_by = NULL
  WHERE status = 'negotiating'
    AND respond_by IS NOT NULL
    AND respond_by <= now();

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;
