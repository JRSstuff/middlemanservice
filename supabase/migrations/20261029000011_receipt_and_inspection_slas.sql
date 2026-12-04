ALTER TABLE public.deals
  ADD COLUMN received_at timestamptz,
  ADD COLUMN hardware_warranty_eligible boolean NOT NULL DEFAULT false;

-- Receipt is written by the receipt RPC, including on older deals with verified evidence.
DROP POLICY deals_insert_participant ON public.deals;
CREATE POLICY deals_insert_participant ON public.deals FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() IN (buyer_id, seller_id) AND buyer_id <> seller_id
    AND status = 'CREATED' AND delivered_at IS NULL
    AND confirmed_at IS NULL AND received_at IS NULL
  );

REVOKE UPDATE ON public.deals FROM authenticated;
GRANT UPDATE (title, description, terms) ON public.deals TO authenticated;
REVOKE INSERT, UPDATE ON public.profiles FROM authenticated;
GRANT UPDATE (display_name, avatar_url, phone) ON public.profiles TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.delivery_proofs FROM authenticated;

CREATE POLICY staff_read_deals ON public.deals FOR SELECT TO authenticated
  USING (public.is_staff());
CREATE POLICY staff_read_timeline ON public.deal_timeline FOR SELECT TO authenticated
  USING (public.is_staff());
CREATE POLICY staff_read_delivery_proofs ON public.delivery_proofs FOR SELECT TO authenticated
  USING (public.is_staff());

CREATE TABLE public.inspection_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  deal_id uuid NOT NULL REFERENCES public.deals(id) ON DELETE RESTRICT,
  buyer_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  kind text NOT NULL CHECK (kind IN ('unboxing', 'hardware')),
  description text NOT NULL CHECK (char_length(description) BETWEEN 10 AND 2000),
  diagnostic text CHECK (diagnostic IN ('furmark', 'crystaldiskinfo', 'battery_report', 'unavailable')),
  evidence_path text,
  created_at timestamptz NOT NULL,
  resolved_at timestamptz,
  resolved_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  resolution_notes text,
  UNIQUE (deal_id, kind)
);

ALTER TABLE public.inspection_claims ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.inspection_claims FROM anon, authenticated;
GRANT SELECT ON public.inspection_claims TO authenticated;
CREATE POLICY inspection_claims_read ON public.inspection_claims FOR SELECT TO authenticated
  USING (public.is_deal_participant(deal_id) OR public.is_staff());

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('safeswap-claim-evidence', 'safeswap-claim-evidence', false, 52428800,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'text/plain', 'video/mp4', 'video/webm']);

CREATE POLICY inspection_evidence_upload ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'safeswap-claim-evidence'
    AND (storage.foldername(name))[2] = auth.uid()::text
    AND EXISTS (SELECT 1 FROM public.deals
      WHERE id::text = (storage.foldername(name))[1] AND buyer_id = auth.uid()));

CREATE POLICY inspection_evidence_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'safeswap-claim-evidence'
    AND (public.is_staff() OR (storage.foldername(name))[2] = auth.uid()::text));

CREATE POLICY inspection_evidence_delete_unsent ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'safeswap-claim-evidence'
    AND (storage.foldername(name))[2] = auth.uid()::text
    AND NOT EXISTS (SELECT 1 FROM public.inspection_claims WHERE evidence_path = name));

CREATE FUNCTION public.inspection_server_time()
RETURNS timestamptz LANGUAGE sql VOLATILE SET search_path = public AS $$
  SELECT clock_timestamp();
$$;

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

