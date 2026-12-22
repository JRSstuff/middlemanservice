import type { UploadContext, UploadRequest } from '../../supabase/functions/_shared/uploadValidation.ts';

export const SELLER = 'seller-1';
export const BUYER = 'buyer-1';
export const STAFF = 'staff-1';
export const T0 = new Date('2026-11-20T10:00:00.000Z');
export const min = (n: number) => n * 60 * 1000;

/** Smallest byte strings that look like an MP4 or a WebM file. `salt` makes each file unique. */
export function mp4(salt = 0, extra = 0): Uint8Array {
  const b = new Uint8Array(32 + extra);
  b.set([0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]);
  b[20] = salt & 255; b[21] = (salt >> 8) & 255;
  return b;
}
export function webm(salt = 0): Uint8Array {
  const b = new Uint8Array(32);
  b.set([0x1a, 0x45, 0xdf, 0xa3]);
  b[10] = salt & 255;
  return b;
}

export function proofRequest(over: Partial<UploadRequest> = {}): UploadRequest {
  return {
    kind: 'seller_proof', source: 'in_app_camera', declaredMimeType: 'video/mp4', bytes: mp4(1),
    challengeCode: 'AB12', recordingStartedAt: new Date(T0.getTime() + min(1)).toISOString(), ...over,
  };
}

export function proofContext(over: Partial<UploadContext> = {}): UploadContext {
  return {
    uploaderId: SELLER,
    now: new Date(T0.getTime() + min(10)),
    deal: { id: 'deal-1', buyerId: BUYER, sellerId: SELLER, status: 'ESCROW_HELD',
            shipByAt: new Date(T0.getTime() + 48 * 60 * min(1)), unboxByAt: null },
    challenge: { code: 'AB12', issuedAt: T0, consumedAt: null },
    fingerprintExists: async () => false,
    ...over,
  };
}
