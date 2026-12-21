// SAFU upload service (Makkin, tracker task #18): the order of steps around validateUpload.
// All outside work (database, storage) is injected, so the Edge Function stays thin and this
// logic is tested with in-memory fakes (tests/uploadService.test.ts).
import { validateUpload, RejectCode, UploadRequest } from './uploadValidation.ts';
import type { DealStatus, VideoKind } from './types.ts';

export interface DealRow {
  id: string; buyerId: string; sellerId: string; status: DealStatus;
  shipByAt: Date | null; unboxByAt: Date | null;
}
export interface ChallengeRow { id: string; code: string; issuedAt: Date; consumedAt: Date | null }

/** One row of public.videos. uploaded_at is set explicitly so it matches the validated time. */
export interface VideoInsert {
  id: string; dealId: string; uploaderId: string; kind: VideoKind; storagePath: string;
  mimeType: string; sizeBytes: number; fingerprintSha256: string;
  challengeCode: string | null; codeIssuedAt: Date | null; uploadedAt: Date;
}

export interface UploadDeps {
  loadDeal(dealId: string): Promise<DealRow | null>;
  loadLatestChallenge(dealId: string): Promise<ChallengeRow | null>;
  fingerprintExists(fingerprint: string): Promise<boolean>;
  /** Atomically marks the code used. Returns false if someone else already used it. */
  claimChallenge(challengeId: string, at: Date): Promise<boolean>;
  storeObject(path: string, bytes: Uint8Array, mimeType: string): Promise<void>;
  removeObject(path: string): Promise<void>;
  /** Throws an error with code '23505' on a unique violation (duplicate fingerprint or path). */
  insertVideoRow(row: VideoInsert): Promise<void>;
  newId(): string;
  now(): Date;
}

export type UploadOutcome =
  | { ok: true; videoId: string; storagePath: string; fingerprint: string }
  | { ok: false; code: RejectCode | 'DEAL_NOT_FOUND' | 'UPLOAD_FAILED'; message: string };

/** Storage path convention: <deal id>/<kind>/<video id>.<ext> */
export const storagePathFor = (dealId: string, kind: VideoKind, videoId: string, ext: string) => `${dealId}/${kind}/${videoId}.${ext}`;

export async function handleUpload(
  deps: UploadDeps,
  input: { uploaderId: string; dealId: string; request: UploadRequest },
): Promise<UploadOutcome> {
  const { uploaderId, dealId, request } = input;

  // A deal that does not exist and a deal you are not part of look the same to the caller.
  const deal = await deps.loadDeal(dealId);
  if (!deal || (uploaderId !== deal.buyerId && uploaderId !== deal.sellerId)) {
    return { ok: false, code: 'DEAL_NOT_FOUND', message: 'Deal not found.' };
  }

  const now = deps.now();
  const challenge = request.kind === 'seller_proof' ? await deps.loadLatestChallenge(dealId) : null;

  const verdict = await validateUpload(request, {
    uploaderId, now, deal,
    challenge: challenge ? { code: challenge.code, issuedAt: challenge.issuedAt, consumedAt: challenge.consumedAt } : null,
    fingerprintExists: (fp) => deps.fingerprintExists(fp),
  });
  if (!verdict.ok) return verdict;
  const v = verdict.video;

  // Use the code first. If anything fails later the code stays used and the seller asks for a new one (fail closed).
  if (v.kind === 'seller_proof' && challenge) {
    const claimed = await deps.claimChallenge(challenge.id, now);
    if (!claimed) return { ok: false, code: 'CODE_ALREADY_USED', message: 'This code was already used. Request a new code.' };
  }

  const videoId = deps.newId();
  const path = storagePathFor(dealId, v.kind, videoId, v.extension);
  try {
    await deps.storeObject(path, request.bytes, v.mimeType);
  } catch {
    return { ok: false, code: 'UPLOAD_FAILED', message: 'The file could not be stored. Please try again.' };
  }

  try {
    await deps.insertVideoRow({
      id: videoId, dealId, uploaderId, kind: v.kind, storagePath: path, mimeType: v.mimeType,
      sizeBytes: v.sizeBytes, fingerprintSha256: v.fingerprint,
      challengeCode: v.challengeCode, codeIssuedAt: v.codeIssuedAt, uploadedAt: now,
    });
  } catch (err) {
    await deps.removeObject(path).catch(() => undefined);   // never leave a file without a row
    if ((err as { code?: string }).code === '23505') {
      return { ok: false, code: 'DUPLICATE_VIDEO', message: 'This exact video file was already uploaded.' };
    }
    return { ok: false, code: 'UPLOAD_FAILED', message: 'The upload could not be recorded. Please try again.' };
  }

  return { ok: true, videoId, storagePath: path, fingerprint: v.fingerprint };
}
