-- Record receipt independently from shipment and from payout approval.
ALTER TABLE public.deals
  ADD COLUMN received_at timestamptz,
  ADD CONSTRAINT deals_receipt_after_shipping
    CHECK (received_at IS NULL OR (delivered_at IS NOT NULL AND received_at >= delivered_at));

-- Keep either bootstrap schema's existing creation policy and add the receipt check.
CREATE POLICY deals_insert_without_receipt ON public.deals
  AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (received_at IS NULL AND delivered_at IS NULL);

-- Draft edits can change deal details. Receipt and shipment times are server-managed.
REVOKE UPDATE ON public.deals FROM PUBLIC, anon, authenticated;
GRANT UPDATE (title, description, terms) ON public.deals TO authenticated;

CREATE FUNCTION public.confirm_deal_receipt(
  p_deal_id uuid,
  p_verified_at timestamptz DEFAULT NULL,
  p_verification_note text DEFAULT NULL
)
RETURNS timestamptz
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_deal public.deals%ROWTYPE;
  v_now timestamptz;
  v_staff boolean := public.is_staff();
BEGIN
  SELECT * INTO v_deal FROM public.deals WHERE id = p_deal_id FOR UPDATE;
  IF NOT FOUND OR auth.uid() IS NULL OR (auth.uid() <> v_deal.buyer_id AND NOT v_staff) THEN
    RAISE EXCEPTION 'Only the buyer or staff can record receipt' USING ERRCODE = '42501';
  END IF;
  IF v_deal.received_at IS NOT NULL THEN RETURN v_deal.received_at; END IF;

  v_now := clock_timestamp();
  IF p_verified_at IS NOT NULL OR p_verification_note IS NOT NULL THEN
    IF NOT v_staff OR p_verified_at IS NULL OR p_verified_at > v_now
      OR char_length(coalesce(btrim(p_verification_note), '')) NOT BETWEEN 10 AND 500 THEN
      RAISE EXCEPTION 'Staff must supply the verified receipt time and its source';
    END IF;
  ELSIF v_staff OR v_deal.status <> 'DELIVERED' THEN
    RAISE EXCEPTION 'Receipt can be confirmed after shipment';
  END IF;

  IF v_deal.status NOT IN ('DELIVERED', 'CONFIRMED', 'PAYOUT_PENDING', 'RELEASED')
    OR v_deal.delivered_at IS NULL OR coalesce(p_verified_at, v_now) < v_deal.delivered_at THEN
    RAISE EXCEPTION 'Receipt must be after the recorded shipment';
  END IF;

  UPDATE public.deals SET received_at = coalesce(p_verified_at, v_now) WHERE id = p_deal_id
    RETURNING received_at INTO v_now;
  INSERT INTO public.deal_timeline (deal_id, actor_id, from_status, to_status, action, note)
  VALUES (p_deal_id, auth.uid(), v_deal.status, v_deal.status,
    CASE WHEN v_staff THEN 'Staff recorded verified receipt' ELSE 'Buyer confirmed receipt' END,
    p_verification_note);
  RETURN v_now;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.confirm_deal_receipt(uuid, timestamptz, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_deal_receipt(uuid, timestamptz, text) TO authenticated;
