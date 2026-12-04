BEGIN;

INSERT INTO auth.users (id, email, raw_user_meta_data, raw_app_meta_data) VALUES
  ('5e000000-0000-4000-8000-000000000001', 'sla-buyer@example.test', '{}', '{"role":"buyer"}'),
  ('5e000000-0000-4000-8000-000000000002', 'sla-seller@example.test', '{}', '{"role":"seller"}'),
  ('5e000000-0000-4000-8000-000000000003', 'sla-staff@example.test', '{}', '{"role":"staff"}'),
  ('5e000000-0000-4000-8000-000000000004', 'sla-outsider@example.test', '{}', '{"role":"buyer"}');

INSERT INTO public.deals (id, buyer_id, seller_id, title, terms, price_amount, service_fee_amount,
  status, delivered_at, received_at, hardware_warranty_eligible)
SELECT v.id::uuid, '5e000000-0000-4000-8000-000000000001', '5e000000-0000-4000-8000-000000000002',
  'Inspection test deal', 'Check receipt and deadline enforcement.', 5000000, 125000, v.status::deal_status,
  v.received_at - interval '1 hour', v.received_at, v.hardware
FROM (VALUES
  ('5e000000-0000-4000-8000-000000000011', 'HELD', NULL::timestamptz, true),
  ('5e000000-0000-4000-8000-000000000012', 'RELEASED', clock_timestamp() - interval '24 hours', true),
  ('5e000000-0000-4000-8000-000000000013', 'RELEASED', clock_timestamp() - interval '168 hours', true),
  ('5e000000-0000-4000-8000-000000000014', 'RELEASED', clock_timestamp() - interval '1 hour', false)
) AS v(id, status, received_at, hardware);

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"5e000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
SELECT public.transition_deal('5e000000-0000-4000-8000-000000000011', 'DELIVERED', 'Record shipment', NULL,
  '{"proofType":"tracking_number","trackingNumber":"VERIFY-503","carrier":"Test courier"}');

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.delivery_proofs
    WHERE deal_id = '5e000000-0000-4000-8000-000000000011' AND tracking_number = 'VERIFY-503') THEN
    RAISE EXCEPTION 'Shipment did not store tracking';
  END IF;
  IF EXISTS (SELECT 1 FROM public.deals
    WHERE id = '5e000000-0000-4000-8000-000000000011' AND received_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Shipment incorrectly started the inspection window';
  END IF;
  BEGIN
    PERFORM public.confirm_deal_receipt('5e000000-0000-4000-8000-000000000011');
    RAISE EXCEPTION 'Seller was allowed to confirm receipt';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;

SELECT set_config('request.jwt.claims', '{"sub":"5e000000-0000-4000-8000-000000000004","role":"authenticated"}', true);
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.deals WHERE id = '5e000000-0000-4000-8000-000000000011') THEN
    RAISE EXCEPTION 'An unrelated buyer can read the deal';
  END IF;
  BEGIN
    UPDATE public.profiles SET role = 'staff' WHERE id = auth.uid();
    RAISE EXCEPTION 'A buyer could grant themselves the staff role';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;

SELECT set_config('request.jwt.claims', '{"sub":"5e000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
DO $$
DECLARE
  receipt timestamptz;
  example record;
BEGIN
  receipt := public.confirm_deal_receipt('5e000000-0000-4000-8000-000000000011');
  IF receipt IS DISTINCT FROM public.confirm_deal_receipt('5e000000-0000-4000-8000-000000000011') THEN
    RAISE EXCEPTION 'Repeated receipt confirmation reset the window';
  END IF;
  PERFORM public.transition_deal('5e000000-0000-4000-8000-000000000011', 'CONFIRMED', 'Approve payout');
  PERFORM public.submit_inspection_claim('5e000000-0000-4000-8000-000000000011', 'unboxing', 'Screen arrived cracked');
  FOR example IN SELECT * FROM (VALUES
    ('5e000000-0000-4000-8000-000000000012'::uuid, 'unboxing', 'The claim window has closed'),
    ('5e000000-0000-4000-8000-000000000013'::uuid, 'hardware', 'The claim window has closed'),
    ('5e000000-0000-4000-8000-000000000014'::uuid, 'hardware', 'This claim is unavailable for the deal')
  ) AS cases(deal_id, kind, message) LOOP
    BEGIN
      PERFORM public.submit_inspection_claim(example.deal_id, example.kind, 'Describe a hardware fault',
        CASE WHEN example.kind = 'hardware' THEN 'unavailable' END);
      RAISE EXCEPTION 'Ineligible or expired claim was accepted';
    EXCEPTION WHEN raise_exception THEN
      IF SQLERRM <> example.message THEN RAISE; END IF;
    END;
  END LOOP;
END $$;

SELECT set_config('request.jwt.claims', '{"sub":"5e000000-0000-4000-8000-000000000003","role":"authenticated"}', true);
DO $$
DECLARE
  deal uuid := '5e000000-0000-4000-8000-000000000011';
BEGIN
  BEGIN
    PERFORM public.record_seller_payout(deal, 'SLA-BLOCKED');
    RAISE EXCEPTION 'Payout was recorded with an open claim';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'Resolve the inspection claim before disbursing payout' THEN RAISE; END IF;
  END;
  PERFORM public.resolve_inspection_claim(
    (SELECT id FROM public.inspection_claims WHERE deal_id = deal AND kind = 'unboxing'),
    'Both parties agreed on a replacement screen.'
  );
  PERFORM public.record_seller_payout(deal, 'SLA-PAID');
  IF NOT EXISTS (SELECT 1 FROM public.payments
    WHERE deal_id = deal AND direction = 'out' AND amount_centavos = 5000000) THEN
    RAISE EXCEPTION 'The payout did not use the original full item price';
  END IF;
END $$;

SELECT set_config('request.jwt.claims', '{"sub":"5e000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
INSERT INTO storage.objects (bucket_id, name) VALUES ('safeswap-claim-evidence',
  '5e000000-0000-4000-8000-000000000011/5e000000-0000-4000-8000-000000000001/battery.pdf');
SELECT public.submit_inspection_claim('5e000000-0000-4000-8000-000000000011', 'hardware',
  'The Windows Battery Report shows a failing battery.', 'battery_report',
  '5e000000-0000-4000-8000-000000000011/5e000000-0000-4000-8000-000000000001/battery.pdf');

SELECT set_config('request.jwt.claims', '{"sub":"5e000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'safeswap-claim-evidence') THEN
    RAISE EXCEPTION 'Seller can read the buyer diagnostic attachment';
  END IF;
END $$;

SELECT set_config('request.jwt.claims', '{"sub":"5e000000-0000-4000-8000-000000000003","role":"authenticated"}', true);
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'safeswap-claim-evidence'
    AND name = '5e000000-0000-4000-8000-000000000011/5e000000-0000-4000-8000-000000000001/battery.pdf') THEN
    RAISE EXCEPTION 'Staff cannot read the diagnostic attachment';
  END IF;
END $$;

ROLLBACK;
