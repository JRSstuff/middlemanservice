// Helpers for video evidence: the seller's live proof video and the buyer's
// inspection video. Kept separate from the React components so the plain
// functions can be unit tested.

import { supabase } from '@/lib/supabase';

export const EVIDENCE_BUCKET = 'safeswap-evidence';

// Recording is capped so the file stays small. At ~1 Mbps, 45 seconds is
// roughly 6 MB, which fits even the current 10 MB bucket limit.
export const MAX_RECORDING_SECONDS = 45;
export const RECORDER_VIDEO_BITS_PER_SECOND = 1_000_000;

// Matches the proposed migration (supabase/proposed-video-evidence.sql).
// The live bucket only allows 10 MB until the CTO applies it.
export const MAX_VIDEO_BYTES = 50 * 1024 * 1024;

export type EvidenceKind = 'seller-video' | 'buyer-inspection';

export interface UploadResult {
  /** 'uploaded' = in Supabase Storage. 'saved_locally' = only in this browser tab. */
  status: 'uploaded' | 'saved_locally';
  path: string;
  /** Why Supabase refused, when status is 'saved_locally'. */
  reason?: string;
}

export interface LocalEvidenceVideo {
  path: string;
  dealId: string;
  kind: EvidenceKind;
  code: string;
  uploadedBy: string;
  createdAt: string;
  url: string; // temporary object URL, lost on refresh
}

// Prototype fallback, same idea as FALLBACK_DEALS: lets the flow work before
// the storage bucket accepts video.
export const FALLBACK_VIDEOS: LocalEvidenceVideo[] = [];

/** A random 4-digit code like "0427", from the browser's secure random. */
export function makeVerificationCode(): string {
  const n = crypto.getRandomValues(new Uint32Array(1))[0] % 10000;
  return String(n).padStart(4, '0');
}

/** Picks a video format this browser can record. Chrome gives webm, Safari gives mp4. */
export function pickRecorderMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const options = [
    'video/webm;codecs=vp8,opus',
    'video/webm',
    'video/mp4',
  ];
  return options.find((m) => MediaRecorder.isTypeSupported(m)) ?? '';
}

/** "video/webm;codecs=vp8,opus" -> "video/webm" */
export function baseMimeType(mime: string): string {
  return mime.split(';')[0].trim().toLowerCase();
}

export function extensionForMime(mime: string): string {
  switch (baseMimeType(mime)) {
    case 'video/mp4':
      return 'mp4';
    case 'video/quicktime':
      return 'mov';
    default:
      return 'webm';
  }
}

/**
 * Storage path. The first folder MUST be the deal id, because the storage
 * policy checks it. The verification code goes in the file name, so it is kept
 * with the video even though delivery_proofs has no column for it yet.
 */
export function buildEvidencePath(opts: {
  dealId: string;
  kind: EvidenceKind;
  mimeType: string;
  code?: string;
  now?: Date;
}): string {
  const stamp = (opts.now ?? new Date()).toISOString().replace(/[-:.]/g, '');
  const codePart = opts.code ? `-code${opts.code}` : '';
  return `${opts.dealId}/${opts.kind}/${stamp}${codePart}.${extensionForMime(opts.mimeType)}`;
}

/** Returns an error message for a bad file, or null when the file is fine. */
export function validateVideoFile(file: { type: string; size: number }): string | null {
  if (!file.type.startsWith('video/')) return 'Please choose a video file.';
  if (file.size === 0) return 'That file is empty.';
  if (file.size > MAX_VIDEO_BYTES) {
    return `That video is too large. The limit is ${Math.round(MAX_VIDEO_BYTES / 1024 / 1024)} MB.`;
  }
  return null;
}

/** Turns a camera error from the browser into a message a user can act on. */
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

/**
 * Uploads a video to Supabase Storage.
 * - Throws when offline, so the user can retry.
 * - If Supabase refuses (bucket does not allow video yet, not signed in, ...),
 *   keeps the video in memory and reports 'saved_locally' with the reason.
 */
export async function uploadEvidenceVideo(opts: {
  dealId: string;
  userId?: string;
  kind: EvidenceKind;
  blob: Blob;
  mimeType: string;
  code?: string;
}): Promise<UploadResult> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('You are offline. Connect to the internet and try again.');
  }

  const path = buildEvidencePath({
    dealId: opts.dealId,
    kind: opts.kind,
    mimeType: opts.mimeType,
    code: opts.code,
  });

  const { error } = await supabase.storage
    .from(EVIDENCE_BUCKET)
    .upload(path, opts.blob, { contentType: baseMimeType(opts.mimeType), upsert: false });

  if (!error) return { status: 'uploaded', path };

  FALLBACK_VIDEOS.unshift({
    path,
    dealId: opts.dealId,
    kind: opts.kind,
    code: opts.code ?? '',
    uploadedBy: opts.userId ?? 'unknown',
    createdAt: new Date().toISOString(),
    url: URL.createObjectURL(opts.blob),
  });
  return { status: 'saved_locally', path, reason: error.message };
}
