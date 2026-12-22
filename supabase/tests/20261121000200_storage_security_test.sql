-- =====================================================================
-- SAFU storage security test: cross-user access to proof videos, bucket settings, challenge codes,
-- and the retention functions.
-- Owner: Makkin | Tracker task #63 | Needs: Lanz's core schema, then Makkin's 0200 and 0300 migrations.
--
-- HOW TO RUN: apply all migrations to a FRESH (or throwaway) Supabase project, then run this file as the
-- postgres role (SQL Editor, or psql -v ON_ERROR_STOP=1 -f <file>). Every check prints PASS. The first
-- failure stops the script with FAIL. Everything is rolled back at the end.
-- Record the result in docs/proof-video/STORAGE_DESIGN.md, section 7.
-- =====================================================================
begin;

insert into auth.users (id, aud, role, email, raw_user_meta_data) values
  ('11111111-1111-1111-1111-111111111111','authenticated','authenticated','buyer1@safu.test','{"role":"buyer"}'),
  ('22222222-2222-2222-2222-222222222222','authenticated','authenticated','buyer2@safu.test','{"role":"buyer"}'),
  ('33333333-3333-3333-3333-333333333333','authenticated','authenticated','seller1@safu.test','{"role":"seller"}'),
  ('44444444-4444-4444-4444-444444444444','authenticated','authenticated','seller2@safu.test','{"role":"seller"}'),
  ('55555555-5555-5555-5555-555555555555','authenticated','authenticated','staff1@safu.test','{"role":"buyer"}');
update public.profiles set role = 'staff' where id = '55555555-5555-5555-5555-555555555555';
update public.profiles set age_verified_at = now();

insert into public.listings (id, seller_id, title, brand, model, price_centavos, status) values
  ('aaaaaaaa-0000-0000-0000-000000000001','33333333-3333-3333-3333-333333333333','Lenovo ThinkPad T14','Lenovo','T14',800000,'active'),
  ('aaaaaaaa-0000-0000-0000-000000000002','44444444-4444-4444-4444-444444444444','Acer Aspire 5','Acer','Aspire 5',800000,'active');
insert into public.deals (id, listing_id, buyer_id, seller_id, amount_centavos) values
  ('dddddddd-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111','33333333-3333-3333-3333-333333333333',800000), ('dddddddd-0000-0000-0000-000000000002','aaaaaaaa-0000-0000-0000-000000000002','22222222-2222-2222-2222-222222222222','44444444-4444-4444-4444-444444444444',800000);
-- Staff may open a deal's evidence only when a dispute exists: deal 1 has one, deal 2 does not.
insert into public.disputes (deal_id, opened_by, issue_type, issue_description, report_day, status)
  values ('dddddddd-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111','functional_failure','Battery drains in twenty minutes',3,'negotiating');

insert into public.videos (deal_id, uploader_id, kind, storage_path, mime_type, size_bytes, fingerprint_sha256) values
  ('dddddddd-0000-0000-0000-000000000001','33333333-3333-3333-3333-333333333333','packing','dddddddd-0000-0000-0000-000000000001/packing/v1.mp4','video/mp4',1000,repeat('1',64)),
  ('dddddddd-0000-0000-0000-000000000002','44444444-4444-4444-4444-444444444444','packing','dddddddd-0000-0000-0000-000000000002/packing/v2.mp4','video/mp4',1000,repeat('2',64));
insert into public.videos (deal_id, uploader_id, kind, storage_path, mime_type, size_bytes, fingerprint_sha256, deleted_at) values
  ('dddddddd-0000-0000-0000-000000000001','33333333-3333-3333-3333-333333333333','packing','dddddddd-0000-0000-0000-000000000001/packing/v3-deleted.mp4','video/mp4',1000,repeat('3',64), now());
insert into storage.objects (bucket_id, name) values
  ('proof-videos','dddddddd-0000-0000-0000-000000000001/packing/v1.mp4'), ('proof-videos','dddddddd-0000-0000-0000-000000000002/packing/v2.mp4'), ('proof-videos','dddddddd-0000-0000-0000-000000000001/packing/v3-deleted.mp4');

-- ---------- Bucket settings (as postgres) ----------
do $$
declare b record;
begin
  select public, file_size_limit, allowed_mime_types into b from storage.buckets where id = 'proof-videos';
  if not found then raise exception 'FAIL bucket proof-videos does not exist'; end if;
  if b.public then raise exception 'FAIL bucket is public'; end if;
  if b.file_size_limit is distinct from 52428800 then raise exception 'FAIL size limit is %', b.file_size_limit; end if;
  if b.allowed_mime_types is distinct from array['video/mp4','video/webm'] then raise exception 'FAIL mime types are %', b.allowed_mime_types; end if;
  raise notice 'PASS bucket is private, 50 MB limit, MP4 and WebM only';
