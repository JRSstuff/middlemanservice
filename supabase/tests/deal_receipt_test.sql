BEGIN;

INSERT INTO auth.users (id, email, raw_user_meta_data, raw_app_meta_data) VALUES
  ('f0200000-0000-0000-0000-000000000001', 'receipt-buyer@example.test', '{}', '{"role":"buyer"}'),
  ('f0200000-0000-0000-0000-000000000002', 'receipt-seller@example.test', '{}', '{"role":"seller"}'),
  ('f0200000-0000-0000-0000-000000000003', 'receipt-staff@example.test', '{}', '{"role":"staff"}');

INSERT INTO public.deals (id, buyer_id, seller_id, title, terms, status, price_amount, delivered_at)
VALUES
  ('f0200000-0000-0000-0000-000000000004', 'f0200000-0000-0000-0000-000000000001',
    'f0200000-0000-0000-0000-000000000002', 'Buyer receipt', 'Confirm after shipment',
    'DELIVERED', 10000, clock_timestamp() - interval '2 days'),
  ('f0200000-0000-0000-0000-000000000005', 'f0200000-0000-0000-0000-000000000001',
    'f0200000-0000-0000-0000-000000000002', 'Verified receipt', 'Confirm after shipment',
    'PAYOUT_PENDING', 10000, clock_timestamp() - interval '2 days');

SET LOCAL ROLE authenticated;

SELECT set_config('request.jwt.claims', '{"sub":"f0200000-0000-0000-0000-000000000001","role":"authenticated"}', true);
DO $$
DECLARE
  receipt timestamptz;
  started_at timestamptz := clock_timestamp();
  deal_id constant uuid := 'f0200000-0000-0000-0000-000000000004';
BEGIN
  receipt := public.confirm_deal_receipt(deal_id);
  IF receipt < started_at OR receipt > clock_timestamp() THEN
    RAISE EXCEPTION 'Buyer receipt must use the server clock';
  END IF;
  IF public.confirm_deal_receipt(deal_id) IS DISTINCT FROM receipt THEN
    RAISE EXCEPTION 'A repeated confirmation changed the receipt time';
  END IF;
END;
$$;

SELECT set_config('request.jwt.claims', '{"sub":"f0200000-0000-0000-0000-000000000003","role":"authenticated"}', true);
DO $$
DECLARE
  verified_at timestamptz := clock_timestamp() - interval '1 day';
BEGIN
  IF public.confirm_deal_receipt(
      'f0200000-0000-0000-0000-000000000005', verified_at, 'Signed courier delivery record'
    ) IS DISTINCT FROM verified_at THEN
    RAISE EXCEPTION 'Verified receipt time was not retained';
  END IF;
END;
$$;

RESET ROLE;

DO $$
BEGIN
  IF (SELECT count(*) FROM public.deal_timeline
      WHERE deal_id = 'f0200000-0000-0000-0000-000000000004'
      AND action = 'Buyer confirmed receipt') <> 1 THEN
    RAISE EXCEPTION 'Receipt retries must write exactly one timeline event';
  END IF;
  IF (SELECT status FROM public.deals WHERE id = 'f0200000-0000-0000-0000-000000000004') <> 'DELIVERED' THEN
    RAISE EXCEPTION 'Recording receipt must not move the deal to payout';
  END IF;
  IF has_column_privilege('authenticated', 'public.deals', 'received_at', 'UPDATE')
    OR has_function_privilege('anon', 'public.confirm_deal_receipt(uuid,timestamptz,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Receipt write permissions are too broad';
  END IF;
END;
$$;

ROLLBACK;
