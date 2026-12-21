/**
 * SAFU Video Evidence Helpers
 * - Unified private bucket: `proof-videos`
 * - 4-character challenge code with 15-minute expiry window
 * - SHA-256 fingerprint for replay protection
 * - Max 50 MB, MP4 / WebM
 * - Persisted via unified `safu-store` with best-effort Supabase Storage upload
 */

import { isDemoMode, supabase } from '@/lib/supabase';
import {
  hasActiveSupabaseSession,
  isDemoUserId,
  listVideosForDeal,
  saveVideoEvidenceInStore,
  type StoredVideoEvidence,
} from '@/lib/safu-store';

export const EVIDENCE_BUCKET = 'proof-videos';
export const MAX_RECORDING_SECONDS = 45;
export const RECORDER_VIDEO_BITS_PER_SECOND = 1_000_000;
export const MAX_VIDEO_BYTES = 50 * 1024 * 1024; // 50 MB
export const CHALLENGE_TTL_MS = 15 * 60 * 1000; // 15 minutes
export const ALLOWED_VIDEO_MIME_TYPES = ['video/mp4', 'video/webm'] as const;

export type EvidenceKind =
  | 'seller-video'
  | 'buyer-inspection'
  | 'seller_proof'
  | 'packing'
  | 'unboxing'
  | 'return';

export interface UploadResult {
  status: 'uploaded' | 'saved_locally';
  path: string;
  bucket: typeof EVIDENCE_BUCKET;
  fingerprintSha256: string;
  reason?: string;
}

const CHALLENGE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Generates a 4-character alphanumeric challenge code (no ambiguous O/0/I/1). */
export function makeVerificationCode(): string {
  const bytes = new Uint8Array(4);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 4; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes)
    .map((b) => CHALLENGE_ALPHABET[b % CHALLENGE_ALPHABET.length])
    .join('');
}

export function isChallengeExpired(issuedAtIso: string, now: Date = new Date()): boolean {
  return now.getTime() - Date.parse(issuedAtIso) > CHALLENGE_TTL_MS;
}

export function pickRecorderMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const options = ['video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
  return options.find((m) => MediaRecorder.isTypeSupported(m)) ?? '';
}

export function baseMimeType(mime: string): string {
  return mime.split(';')[0].trim().toLowerCase();
}

export function extensionForMime(mime: string): string {
  switch (baseMimeType(mime)) {
    case 'video/mp4':
      return 'mp4';
    default:
      return 'webm';
  }
}

export function buildEvidencePath(opts: {
  dealId: string;
  kind: EvidenceKind;
  mimeType: string;
  code?: string;
  now?: Date;
}): string {
  const stamp = (opts.now ?? new Date()).toISOString().replace(/[-:.]/g, '');
  const codePart = opts.code ? `-code${opts.code.toUpperCase()}` : '';
  return `${opts.dealId}/${opts.kind}/${stamp}${codePart}.${extensionForMime(opts.mimeType)}`;
}

export function validateVideoFile(file: { type: string; size: number }): string | null {
  const base = baseMimeType(file.type);
  if (!ALLOWED_VIDEO_MIME_TYPES.includes(base as (typeof ALLOWED_VIDEO_MIME_TYPES)[number])) {
    return 'Please choose an MP4 or WebM video file.';
  }
  if (file.size === 0) return 'That video file is empty.';
  if (file.size > MAX_VIDEO_BYTES) {
    return `Video exceeds the ${Math.round(MAX_VIDEO_BYTES / 1024 / 1024)} MB limit.`;
  }
  return null;
}

/** Computes lowercase hex SHA-256 fingerprint for replay protection. */
export async function computeSha256Hex(blob: Blob): Promise<string> {
  const buffer = await blob.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function describeCameraError(err: unknown): string {
  const name = err instanceof DOMException || err instanceof Error ? err.name : '';
  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'Camera access was blocked. Allow camera and microphone access in your browser, then try again.';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'No camera was found on this device.';
    case 'NotReadableError':
    case 'AbortError':
      return 'The camera is being used by another app. Close it and try again.';
    default:
      return 'Could not start the camera. Please try again.';
  }
}

export async function uploadEvidenceVideo(opts: {
  dealId: string;
  userId?: string;
  kind: EvidenceKind;
  blob: Blob;
  mimeType: string;
  code?: string;
  codeIssuedAt?: string;
}): Promise<UploadResult> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('You are offline. Connect to the internet and try again.');
  }

  const validationError = validateVideoFile({
    type: opts.mimeType,
    size: opts.blob.size,
  });
  if (validationError) throw new Error(validationError);

  if (opts.codeIssuedAt && isChallengeExpired(opts.codeIssuedAt)) {
    throw new Error('The 15-minute challenge code window has expired. Request a new code.');
  }

  const fingerprintSha256 = await computeSha256Hex(opts.blob);
  const path = buildEvidencePath({
    dealId: opts.dealId,
    kind: opts.kind,
    mimeType: opts.mimeType,
    code: opts.code,
  });

  let status: 'uploaded' | 'saved_locally' = 'saved_locally';
  let reason: string | undefined;

  if (!isDemoMode && !isDemoUserId(opts.userId) && (await hasActiveSupabaseSession())) {
    try {
      const { error } = await supabase.storage
        .from(EVIDENCE_BUCKET)
        .upload(path, opts.blob, {
          contentType: baseMimeType(opts.mimeType),
          upsert: false,
        });
      if (!error) {
        status = 'uploaded';
      } else {
        reason = error.message;
      }
    } catch (err: any) {
      reason = err?.message || 'Storage upload unavailable; saved locally.';
    }
  } else {
    reason = 'Demo mode: stored in local persistent SAFU evidence vault.';
  }

  const record: StoredVideoEvidence = {
    id:
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `vid-${Date.now()}`,
    dealId: opts.dealId,
    kind: opts.kind,
    path,
    bucket: EVIDENCE_BUCKET,
    mimeType: baseMimeType(opts.mimeType),
    sizeBytes: opts.blob.size,
    fingerprintSha256,
    code: opts.code ?? null,
    codeIssuedAt: opts.codeIssuedAt ?? null,
    uploadedBy: opts.userId ?? 'unknown',
    createdAt: new Date().toISOString(),
    status,
    localUrl: typeof URL !== 'undefined' && URL.createObjectURL ? URL.createObjectURL(opts.blob) : undefined,
  };

  saveVideoEvidenceInStore(record);

  return {
    status,
    path,
    bucket: EVIDENCE_BUCKET,
    fingerprintSha256,
    reason,
  };
}

export { listVideosForDeal };