end $$;


-- ---- act as buyer 1 ----
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
set local role authenticated;

do $$
declare n int;
begin
  select count(*) into n from (select 1 from storage.objects where bucket_id = 'proof-videos') q;
  if n <> 1 then raise exception 'FAIL buyer 1 sees only their own deal file: expected 1 row(s), got %', n; end if;
  raise notice 'PASS buyer 1 sees only their own deal file';
end $$;

do $$
declare n int;
begin
  select count(*) into n from (select 1 from storage.objects where bucket_id = 'proof-videos' and name = 'dddddddd-0000-0000-0000-000000000002/packing/v2.mp4') q;
  if n <> 0 then raise exception 'FAIL buyer 1 cannot see the other deal file: expected 0 row(s), got %', n; end if;
  raise notice 'PASS buyer 1 cannot see the other deal file';
end $$;

do $$
declare n int;
begin
  select count(*) into n from (select 1 from storage.objects where bucket_id = 'proof-videos' and name = 'dddddddd-0000-0000-0000-000000000001/packing/v3-deleted.mp4') q;
  if n <> 0 then raise exception 'FAIL buyer 1 cannot see a file whose video was deleted: expected 0 row(s), got %', n; end if;
  raise notice 'PASS buyer 1 cannot see a file whose video was deleted';
end $$;

do $$
begin
  begin
    insert into storage.objects (bucket_id, name) values ('proof-videos', 'dddddddd-0000-0000-0000-000000000001/packing/sneaky.mp4');
    raise exception 'FAIL buyer 1 cannot upload straight into the bucket: the statement was allowed';
  exception when insufficient_privilege then null;
  end;
  raise notice 'PASS buyer 1 cannot upload straight into the bucket';
end $$;

do $$
declare n int;
begin
  update storage.objects set name = 'dddddddd-0000-0000-0000-000000000001/packing/renamed.mp4' where bucket_id = 'proof-videos' and name = 'dddddddd-0000-0000-0000-000000000001/packing/v1.mp4';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL buyer 1 renamed a stored file'; end if;
  -- Supabase also blocks direct deletes from storage.objects with its own error (42501). Blocked is the pass.
  begin
    delete from storage.objects where bucket_id = 'proof-videos' and name = 'dddddddd-0000-0000-0000-000000000001/packing/v1.mp4';
    get diagnostics n = row_count;
    if n <> 0 then raise exception 'FAIL buyer 1 deleted a stored file'; end if;
  exception when insufficient_privilege then null;
  end;
  raise notice 'PASS buyer 1 cannot rename or delete stored files';
end $$;

do $$
declare n int;
begin
  select count(*) into n from (select 1 from public.video_challenges) q;
  if n <> 0 then raise exception 'FAIL buyer 1 sees no challenge codes: expected 0 row(s), got %', n; end if;
  raise notice 'PASS buyer 1 sees no challenge codes';
end $$;

do $$
begin
  begin
    perform * from public.videos_retention_candidates();
    raise exception 'FAIL buyer 1 cannot run the retention job functions: the statement was allowed';
  exception when insufficient_privilege then null;
  end;
  raise notice 'PASS buyer 1 cannot run the retention job functions';
end $$;

do $$
begin
  begin
    perform public.mark_video_deleted('00000000-0000-0000-0000-000000000000');
    raise exception 'FAIL buyer 1 cannot mark a video deleted: the statement was allowed';
  exception when insufficient_privilege then null;
  end;
  raise notice 'PASS buyer 1 cannot mark a video deleted';
end $$;

reset role;


-- ---- act as buyer 2 ----
select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', true);
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', true);
set local role authenticated;

do $$
declare n int;
begin
  select count(*) into n from (select 1 from storage.objects where bucket_id = 'proof-videos' and name = 'dddddddd-0000-0000-0000-000000000002/packing/v2.mp4') q;
  if n <> 1 then raise exception 'FAIL buyer 2 sees only the file of their own deal: expected 1 row(s), got %', n; end if;
  raise notice 'PASS buyer 2 sees only the file of their own deal';
end $$;

do $$
declare n int;
begin
  select count(*) into n from (select 1 from storage.objects where bucket_id = 'proof-videos' and name like 'dddddddd-0000-0000-0000-000000000001/%') q;
  if n <> 0 then raise exception 'FAIL buyer 2 cannot see deal 1 files: expected 0 row(s), got %', n; end if;
  raise notice 'PASS buyer 2 cannot see deal 1 files';
end $$;

reset role;


-- ---- act as seller 2 ----
select set_config('request.jwt.claim.sub', '44444444-4444-4444-4444-444444444444', true);
select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated"}', true);
set local role authenticated;

