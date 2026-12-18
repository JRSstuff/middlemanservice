import { test } from 'vitest';
import assert from 'node:assert/strict';
import { handleUpload, UploadDeps, VideoInsert, DealRow, ChallengeRow } from '../../supabase/functions/_shared/uploadService.ts';
import { sha256Hex } from '../../supabase/functions/_shared/uploadValidation.ts';
import { BUYER, SELLER, STAFF, T0, min, mp4, proofRequest } from './helpers.ts';

function world(over: { deal?: Partial<DealRow>; challenge?: ChallengeRow | null; now?: Date } = {}) {
  const state = {
    deal: { id: 'deal-1', buyerId: BUYER, sellerId: SELLER, status: 'ESCROW_HELD', shipByAt: new Date(T0.getTime() + 48 * 60 * min(1)), unboxByAt: null, ...over.deal } as DealRow,
    challenge: (over.challenge === undefined ? { id: 'chal-1', code: 'AB12', issuedAt: T0, consumedAt: null } : over.challenge) as ChallengeRow | null,
    rows: [] as VideoInsert[], objects: new Map<string, Uint8Array>(), claimed: [] as string[],
    failStore: false, failInsertWith: null as null | { code?: string }, claimResult: true, n: 0,
  };
  const deps: UploadDeps = {
    loadDeal: async (id) => (id === state.deal.id ? state.deal : null),
    loadLatestChallenge: async () => state.challenge,
    fingerprintExists: async (fp) => state.rows.some((r) => r.fingerprintSha256 === fp),
    claimChallenge: async (id) => { if (state.claimResult) state.claimed.push(id); return state.claimResult; },
    storeObject: async (path, bytes) => { if (state.failStore) throw new Error('storage down'); state.objects.set(path, bytes); },
    removeObject: async (path) => { state.objects.delete(path); },
    insertVideoRow: async (row) => {
      if (state.failInsertWith) throw Object.assign(new Error('db'), state.failInsertWith);
      state.rows.push(row);
    },
    newId: () => `vid-${++state.n}`,
    now: () => over.now ?? new Date(T0.getTime() + min(10)),
  };
  return { state, deps };
}
const run = (deps: UploadDeps, over: Parameters<typeof proofRequest>[0] = {}, uploaderId = SELLER) =>
  handleUpload(deps, { uploaderId, dealId: 'deal-1', request: proofRequest(over) });

test('good proof upload: file stored, fingerprint stored, code used, path follows the convention', async () => {
  const { state, deps } = world();
  const bytes = mp4(7);
  const r = await run(deps, { bytes });
  assert.equal(r.ok, true);
  assert.equal(state.rows.length, 1);
  const row = state.rows[0];
  assert.equal(row.fingerprintSha256, await sha256Hex(bytes));
  assert.match(row.fingerprintSha256, /^[0-9a-f]{64}$/);
  assert.equal(row.storagePath, 'deal-1/seller_proof/vid-1.mp4');
  assert.ok(state.objects.has(row.storagePath));
  assert.equal(row.challengeCode, 'AB12');
  assert.equal(row.uploadedAt.getTime(), T0.getTime() + min(10));
  assert.deepEqual(state.claimed, ['chal-1']);
  // the database rule: uploaded_at <= code_issued_at + 15 minutes
  assert.ok(row.uploadedAt.getTime() <= row.codeIssuedAt!.getTime() + min(15));
});

test('bad uploads are rejected and leave nothing behind', async () => {
  const cases: Array<[string, Parameters<typeof proofRequest>[0], string]> = [
    ['gallery upload', { source: 'gallery' }, 'GALLERY_UPLOAD_BLOCKED'],
    ['wrong code', { challengeCode: 'ZZ99' }, 'CODE_MISMATCH'],
    ['empty file', { bytes: new Uint8Array(0) }, 'EMPTY_FILE'],
    ['not a video', { bytes: new Uint8Array(40).fill(9) }, 'FILE_TYPE_MISMATCH'],
    ['unsupported type', { declaredMimeType: 'video/quicktime' }, 'BAD_FILE_TYPE'],
    ['pre-recorded', { recordingStartedAt: new Date(T0.getTime() - min(30)).toISOString() }, 'RECORDING_BEFORE_CODE'],
  ];
  for (const [name, over, code] of cases) {
    const { state, deps } = world();
    const r = await run(deps, over);
    assert.equal(r.ok, false, name);
    assert.equal(!r.ok && r.code, code, name);
    assert.equal(state.rows.length, 0, `${name}: no row`);
    assert.equal(state.objects.size, 0, `${name}: no file`);
    assert.equal(state.claimed.length, 0, `${name}: code not used`);
  }
});

