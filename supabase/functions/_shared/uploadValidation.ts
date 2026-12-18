// SAFU upload validation (Makkin, tracker task #18).
// Pure rules for a proof-video upload: who, which stage, file type, size, the 15-minute code
// window and the video fingerprint. No network, no database: everything comes in through `ctx`.
import { DealStatus, SAFU, VideoKind } from './types.ts';

export const LIMITS = {
  MAX_BYTES: 52_428_800,                         // 50 MB. TEAM ASSUMPTION (matches the bucket limit)
  ALLOWED_MIME: ['video/mp4', 'video/webm'] as const,
} as const;

/** Which role may upload which kind of video. Wrong-role uploads are rejected. */
export const KINDS_BY_ROLE: Record<'buyer' | 'seller', VideoKind[]> = {
  seller: ['seller_proof', 'packing'],
  buyer: ['unboxing', 'return'],
};

/** The deal stage each kind of video belongs to (see docs/ARCHITECTURE.md). */
export const STATUS_FOR_KIND: Record<VideoKind, DealStatus> = {
  seller_proof: 'ESCROW_HELD',      // Stage 2
  packing: 'PROOF_VERIFIED',        // Stage 3, filmed before the waybill upload
  unboxing: 'DELIVERED',            // Stage 4, within 24 hours of delivery
  return: 'RETURN_IN_TRANSIT',      // Stage 7
};

export type RejectCode =
  | 'NOT_A_PARTY' | 'WRONG_ROLE' | 'WRONG_STAGE'
  | 'SHIPPING_WINDOW_EXPIRED' | 'UNBOXING_WINDOW_EXPIRED'
  | 'GALLERY_UPLOAD_BLOCKED'
  | 'EMPTY_FILE' | 'FILE_TOO_LARGE' | 'BAD_FILE_TYPE' | 'FILE_TYPE_MISMATCH'
  | 'NO_ACTIVE_CODE' | 'CODE_MISSING' | 'CODE_MISMATCH' | 'CODE_ALREADY_USED' | 'CODE_EXPIRED'
  | 'RECORDING_BEFORE_CODE'
  | 'DUPLICATE_VIDEO';

export interface UploadRequest {
  kind: VideoKind;
  /** The app sets this to 'in_app_camera'. Anything else is treated as a gallery upload. */
  source: string;
  declaredMimeType: string;
  bytes: Uint8Array;
  /** Seller proof only: the 4-character code shown on the video. */
  challengeCode?: string;
  /** Seller proof only: when the recording started (ISO 8601). Reported by the app, so a weak signal. */
  recordingStartedAt?: string;
}

export interface UploadContext {
  uploaderId: string;
  now: Date;
  deal: {
    id: string; buyerId: string; sellerId: string; status: DealStatus;
    shipByAt: Date | null; unboxByAt: Date | null;
  };
  /** The latest challenge row issued for this deal, or null if none. */
  challenge: { code: string; issuedAt: Date; consumedAt: Date | null } | null;
  fingerprintExists(fingerprint: string): Promise<boolean>;
}

export interface ValidatedVideo {
  kind: VideoKind;
  mimeType: 'video/mp4' | 'video/webm';
  extension: 'mp4' | 'webm';
  sizeBytes: number;
  fingerprint: string;                // SHA-256, lowercase hex, computed on the server
  challengeCode: string | null;
  codeIssuedAt: Date | null;
}

export type ValidationResult =
  | { ok: true; video: ValidatedVideo }
  | { ok: false; code: RejectCode; message: string };

const reject = (code: RejectCode, message: string): ValidationResult => ({ ok: false, code, message });

/** SHA-256 of the file bytes as lowercase hex. The server computes it; the client value is never trusted. */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes);   // plain ArrayBuffer-backed copy
  const digest = await crypto.subtle.digest('SHA-256', copy);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Looks at the first bytes of the file. MP4 has "ftyp" at byte 4. WebM starts with 1A 45 DF A3. */