CREATE FUNCTION public.submit_inspection_claim(
  p_deal_id uuid, p_kind text, p_description text,
  p_diagnostic text DEFAULT NULL, p_evidence_path text DEFAULT NULL
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_deal public.deals%ROWTYPE;
  v_now timestamptz;
  v_id uuid;
BEGIN
  SELECT * INTO v_deal FROM public.deals WHERE id = p_deal_id FOR UPDATE;
  IF NOT FOUND OR auth.uid() IS NULL OR auth.uid() <> v_deal.buyer_id THEN
    RAISE EXCEPTION 'Only the buyer can submit an inspection claim' USING ERRCODE = '42501';
  END IF;
  IF p_kind IS NULL OR p_kind NOT IN ('unboxing', 'hardware')
    OR (p_kind = 'hardware' AND NOT v_deal.hardware_warranty_eligible)
    OR v_deal.received_at IS NULL OR v_deal.status IN ('CANCELLED', 'REFUNDED', 'EXPIRED') THEN
    RAISE EXCEPTION 'This claim is unavailable for the deal';
  END IF;
  v_now := clock_timestamp();
  IF v_now >= v_deal.received_at + (CASE p_kind
    WHEN 'unboxing' THEN interval '24 hours' ELSE interval '168 hours' END) THEN
    RAISE EXCEPTION 'The claim window has closed';
  END IF;
  IF char_length(coalesce(btrim(p_description), '')) NOT BETWEEN 10 AND 2000 THEN
    RAISE EXCEPTION 'Describe the issue in 10 to 2000 characters';
  END IF;
  IF p_kind = 'hardware' AND (p_diagnostic IS NULL OR p_diagnostic NOT IN
    ('furmark', 'crystaldiskinfo', 'battery_report', 'unavailable')
    OR (p_diagnostic <> 'unavailable' AND p_evidence_path IS NULL)) THEN
    RAISE EXCEPTION 'Attach the relevant diagnostic or explain why it cannot run';
  END IF;
  IF p_kind = 'unboxing' AND p_diagnostic IS NOT NULL THEN
    RAISE EXCEPTION 'Diagnostics apply to hardware claims';
  END IF;
  IF p_evidence_path IS NOT NULL AND (
    split_part(p_evidence_path, '/', 1) <> p_deal_id::text
    OR split_part(p_evidence_path, '/', 2) <> auth.uid()::text
    OR NOT EXISTS (SELECT 1 FROM storage.objects
      WHERE bucket_id = 'safeswap-claim-evidence' AND name = p_evidence_path)) THEN
    RAISE EXCEPTION 'Evidence must belong to the buyer and deal';
  END IF;

  INSERT INTO public.inspection_claims (deal_id, buyer_id, kind, description, diagnostic, evidence_path, created_at)
  VALUES (p_deal_id, auth.uid(), p_kind, btrim(p_description), p_diagnostic, p_evidence_path, v_now)
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE FUNCTION public.resolve_inspection_claim(p_claim_id uuid, p_notes text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_staff() THEN
    RAISE EXCEPTION 'Staff access required' USING ERRCODE = '42501';
  END IF;
  IF char_length(coalesce(btrim(p_notes), '')) NOT BETWEEN 10 AND 2000 THEN
    RAISE EXCEPTION 'Record the resolution in 10 to 2000 characters';
  END IF;
  PERFORM 1 FROM public.deals
    WHERE id = (SELECT deal_id FROM public.inspection_claims WHERE id = p_claim_id) FOR UPDATE;
  UPDATE public.inspection_claims
    SET resolved_at = clock_timestamp(), resolved_by = auth.uid(), resolution_notes = btrim(p_notes)
    WHERE id = p_claim_id AND resolved_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'No open claim found'; END IF;
END;
$$;

-- Keep the existing transition graph and audit/notification behavior behind these additional checks.
-- Reinstall the existing rules with a scalar JSON return for already migrated databases.
CREATE FUNCTION public.transition_deal_before_inspection(
  p_deal_id UUID,
  p_target_status deal_status,
  p_action TEXT,
  p_note TEXT DEFAULT NULL,
  p_metadata JSONB DEFAULT '{}'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_deal RECORD;
  v_actor_id UUID;
  v_is_service_role BOOLEAN := false;
  v_is_staff BOOLEAN := false;
  v_actor_role TEXT;
  v_allowed BOOLEAN := false;
  v_counterparty_id UUID;
  v_first_verifier UUID;
  v_payout_threshold BIGINT := 5000000; -- 50,000.00 PHP default threshold for four-eyes approval
BEGIN
  v_actor_id := auth.uid();

  -- Detect service_role
  IF current_setting('request.jwt.claims', true) IS NOT NULL THEN
    IF (current_setting('request.jwt.claims', true)::jsonb ->> 'role') = 'service_role' THEN
      v_is_service_role := true;
    END IF;
  END IF;

  -- Detect staff or admin
  IF v_actor_id IS NOT NULL THEN
    SELECT (role IN ('staff', 'admin')) INTO v_is_staff FROM public.profiles WHERE id = v_actor_id;
  END IF;

  -- Fetch deal
  SELECT * INTO v_deal FROM public.deals WHERE id = p_deal_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Deal with id % not found', p_deal_id USING ERRCODE = 'P0002';
  END IF;

  -- Determine role
  IF v_is_service_role THEN
    v_actor_role := 'system';
  ELSIF v_is_staff THEN
    v_actor_role := 'staff';
  ELSIF v_actor_id = v_deal.buyer_id THEN
    v_actor_role := 'buyer';
  ELSIF v_actor_id = v_deal.seller_id THEN
    v_actor_role := 'seller';
  ELSE
    RAISE EXCEPTION 'Unauthorized: User % is not permitted to act on deal %', v_actor_id, p_deal_id USING ERRCODE = '42501';
  END IF;

  -- State machine transition rules for Manual QR Ph escrow flow:
  -- CREATED
  IF v_deal.status = 'CREATED' THEN
    IF p_target_status = 'PAYMENT_SUBMITTED' AND v_actor_role IN ('buyer', 'system') THEN
      v_allowed := true;
    ELSIF p_target_status = 'CANCELLED' AND v_actor_role IN ('buyer', 'seller', 'staff', 'system') THEN
      v_allowed := true;
    ELSIF p_target_status = 'EXPIRED' AND v_actor_role IN ('staff', 'system') THEN
      v_allowed := true;
    END IF;

  -- PAYMENT_SUBMITTED (Buyer uploaded proof, waiting for SafeSwap staff verification)
  ELSIF v_deal.status = 'PAYMENT_SUBMITTED' THEN
    IF p_target_status = 'HELD' AND v_actor_role IN ('staff', 'system') THEN
      v_allowed := true;
    ELSIF p_target_status = 'PAYMENT_REJECTED' AND v_actor_role IN ('staff', 'system') THEN
      v_allowed := true;
    ELSIF p_target_status = 'CANCELLED' AND v_actor_role IN ('buyer', 'staff', 'system') THEN
      v_allowed := true;
    END IF;

  -- PAYMENT_REJECTED (Staff rejected buyer receipt, buyer may resubmit with corrected proof)
  ELSIF v_deal.status = 'PAYMENT_REJECTED' THEN
    IF p_target_status = 'PAYMENT_SUBMITTED' AND v_actor_role IN ('buyer', 'system') THEN
      v_allowed := true;
    ELSIF p_target_status = 'CANCELLED' AND v_actor_role IN ('buyer', 'staff', 'system') THEN
      v_allowed := true;
    END IF;

  -- HELD (Funds verified and securely held in SafeSwap account. Seller CANNOT withdraw yet)
  ELSIF v_deal.status = 'HELD' THEN
    IF p_target_status = 'DELIVERED' AND v_actor_role IN ('seller', 'staff', 'system') THEN
      v_allowed := true;
    ELSIF p_target_status = 'DISPUTED' AND v_actor_role IN ('buyer', 'seller', 'staff') THEN
      v_allowed := true;
    ELSIF p_target_status = 'REFUNDED' AND v_actor_role IN ('staff', 'system') THEN
      v_allowed := true;
    ELSIF p_target_status = 'EXPIRED' AND v_actor_role IN ('staff', 'system') THEN
      v_allowed := true;
    END IF;

  -- DELIVERED (Seller fulfilled delivery, buyer inspects)
  ELSIF v_deal.status = 'DELIVERED' THEN
    IF p_target_status = 'CONFIRMED' AND v_actor_role IN ('buyer', 'staff', 'system') THEN
      v_allowed := true;
    ELSIF p_target_status = 'PAYOUT_PENDING' AND v_actor_role IN ('buyer', 'staff', 'system') THEN
      v_allowed := true;
    ELSIF p_target_status = 'DISPUTED' AND v_actor_role IN ('buyer', 'seller', 'staff') THEN
      v_allowed := true;
    END IF;

  -- CONFIRMED -> PAYOUT_PENDING (Staff queued payout to seller)
  ELSIF v_deal.status = 'CONFIRMED' THEN
    IF p_target_status = 'PAYOUT_PENDING' AND v_actor_role IN ('buyer', 'staff', 'system') THEN
      v_allowed := true;
    ELSIF p_target_status = 'RELEASED' AND v_actor_role IN ('staff', 'system') THEN
      v_allowed := true;
    END IF;

  -- PAYOUT_PENDING (Staff is sending manual payout via QR Ph/InstaPay)
  ELSIF v_deal.status = 'PAYOUT_PENDING' THEN
    IF p_target_status = 'RELEASED' AND v_actor_role IN ('staff', 'system') THEN
      -- FOUR-EYES RULE:
      -- Check if the deal was verified by this same staff member
      SELECT reviewed_by INTO v_first_verifier
      FROM public.payments
      WHERE deal_id = p_deal_id AND direction = 'in' AND status = 'verified'
      ORDER BY created_at DESC LIMIT 1;

      IF v_first_verifier IS NOT NULL AND v_actor_id IS NOT NULL AND v_first_verifier = v_actor_id AND NOT v_is_service_role THEN
        RAISE EXCEPTION 'Four-Eyes Rule Violation: The staff member who verified the buyer deposit cannot also approve the seller payout.'
          USING ERRCODE = '42501';
      END IF;

      v_allowed := true;
    ELSIF p_target_status = 'DISPUTED' AND v_actor_role IN ('buyer', 'seller', 'staff') THEN
      v_allowed := true;
    END IF;

  -- DISPUTED (Staff resolution)
  ELSIF v_deal.status = 'DISPUTED' THEN
    IF p_target_status = 'CONFIRMED' AND v_actor_role IN ('staff', 'system') THEN
      v_allowed := true;
    ELSIF p_target_status = 'PAYOUT_PENDING' AND v_actor_role IN ('staff', 'system') THEN
      v_allowed := true;
    ELSIF p_target_status = 'RELEASED' AND v_actor_role IN ('staff', 'system') THEN
      v_allowed := true;
    ELSIF p_target_status = 'REFUNDED' AND v_actor_role IN ('staff', 'system') THEN
      v_allowed := true;
    END IF;

  -- EXPIRED
  ELSIF v_deal.status = 'EXPIRED' THEN
    IF p_target_status IN ('CONFIRMED', 'PAYOUT_PENDING', 'RELEASED', 'REFUNDED') AND v_actor_role IN ('staff', 'system') THEN
      v_allowed := true;
    END IF;
  END IF;

  IF NOT v_allowed THEN
    RAISE EXCEPTION 'Illegal state transition: Cannot move deal from % to % as %',
      v_deal.status, p_target_status, v_actor_role USING ERRCODE = 'P0001';
  END IF;

  -- Update deal
  UPDATE public.deals
  SET
    status = p_target_status,
    delivered_at = CASE WHEN p_target_status = 'DELIVERED' THEN timezone('utc', now()) ELSE delivered_at END,
    confirmed_at = CASE WHEN p_target_status IN ('CONFIRMED', 'PAYOUT_PENDING') AND confirmed_at IS NULL THEN timezone('utc', now()) ELSE confirmed_at END,
    updated_at = timezone('utc', now())
  WHERE id = p_deal_id;

  -- Insert Timeline
  INSERT INTO public.deal_timeline (deal_id, actor_id, from_status, to_status, action, note)
  VALUES (p_deal_id, v_actor_id, v_deal.status, p_target_status, p_action, p_note);

  -- Insert Audit Log
  INSERT INTO public.audit_log (deal_id, actor_id, from_status, to_status, reason, metadata)
  VALUES (
    p_deal_id,
    v_actor_id,
    v_deal.status,
    p_target_status,
    COALESCE(p_note, p_action),
    jsonb_build_object(
      'actor_role', v_actor_role,
      'extra', p_metadata
    )
  );

  -- Insert Staff Audit if performed by staff
  IF v_is_staff AND v_actor_id IS NOT NULL THEN
    INSERT INTO public.staff_actions (staff_id, action, target_deal_id, metadata)
    VALUES (
      v_actor_id,
      'STATUS_TRANSITION_' || p_target_status::text,
      p_deal_id,
      jsonb_build_object('from', v_deal.status, 'to', p_target_status, 'note', p_note)
    );
  END IF;

  -- Counterparty In-App Notification
  IF v_actor_role = 'buyer' THEN
    v_counterparty_id := v_deal.seller_id;
  ELSIF v_actor_role = 'seller' THEN
    v_counterparty_id := v_deal.buyer_id;
  END IF;

  IF v_counterparty_id IS NOT NULL THEN
    INSERT INTO public.notifications (user_id, deal_id, type, title, body)
    VALUES (
      v_counterparty_id,
      p_deal_id,
      'STATUS_CHANGE',
      'Deal Update: ' || p_target_status::text,
      p_action || CASE WHEN p_note IS NOT NULL THEN ' - ' || p_note ELSE '' END
    );
  ELSIF v_actor_role IN ('staff', 'system') THEN
    INSERT INTO public.notifications (user_id, deal_id, type, title, body)
    VALUES
      (v_deal.buyer_id, p_deal_id, 'STATUS_CHANGE', 'Deal Update: ' || p_target_status::text, p_action),
      (v_deal.seller_id, p_deal_id, 'STATUS_CHANGE', 'Deal Update: ' || p_target_status::text, p_action);
  END IF;

  RETURN (SELECT to_jsonb(d) FROM public.deals d WHERE d.id = p_deal_id);
END;
$$;

REVOKE ALL ON FUNCTION public.transition_deal_before_inspection(uuid, public.deal_status, text, text, jsonb)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.transition_deal(
  p_deal_id uuid, p_target_status public.deal_status, p_action text,
  p_note text DEFAULT NULL, p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_deal public.deals%ROWTYPE;
  v_proof_type text;
  v_tracking text;
  v_result jsonb;
BEGIN
  SELECT * INTO v_deal FROM public.deals WHERE id = p_deal_id FOR UPDATE;
  IF NOT FOUND OR (coalesce(auth.role(), '') <> 'service_role'
    AND (auth.uid() IS NULL OR (auth.uid() NOT IN (v_deal.buyer_id, v_deal.seller_id) AND NOT public.is_staff()))) THEN
    RAISE EXCEPTION 'Deal not found' USING ERRCODE = '42501';
  END IF;
  IF p_target_status IN ('CONFIRMED', 'PAYOUT_PENDING') AND v_deal.status = 'DELIVERED'
    AND v_deal.received_at IS NULL THEN
    RAISE EXCEPTION 'Confirm receipt before approving payout';
  END IF;
  IF p_target_status = 'RELEASED' THEN
    RAISE EXCEPTION 'Use the staff payout recording operation';
  END IF;

  IF p_target_status = 'DELIVERED' THEN
    v_proof_type := coalesce(p_metadata->>'proofType', 'tracking_number');
    v_tracking := nullif(btrim(p_metadata->>'trackingNumber'), '');
    IF v_proof_type NOT IN ('tracking_number', 'notes')
      OR (v_proof_type = 'tracking_number' AND coalesce(char_length(v_tracking), 0) NOT BETWEEN 3 AND 120)
      OR (v_proof_type = 'notes' AND coalesce(char_length(btrim(p_metadata->>'notes')), 0) < 3) THEN
      RAISE EXCEPTION 'Provide a courier tracking number or digital delivery notes';
    END IF;
  END IF;

  v_result := public.transition_deal_before_inspection(p_deal_id, p_target_status, p_action, p_note, p_metadata);
  IF p_target_status = 'DELIVERED' THEN
    INSERT INTO public.delivery_proofs (deal_id, seller_id, proof_type, tracking_number, carrier, notes)
    VALUES (p_deal_id, v_deal.seller_id, v_proof_type::public.proof_type, v_tracking,
      nullif(btrim(p_metadata->>'carrier'), ''), nullif(btrim(p_metadata->>'notes'), ''));
  END IF;
  RETURN v_result;
END;
$$;

CREATE FUNCTION public.record_seller_payout(p_deal_id uuid, p_reference text, p_proof_path text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_deal public.deals%ROWTYPE;
  v_staff uuid := auth.uid();
  v_ref text := upper(btrim(p_reference));
BEGIN
  IF v_staff IS NULL OR NOT public.is_staff() THEN
    RAISE EXCEPTION 'Staff access required' USING ERRCODE = '42501';
  END IF;
  IF coalesce(char_length(v_ref), 0) NOT BETWEEN 4 AND 120 THEN
    RAISE EXCEPTION 'Provide a valid payout reference';
  END IF;
  SELECT * INTO v_deal FROM public.deals WHERE id = p_deal_id FOR UPDATE;
  IF NOT FOUND OR v_deal.status NOT IN ('CONFIRMED', 'PAYOUT_PENDING', 'DISPUTED') THEN
    RAISE EXCEPTION 'This deal is not ready for payout';
  END IF;
  IF v_staff = (SELECT reviewed_by FROM public.payments WHERE deal_id = p_deal_id
    AND direction = 'in' AND status = 'verified' ORDER BY created_at DESC LIMIT 1) THEN
    RAISE EXCEPTION 'The deposit verifier cannot record the seller payout' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (SELECT 1 FROM public.inspection_claims WHERE deal_id = p_deal_id AND resolved_at IS NULL) THEN
    RAISE EXCEPTION 'Resolve the inspection claim before disbursing payout';
  END IF;
  PERFORM public.transition_deal_before_inspection(p_deal_id, 'RELEASED', 'Staff recorded the seller payout',
    'Payout reference: ' || v_ref, jsonb_build_object('payoutReference', v_ref));
  INSERT INTO public.payments (deal_id, direction, amount_centavos, currency, reference_number,
    proof_path, status, reviewed_by, reviewed_at)
  VALUES (p_deal_id, 'out', v_deal.price_amount, v_deal.price_currency, v_ref,
    p_proof_path, 'completed', v_staff, clock_timestamp());
  INSERT INTO public.staff_actions (staff_id, action, target_deal_id, metadata)
  VALUES (v_staff, 'EXECUTE_PAYOUT', p_deal_id,
    jsonb_build_object('payoutReference', v_ref, 'amountCentavos', v_deal.price_amount));
END;
$$;

REVOKE EXECUTE ON FUNCTION public.inspection_server_time(),
  public.confirm_deal_receipt(uuid, timestamptz, text),
  public.submit_inspection_claim(uuid, text, text, text, text),
  public.resolve_inspection_claim(uuid, text),
  public.record_seller_payout(uuid, text, text),
  public.transition_deal(uuid, public.deal_status, text, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inspection_server_time(),
  public.confirm_deal_receipt(uuid, timestamptz, text),
  public.submit_inspection_claim(uuid, text, text, text, text),
  public.resolve_inspection_claim(uuid, text),
  public.record_seller_payout(uuid, text, text),
  public.transition_deal(uuid, public.deal_status, text, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.transition_deal(uuid, public.deal_status, text, text, jsonb) TO service_role;