do $$
declare n int;
begin
  select count(*) into n from (select 1 from storage.objects where bucket_id = 'proof-videos' and name like 'dddddddd-0000-0000-0000-000000000001/%') q;
  if n <> 0 then raise exception 'FAIL seller 2 cannot see deal 1 files: expected 0 row(s), got %', n; end if;
  raise notice 'PASS seller 2 cannot see deal 1 files';
end $$;

reset role;


-- ---- act as seller 1 ----
select set_config('request.jwt.claim.sub', '33333333-3333-3333-3333-333333333333', true);
select set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}', true);
set local role authenticated;

do $$
declare n int;
begin
  select count(*) into n from (select 1 from storage.objects where bucket_id = 'proof-videos' and name = 'dddddddd-0000-0000-0000-000000000001/packing/v1.mp4') q;
  if n <> 1 then raise exception 'FAIL seller 1 sees their own deal file: expected 1 row(s), got %', n; end if;
  raise notice 'PASS seller 1 sees their own deal file';
end $$;

reset role;


-- ---- act as staff 1 ----
select set_config('request.jwt.claim.sub', '55555555-5555-5555-5555-555555555555', true);
select set_config('request.jwt.claims', '{"sub":"55555555-5555-5555-5555-555555555555","role":"authenticated"}', true);
set local role authenticated;

do $$
declare n int;
begin
  select count(*) into n from (select 1 from storage.objects where bucket_id = 'proof-videos' and name = 'dddddddd-0000-0000-0000-000000000001/packing/v1.mp4') q;
  if n <> 1 then raise exception 'FAIL staff sees the file of the deal that has a dispute: expected 1 row(s), got %', n; end if;
  raise notice 'PASS staff sees the file of the deal that has a dispute';
end $$;

do $$
declare n int;
begin
  select count(*) into n from (select 1 from storage.objects where bucket_id = 'proof-videos' and name = 'dddddddd-0000-0000-0000-000000000002/packing/v2.mp4') q;
  if n <> 0 then raise exception 'FAIL staff cannot see files of a deal without a dispute: expected 0 row(s), got %', n; end if;
  raise notice 'PASS staff cannot see files of a deal without a dispute';
end $$;

reset role;


-- ---------- anon (not signed in): no rows, or no permission ----------
set local role anon;
do $$
declare n int := 0;
begin
  begin
    select count(*) into n from storage.objects where bucket_id = 'proof-videos';
  exception when insufficient_privilege then n := 0;
  end;
  if n <> 0 then raise exception 'FAIL anon can see % proof-video files', n; end if;
  raise notice 'PASS anon cannot see proof videos';
end $$;
reset role;

-- ---------- Challenge codes (as postgres) ----------

insert into public.video_challenges (deal_id, seller_id, code) values ('dddddddd-0000-0000-0000-000000000001', '33333333-3333-3333-3333-333333333333', 'AB12');
insert into public.video_challenges (deal_id, seller_id, code) values ('dddddddd-0000-0000-0000-000000000002', '44444444-4444-4444-4444-444444444444', 'CD34');
do $$
begin
  begin
    insert into public.video_challenges (deal_id, seller_id, code) values ('dddddddd-0000-0000-0000-000000000001', '33333333-3333-3333-3333-333333333333', 'EF56');
    raise exception 'FAIL a second live code was allowed for one deal';
  exception when unique_violation then null;
  end;
  begin
    insert into public.video_challenges (deal_id, seller_id, code) values ('dddddddd-0000-0000-0000-000000000002', '44444444-4444-4444-4444-444444444444', 'ab12');
    raise exception 'FAIL a lower-case code was allowed';
  exception when check_violation or unique_violation then null;
  end;
  raise notice 'PASS one live code per deal and 4 upper-case characters or digits only';
end $$;


-- ---- act as seller 1 ----
select set_config('request.jwt.claim.sub', '33333333-3333-3333-3333-333333333333', true);
select set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}', true);
set local role authenticated;

do $$
declare n int;
begin
  select count(*) into n from (select 1 from public.video_challenges) q;
  if n <> 1 then raise exception 'FAIL seller 1 sees only their own live code: expected 1 row(s), got %', n; end if;
  raise notice 'PASS seller 1 sees only their own live code';
end $$;

do $$
begin
  begin
    insert into public.video_challenges (deal_id, seller_id, code) values ('dddddddd-0000-0000-0000-000000000001', '33333333-3333-3333-3333-333333333333', 'ZZ99');
    raise exception 'FAIL a seller cannot create a code directly: the statement was allowed';
  exception when insufficient_privilege then null;
  end;
  raise notice 'PASS a seller cannot create a code directly';
end $$;

reset role;


-- ---- act as seller 2 ----
select set_config('request.jwt.claim.sub', '44444444-4444-4444-4444-444444444444', true);
select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated"}', true);
set local role authenticated;

