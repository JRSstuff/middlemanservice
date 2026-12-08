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