test('an expired code (16 minutes) is rejected', async () => {
  const { state, deps } = world({ now: new Date(T0.getTime() + min(16)) });
  const r = await run(deps);
  assert.equal(!r.ok && r.code, 'CODE_EXPIRED');
  assert.equal(state.rows.length, 0);
});

test('wrong role and wrong people', async () => {
  const w1 = world();
  const buyerProof = await run(w1.deps, {}, BUYER);
  assert.equal(!buyerProof.ok && buyerProof.code, 'WRONG_ROLE');
  const w2 = world();
  const staff = await run(w2.deps, {}, STAFF);
  assert.equal(!staff.ok && staff.code, 'DEAL_NOT_FOUND');
  const unknown = await handleUpload(w2.deps, { uploaderId: SELLER, dealId: 'no-such-deal', request: proofRequest() });
  assert.equal(!unknown.ok && unknown.code, 'DEAL_NOT_FOUND');
  assert.equal(w1.state.rows.length + w2.state.rows.length, 0);
});

test('the same file twice is rejected (packing video, no code needed)', async () => {
  const { state, deps } = world({ deal: { status: 'PROOF_VERIFIED' }, challenge: null });
  const same = mp4(42);
  const first = await run(deps, { kind: 'packing', bytes: same, challengeCode: undefined, recordingStartedAt: undefined });
  assert.equal(first.ok, true);
  const second = await run(deps, { kind: 'packing', bytes: same, challengeCode: undefined, recordingStartedAt: undefined });
  assert.equal(!second.ok && second.code, 'DUPLICATE_VIDEO');
  assert.equal(state.rows.length, 1);
  assert.equal(state.objects.size, 1);
});

test('a race on the fingerprint: the database says duplicate, so the stored file is removed', async () => {
  const { state, deps } = world();
  state.failInsertWith = { code: '23505' };
  const r = await run(deps);
  assert.equal(!r.ok && r.code, 'DUPLICATE_VIDEO');
  assert.equal(state.objects.size, 0);
  assert.equal(state.rows.length, 0);
});

test('storage or database failure: clear error, no orphan file, no row', async () => {
  const a = world(); a.state.failStore = true;
  const ra = await run(a.deps);
  assert.equal(!ra.ok && ra.code, 'UPLOAD_FAILED');
  assert.equal(a.state.rows.length, 0);
  const b = world(); b.state.failInsertWith = { code: '08006' };
  const rb = await run(b.deps);
  assert.equal(!rb.ok && rb.code, 'UPLOAD_FAILED');
  assert.equal(b.state.objects.size, 0);
});

test('two uploads racing for the same code: the second loses', async () => {
  const { state, deps } = world();
  state.claimResult = false;
  const r = await run(deps);
  assert.equal(!r.ok && r.code, 'CODE_ALREADY_USED');
  assert.equal(state.objects.size, 0);
  assert.equal(state.rows.length, 0);
});

test('every stored video has a 64-character fingerprint', async () => {
  const { state, deps } = world({ deal: { status: 'PROOF_VERIFIED' }, challenge: null });
  for (let i = 0; i < 5; i++) {
    const r = await run(deps, { kind: 'packing', bytes: mp4(100 + i), challengeCode: undefined, recordingStartedAt: undefined });
    assert.equal(r.ok, true);
  }
  assert.equal(state.rows.length, 5);
  assert.equal(new Set(state.rows.map((r) => r.fingerprintSha256)).size, 5);
  for (const r of state.rows) assert.match(r.fingerprintSha256, /^[0-9a-f]{64}$/);
});
