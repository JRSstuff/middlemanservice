-- =====================================================================
-- SAFU live access test: SEED DATA (Makkin, tracker task #63)
-- Run ONCE in the Supabase SQL Editor of the throwaway test project, as postgres.
-- Before running: create 3 users in Authentication > Users > Add user (tick "Auto Confirm User"):
--   buyer1@safu.test, seller1@safu.test, staff1@safu.test   (any password)
-- Then run live_access_test.ps1. Nothing here is rolled back, so it is real data for the live test.
-- =====================================================================
do $$
declare
  v_buyer  uuid := (select id from auth.users where email = 'buyer1@safu.test');
  v_seller uuid := (select id from auth.users where email = 'seller1@safu.test');
  v_staff  uuid := (select id from auth.users where email = 'staff1@safu.test');
begin
  if v_buyer is null or v_seller is null or v_staff is null then
    raise exception 'Create buyer1@safu.test, seller1@safu.test and staff1@safu.test in Authentication > Users first.';
  end if;

  update public.profiles set role = 'seller' where id = v_seller;
  update public.profiles set role = 'staff'  where id = v_staff;
  update public.profiles set age_verified_at = now() where id in (v_buyer, v_seller, v_staff);

  insert into public.listings (id, seller_id, title, brand, model, price_centavos, status) values
    ('c0c0c0c0-0000-0000-0000-00000000000a', v_seller, 'Access test laptop A', 'Lenovo', 'T14', 800000, 'active'),
    ('c0c0c0c0-0000-0000-0000-00000000000b', v_seller, 'Access test laptop B', 'Acer', 'Aspire 5', 800000, 'active');

  insert into public.deals (id, listing_id, buyer_id, seller_id, amount_centavos) values
    ('d0d0d0d0-0000-0000-0000-00000000000a', 'c0c0c0c0-0000-0000-0000-00000000000a', v_buyer, v_seller, 800000),
    ('d0d0d0d0-0000-0000-0000-00000000000b', 'c0c0c0c0-0000-0000-0000-00000000000b', v_buyer, v_seller, 800000);

  -- Deal A has a dispute (staff may see its videos). Deal B has none (staff may not).
  insert into public.disputes (deal_id, opened_by, issue_type, issue_description, report_day, status)
  values ('d0d0d0d0-0000-0000-0000-00000000000a', v_buyer, 'functional_failure', 'Battery drains in twenty minutes', 3, 'negotiating');

  insert into public.videos (id, deal_id, uploader_id, kind, storage_path, mime_type, size_bytes, fingerprint_sha256) values
    ('e0e0e0e0-0000-0000-0000-000000000001', 'd0d0d0d0-0000-0000-0000-00000000000a', v_seller, 'packing',
     'd0d0d0d0-0000-0000-0000-00000000000a/packing/e0e0e0e0-0000-0000-0000-000000000001.mp4', 'video/mp4', 1000, repeat('a', 64)),
    ('e0e0e0e0-0000-0000-0000-000000000002', 'd0d0d0d0-0000-0000-0000-00000000000b', v_seller, 'packing',
     'd0d0d0d0-0000-0000-0000-00000000000b/packing/e0e0e0e0-0000-0000-0000-000000000002.mp4', 'video/mp4', 1000, repeat('b', 64));
  insert into public.videos (id, deal_id, uploader_id, kind, storage_path, mime_type, size_bytes, fingerprint_sha256, deleted_at) values
    ('e0e0e0e0-0000-0000-0000-000000000003', 'd0d0d0d0-0000-0000-0000-00000000000a', v_seller, 'packing',
     'd0d0d0d0-0000-0000-0000-00000000000a/packing/e0e0e0e0-0000-0000-0000-000000000003.mp4', 'video/mp4', 1000, repeat('c', 64), now());

  insert into storage.objects (bucket_id, name) values
    ('proof-videos', 'd0d0d0d0-0000-0000-0000-00000000000a/packing/e0e0e0e0-0000-0000-0000-000000000001.mp4'),
    ('proof-videos', 'd0d0d0d0-0000-0000-0000-00000000000b/packing/e0e0e0e0-0000-0000-0000-000000000002.mp4'),
    ('proof-videos', 'd0d0d0d0-0000-0000-0000-00000000000a/packing/e0e0e0e0-0000-0000-0000-000000000003.mp4');
end $$;

select 'seed ok' as result;
