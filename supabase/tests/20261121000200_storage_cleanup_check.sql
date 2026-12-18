-- =====================================================================
-- SAFU storage cleanup check (read-only). Owner: Makkin | Tracker task #63
-- Run as postgres after the retention job has run (and after any big test). It changes nothing.
-- Every query should return ZERO rows on a healthy project.
-- =====================================================================

-- 1. Files in the bucket that have no video record, older than 1 hour (an upload that failed half way).
select o.name as orphan_file, o.created_at
  from storage.objects o
  left join public.videos v on v.storage_path = o.name
 where o.bucket_id = 'proof-videos'
   and v.id is null
   and o.created_at < now() - interval '1 hour';

-- 2. Video records marked live whose file is missing from storage.
select v.id as video_id, v.storage_path
  from public.videos v
  left join storage.objects o on o.bucket_id = 'proof-videos' and o.name = v.storage_path
 where v.deleted_at is null
   and o.id is null;

-- 3. Video records marked deleted whose file is still in storage (retention job stopped half way).
select v.id as video_id, v.storage_path, v.deleted_at
  from public.videos v
  join storage.objects o on o.bucket_id = 'proof-videos' and o.name = v.storage_path
 where v.deleted_at is not null;

-- 4. Videos past 90 days with no open dispute that are still stored (the job is overdue).
select c.video_id, c.deal_id, c.uploaded_at
  from public.videos_retention_candidates() c
 where c.dispute_status is distinct from 'negotiating'
   and c.dispute_status is distinct from 'awaiting_staff'
   and c.deal_status not in ('NEGOTIATION', 'STAFF_ARBITRATION', 'RETURN_IN_TRANSIT', 'RETURN_INSPECTION');
