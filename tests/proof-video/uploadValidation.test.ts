import { test } from 'vitest';
import assert from 'node:assert/strict';
import { validateUpload, sha256Hex, detectContainer, LIMITS } from '../../supabase/functions/_shared/uploadValidation.ts';
import { BUYER, SELLER, STAFF, T0, min, mp4, webm, proofContext, proofRequest } from './helpers.ts';

const rejects = async (req: ReturnType<typeof proofRequest>, ctx: ReturnType<typeof proofContext>, code: string) => {
  const r = await validateUpload(req, ctx);
  assert.equal(r.ok, false, `expected ${code} but the upload was accepted`);
  if (!r.ok) assert.equal(r.code, code, r.message);
};

test('accepts a good live proof video and returns its SHA-256 fingerprint', async () => {
  const req = proofRequest();
  const r = await validateUpload(req, proofContext());
  assert.equal(r.ok, true);
  if (r.ok) {
    assert.equal(r.video.fingerprint, await sha256Hex(req.bytes));
    assert.match(r.video.fingerprint, /^[0-9a-f]{64}$/);
    assert.equal(r.video.challengeCode, 'AB12');
    assert.equal(r.video.extension, 'mp4');
  }
});

test('sha256Hex matches the known value for "abc"', async () => {
  assert.equal(await sha256Hex(new TextEncoder().encode('abc')),
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});

test('the 15-minute code window: 15:00 is accepted, 15:00.001 is rejected', async () => {
  const ok = await validateUpload(proofRequest(), proofContext({ now: new Date(T0.getTime() + min(15)) }));
  assert.equal(ok.ok, true);
  await rejects(proofRequest(), proofContext({ now: new Date(T0.getTime() + min(15) + 1) }), 'CODE_EXPIRED');
});

test('code rules: missing, wrong, already used, none issued, lower-case is accepted', async () => {
  await rejects(proofRequest({ challengeCode: undefined }), proofContext(), 'CODE_MISSING');
  await rejects(proofRequest({ challengeCode: '   ' }), proofContext(), 'CODE_MISSING');
  await rejects(proofRequest({ challengeCode: 'ZZ99' }), proofContext(), 'CODE_MISMATCH');
  await rejects(proofRequest(), proofContext({ challenge: { code: 'AB12', issuedAt: T0, consumedAt: T0 } }), 'CODE_ALREADY_USED');
  await rejects(proofRequest(), proofContext({ challenge: null }), 'NO_ACTIVE_CODE');
  const lower = await validateUpload(proofRequest({ challengeCode: 'ab12' }), proofContext());
  assert.equal(lower.ok, true);
});

test('a recording that started before the code was issued is rejected (pre-recorded video)', async () => {
  await rejects(proofRequest({ recordingStartedAt: new Date(T0.getTime() - min(5)).toISOString() }), proofContext(), 'RECORDING_BEFORE_CODE');
  await rejects(proofRequest({ recordingStartedAt: undefined }), proofContext(), 'RECORDING_BEFORE_CODE');
  await rejects(proofRequest({ recordingStartedAt: 'not a date' }), proofContext(), 'RECORDING_BEFORE_CODE');
});

test('gallery uploads are blocked', async () => {
  await rejects(proofRequest({ source: 'gallery' }), proofContext(), 'GALLERY_UPLOAD_BLOCKED');
  await rejects(proofRequest({ source: '' }), proofContext(), 'GALLERY_UPLOAD_BLOCKED');
});

test('file rules: empty, too large, wrong type, type spoofing', async () => {
  await rejects(proofRequest({ bytes: new Uint8Array(0) }), proofContext(), 'EMPTY_FILE');
  await rejects(proofRequest({ bytes: mp4(2, LIMITS.MAX_BYTES) }), proofContext(), 'FILE_TOO_LARGE');
  const exact = await validateUpload(proofRequest({ bytes: mp4(3, LIMITS.MAX_BYTES - 32) }), proofContext());
  assert.equal(exact.ok, true, 'a file of exactly the limit is accepted');
  await rejects(proofRequest({ declaredMimeType: 'video/quicktime' }), proofContext(), 'BAD_FILE_TYPE');
  await rejects(proofRequest({ declaredMimeType: 'image/png' }), proofContext(), 'BAD_FILE_TYPE');
  await rejects(proofRequest({ declaredMimeType: 'video/webm', bytes: mp4(4) }), proofContext(), 'FILE_TYPE_MISMATCH');
  await rejects(proofRequest({ bytes: new Uint8Array(64).fill(7) }), proofContext(), 'FILE_TYPE_MISMATCH');
  const web = await validateUpload(proofRequest({ declaredMimeType: 'video/webm', bytes: webm(5) }), proofContext());
  assert.equal(web.ok, true);
  assert.equal(detectContainer(new Uint8Array([1, 2, 3])), null);
});

test('wrong role: a buyer cannot upload seller proof, a seller cannot upload unboxing, staff cannot upload', async () => {
  await rejects(proofRequest(), proofContext({ uploaderId: BUYER }), 'WRONG_ROLE');
  await rejects(proofRequest({ kind: 'unboxing' }), proofContext(), 'WRONG_ROLE');
  await rejects(proofRequest({ kind: 'return' }), proofContext(), 'WRONG_ROLE');
  await rejects(proofRequest(), proofContext({ uploaderId: STAFF }), 'NOT_A_PARTY');
  await rejects(proofRequest(), proofContext({ uploaderId: 'someone-else' }), 'NOT_A_PARTY');
});

test('wrong stage: proof only while ESCROW_HELD, packing only while PROOF_VERIFIED', async () => {
  const ctx = (status: any) => proofContext({ deal: { ...proofContext().deal, status } });
  await rejects(proofRequest(), ctx('AWAITING_FUNDING'), 'WRONG_STAGE');
  await rejects(proofRequest(), ctx('PROOF_VERIFIED'), 'WRONG_STAGE');
  await rejects(proofRequest(), ctx('SHIPPED'), 'WRONG_STAGE');
  const packing = await validateUpload(proofRequest({ kind: 'packing', challengeCode: undefined, recordingStartedAt: undefined }), ctx('PROOF_VERIFIED'));
  assert.equal(packing.ok, true, 'packing video needs no code');
  await rejects(proofRequest({ kind: 'packing' }), ctx('ESCROW_HELD'), 'WRONG_STAGE');
});

test('48-hour shipping window ends the proof and packing uploads', async () => {
  const deal = proofContext().deal;
  const late = new Date(deal.shipByAt!.getTime() + 1);
  await rejects(proofRequest(), proofContext({ now: late, challenge: { code: 'AB12', issuedAt: new Date(late.getTime() - min(1)), consumedAt: null } }), 'SHIPPING_WINDOW_EXPIRED');
});

test('buyer unboxing: only while DELIVERED and inside the 24-hour window', async () => {
  const delivered = new Date('2026-11-25T08:00:00Z');
  const deal = { id: 'deal-1', buyerId: BUYER, sellerId: SELLER, status: 'DELIVERED' as const, shipByAt: null, unboxByAt: new Date(delivered.getTime() + 24 * 60 * min(1)) };
  const req = proofRequest({ kind: 'unboxing', challengeCode: undefined, recordingStartedAt: undefined });
  const base = { uploaderId: BUYER, challenge: null, fingerprintExists: async () => false };
  const ok = await validateUpload(req, { ...base, now: deal.unboxByAt, deal });
  assert.equal(ok.ok, true, 'exactly at 24 hours is accepted');
  await rejects(req, { ...base, now: new Date(deal.unboxByAt.getTime() + 1), deal }, 'UNBOXING_WINDOW_EXPIRED');
  await rejects(req, { ...base, now: delivered, deal: { ...deal, status: 'WARRANTY' } }, 'WRONG_STAGE');
});

test('the same file fingerprint is rejected a second time', async () => {
  const seen = new Set<string>();
  const ctx = proofContext({ fingerprintExists: async (fp) => seen.has(fp) });
  const first = await validateUpload(proofRequest(), ctx);
  assert.equal(first.ok, true);
  if (first.ok) seen.add(first.video.fingerprint);
  await rejects(proofRequest(), ctx, 'DUPLICATE_VIDEO');
  const other = await validateUpload(proofRequest({ bytes: mp4(99) }), ctx);
  assert.equal(other.ok, true, 'a different file is fine');
});