export function detectContainer(bytes: Uint8Array): 'video/mp4' | 'video/webm' | null {
  if (bytes.length >= 12 && bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) return 'video/mp4';
  if (bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return 'video/webm';
  return null;
}

export async function validateUpload(req: UploadRequest, ctx: UploadContext): Promise<ValidationResult> {
  const { deal } = ctx;

  // 1. Who is uploading, and is that role allowed to upload this kind of video?
  const role: 'buyer' | 'seller' | null = ctx.uploaderId === deal.sellerId ? 'seller' : ctx.uploaderId === deal.buyerId ? 'buyer' : null;
  if (role === null) return reject('NOT_A_PARTY', 'Only the buyer or the seller of this deal can upload videos.');
  if (!KINDS_BY_ROLE[role].includes(req.kind)) {
    return reject('WRONG_ROLE', `A ${role} cannot upload a ${req.kind.replace('_', ' ')} video.`);
  }

  // 2. Right stage of the deal, and still inside the time window.
  if (deal.status !== STATUS_FOR_KIND[req.kind]) {
    return reject('WRONG_STAGE', `A ${req.kind.replace('_', ' ')} video is only accepted while the deal is ${STATUS_FOR_KIND[req.kind]}.`);
  }
  if ((req.kind === 'seller_proof' || req.kind === 'packing') && deal.shipByAt && ctx.now.getTime() > deal.shipByAt.getTime()) {
    return reject('SHIPPING_WINDOW_EXPIRED', 'The 48-hour shipping window has ended.');
  }
  if (req.kind === 'unboxing' && deal.unboxByAt && ctx.now.getTime() > deal.unboxByAt.getTime()) {
    return reject('UNBOXING_WINDOW_EXPIRED', 'The 24-hour unboxing window has ended.');
  }

  // 3. In-app camera only. Gallery uploads are blocked.
  if (req.source !== 'in_app_camera') {
    return reject('GALLERY_UPLOAD_BLOCKED', 'Videos must be recorded live in the SAFU app. Gallery uploads are not accepted.');
  }

  // 4. File: not empty, not too large, an allowed type, and the bytes match the declared type.
  const size = req.bytes.byteLength;
  if (size === 0) return reject('EMPTY_FILE', 'The file is empty.');
  if (size > LIMITS.MAX_BYTES) return reject('FILE_TOO_LARGE', `The file is larger than ${LIMITS.MAX_BYTES / 1_048_576} MB.`);
  if (!(LIMITS.ALLOWED_MIME as readonly string[]).includes(req.declaredMimeType)) {
    return reject('BAD_FILE_TYPE', 'Only MP4 and WebM videos are accepted.');
  }
  const detected = detectContainer(req.bytes);
  if (detected !== req.declaredMimeType) {
    return reject('FILE_TYPE_MISMATCH', 'The file contents do not match its declared video type.');
  }

  // 5. Seller proof: the 4-character code, valid for 15 minutes.
  let challengeCode: string | null = null;
  let codeIssuedAt: Date | null = null;
  if (req.kind === 'seller_proof') {
    const submitted = (req.challengeCode ?? '').trim().toUpperCase();
    if (submitted.length === 0) return reject('CODE_MISSING', 'The 4-character code is required for the live proof video.');
    const ch = ctx.challenge;
    if (!ch) return reject('NO_ACTIVE_CODE', 'No code has been issued for this deal. Request a new code first.');
    if (ch.consumedAt) return reject('CODE_ALREADY_USED', 'This code was already used. Request a new code.');
    if (submitted !== ch.code) return reject('CODE_MISMATCH', 'The code does not match the one issued for this deal.');
    if (ctx.now.getTime() > ch.issuedAt.getTime() + SAFU.PROOF_CODE_WINDOW_MS) {
      return reject('CODE_EXPIRED', 'The code expired after 15 minutes. Request a new code.');
    }
    const started = req.recordingStartedAt ? Date.parse(req.recordingStartedAt) : NaN;
    if (Number.isNaN(started) || started < ch.issuedAt.getTime()) {
      return reject('RECORDING_BEFORE_CODE', 'The recording must start after the code was issued.');
    }
    challengeCode = ch.code;
    codeIssuedAt = ch.issuedAt;
  }

  // 6. Fingerprint: the same file can never be used twice.
  const fingerprint = await sha256Hex(req.bytes);
  if (await ctx.fingerprintExists(fingerprint)) {
    return reject('DUPLICATE_VIDEO', 'This exact video file was already uploaded.');
  }

  return {
    ok: true,
    video: {
      kind: req.kind,
      mimeType: detected,
      extension: detected === 'video/mp4' ? 'mp4' : 'webm',
      sizeBytes: size,
      fingerprint,
      challengeCode,
      codeIssuedAt,
    },
  };
}
