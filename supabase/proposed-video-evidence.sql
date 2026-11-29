-- PROPOSED for the CTO to review. Not a numbered migration yet.
-- Lets the 'safeswap-evidence' bucket accept recorded videos, and gives
-- delivery_proofs a place for the on-screen verification code.

UPDATE storage.buckets
SET
  file_size_limit = 52428800, -- 50 MB
  allowed_mime_types = ARRAY[
    'image/jpeg', 'image/png', 'image/webp', 'application/pdf',
    'video/webm', 'video/mp4', 'video/quicktime'
  ]
WHERE id = 'safeswap-evidence';

ALTER TABLE public.delivery_proofs
  ADD COLUMN IF NOT EXISTS verification_code TEXT;
