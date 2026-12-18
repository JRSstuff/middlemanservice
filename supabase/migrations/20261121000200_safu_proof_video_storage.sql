-- =====================================================================
-- SAFU proof-video storage: private bucket, signed-URL access, challenge codes
-- Owner: Makkin (Algorithms and Data) | Tracker task #17
-- Run AFTER Lanz's 20261121000100_safu_core_schema.sql (uses videos, deals, disputes, helper functions).
--
-- Design (see docs/STORAGE_DESIGN.md):
--   * Bucket "proof-videos" is PRIVATE. Files are reachable only through short-lived signed URLs.
--   * Browsers NEVER upload directly. The validate-upload Edge Function (service role) checks the
--     file, stores it, and writes the videos row. So there is no INSERT, UPDATE or DELETE policy
--     for clients on this bucket: default deny.
--   * A signed URL can only be created by a deal party, or by staff when a dispute exists
--     (same rule as the videos table).
--   * Limits: 50 MB per file; video/mp4 and video/webm only (TEAM ASSUMPTIONS, not in the Concept Paper).
-- =====================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('proof-videos', 'proof-videos', false, 52428800, array['video/mp4', 'video/webm'])
on conflict (id) do update
  set public             = false,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- True when the signed-in user may read the stored file at this path.
create or replace function public.can_read_proof_object(p_path text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
      from public.videos v
     where v.storage_path = p_path
       and v.deleted_at is null
       and (public.is_deal_party(v.deal_id) or public.staff_can_access_deal(v.deal_id))
  );
$$;

revoke execute on function public.can_read_proof_object(text) from public, anon;
grant  execute on function public.can_read_proof_object(text) to authenticated;

drop policy if exists proof_videos_select on storage.objects;
create policy proof_videos_select on storage.objects for select to authenticated
  using (bucket_id = 'proof-videos' and public.can_read_proof_object(name));
-- No insert, update or delete policy on purpose.

-- ---------- Challenge codes (Stage 2: 4-character code, valid 15 minutes) ----------
-- Written only by the issue-challenge Edge Function (service role).
create table public.video_challenges (
  id            uuid primary key default gen_random_uuid(),
  deal_id       uuid not null references public.deals (id),
  seller_id     uuid not null references public.profiles (id),
  code          text not null check (code ~ '^[A-Z0-9]{4}$'),
  issued_at     timestamptz not null default now(),
  consumed_at   timestamptz,   -- set when a proof video is accepted with this code
  superseded_at timestamptz,   -- set when a newer code replaces this one
  constraint video_challenges_not_both check (consumed_at is null or superseded_at is null)
);
-- At most one live code per deal.
create unique index video_challenges_one_live_per_deal
  on public.video_challenges (deal_id) where consumed_at is null and superseded_at is null;

alter table public.video_challenges enable row level security;

create policy video_challenges_select on public.video_challenges for select to authenticated
  using (seller_id = (select auth.uid()) or public.staff_can_access_deal(deal_id));

revoke all on public.video_challenges from anon, authenticated;
grant select on public.video_challenges to authenticated;