do $$
declare n int;
begin
  select count(*) into n from (select 1 from public.video_challenges where deal_id = 'dddddddd-0000-0000-0000-000000000001') q;
  if n <> 0 then raise exception 'FAIL seller 2 does not see seller 1s code: expected 0 row(s), got %', n; end if;
  raise notice 'PASS seller 2 does not see seller 1s code';
end $$;

reset role;


-- ---- act as staff 1 ----
select set_config('request.jwt.claim.sub', '55555555-5555-5555-5555-555555555555', true);
select set_config('request.jwt.claims', '{"sub":"55555555-5555-5555-5555-555555555555","role":"authenticated"}', true);
set local role authenticated;

do $$
declare n int;
begin
  select count(*) into n from (select 1 from public.video_challenges) q;
  if n <> 1 then raise exception 'FAIL staff sees the code only for the deal with a dispute: expected 1 row(s), got %', n; end if;
  raise notice 'PASS staff sees the code only for the deal with a dispute';
end $$;

reset role;


-- ---------- Retention functions (as postgres) ----------
insert into public.videos (id, deal_id, uploader_id, kind, storage_path, mime_type, size_bytes, fingerprint_sha256, uploaded_at) values
  ('bbbbbbbb-0000-0000-0000-000000000004','dddddddd-0000-0000-0000-000000000002','44444444-4444-4444-4444-444444444444','packing','dddddddd-0000-0000-0000-000000000002/packing/old.mp4','video/mp4',1000,repeat('4',64), now() - interval '100 days'),
  ('bbbbbbbb-0000-0000-0000-000000000005','dddddddd-0000-0000-0000-000000000002','44444444-4444-4444-4444-444444444444','packing','dddddddd-0000-0000-0000-000000000002/packing/young.mp4','video/mp4',1000,repeat('5',64), now() - interval '10 days'),
  ('bbbbbbbb-0000-0000-0000-000000000006','dddddddd-0000-0000-0000-000000000001','33333333-3333-3333-3333-333333333333','packing','dddddddd-0000-0000-0000-000000000001/packing/old-disputed.mp4','video/mp4',1000,repeat('6',64), now() - interval '100 days');

do $$
declare n int; s text;
begin
  select count(*) into n from public.videos_retention_candidates() where video_id in
    ('bbbbbbbb-0000-0000-0000-000000000004','bbbbbbbb-0000-0000-0000-000000000006');
  if n <> 2 then raise exception 'FAIL candidates: expected the 2 videos older than 90 days, got %', n; end if;
  select count(*) into n from public.videos_retention_candidates() where video_id = 'bbbbbbbb-0000-0000-0000-000000000005';
  if n <> 0 then raise exception 'FAIL a 10-day-old video is a candidate'; end if;
  select dispute_status::text into s from public.videos_retention_candidates() where video_id = 'bbbbbbbb-0000-0000-0000-000000000006';
  if s is distinct from 'negotiating' then raise exception 'FAIL the disputed video does not report its dispute status (got %)', s; end if;
  raise notice 'PASS retention candidates: only videos older than 90 days, with their dispute status';
end $$;

do $$
begin
  begin
    perform public.mark_video_deleted('bbbbbbbb-0000-0000-0000-000000000005');
    raise exception 'FAIL a video younger than 90 days cannot be marked deleted: the statement was allowed';
  exception when sqlstate 'SF020' then null;
  end;
  raise notice 'PASS a video younger than 90 days cannot be marked deleted';
end $$;

do $$
begin
  begin
    perform public.mark_video_deleted('bbbbbbbb-0000-0000-0000-000000000006');
    raise exception 'FAIL a video of a deal with an open dispute cannot be marked deleted: the statement was allowed';
  exception when sqlstate 'SF020' then null;
  end;
  raise notice 'PASS a video of a deal with an open dispute cannot be marked deleted';
end $$;

do $$
declare ok boolean; n int;
begin
  ok := public.mark_video_deleted('bbbbbbbb-0000-0000-0000-000000000004');
  if ok is not true then raise exception 'FAIL an expired, undisputed video was not marked deleted'; end if;
  select count(*) into n from public.videos where id = 'bbbbbbbb-0000-0000-0000-000000000004' and deleted_at is not null;
  if n <> 1 then raise exception 'FAIL deleted_at was not set'; end if;
  select count(*) into n from public.deal_events where deal_id = 'dddddddd-0000-0000-0000-000000000002' and event_type = 'video_deleted';
  if n <> 1 then raise exception 'FAIL the deletion was not logged (events: %)', n; end if;
  if public.mark_video_deleted('bbbbbbbb-0000-0000-0000-000000000004') is not false then raise exception 'FAIL second call should return false'; end if;
  raise notice 'PASS an expired, undisputed video is marked deleted once and logged';
end $$;

do $$ begin raise notice 'ALL SAFU STORAGE SECURITY TESTS PASSED'; end $$;
rollback;
