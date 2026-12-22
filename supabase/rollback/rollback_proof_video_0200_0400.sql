-- ROLLBACK for migrations 0200, 0300, 0400 (proof-video storage). Run ONLY on a test project.
-- Run in the SQL Editor as postgres. Deleting the bucket requires its files to be removed first
-- (Dashboard > Storage > proof-videos > select all > Delete), because Supabase blocks SQL deletes on storage.objects.

-- 0300
drop function if exists public.mark_video_deleted(uuid, timestamptz);
drop function if exists public.videos_retention_candidates(timestamptz);

-- 0200
drop policy if exists video_challenges_select on public.video_challenges;
drop table  if exists public.video_challenges;
drop policy if exists proof_videos_select on storage.objects;
drop function if exists public.can_read_proof_object(text);
-- Empty the bucket in the Dashboard first, then:
delete from storage.buckets where id = 'proof-videos';

-- 0400: revokes the blanket service_role grants. NOTE: this also removes access that other
-- functions (payments) may rely on. Do NOT run this part unless you know nothing else needs it.
-- revoke execute on all functions in schema public from service_role;
-- revoke select, insert, update, delete on all tables in schema public from service_role;
