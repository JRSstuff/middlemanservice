import { test } from 'vitest';
import assert from 'node:assert/strict';
import { Candidate, RetentionDeps, hasOpenDispute, isExpired, retentionDecision, runRetention } from '../../supabase/functions/_shared/retention.ts';

const NOW = new Date('2026-12-31T00:00:00.000Z');
const day = 24 * 60 * 60 * 1000;
const ago = (days: number, extraMs = 0) => new Date(NOW.getTime() - days * day - extraMs);

const cand = (id: string, over: Partial<Candidate> = {}): Candidate => ({
  videoId: id, dealId: `deal-${id}`, storagePath: `deal-${id}/unboxing/${id}.mp4`,
  uploadedAt: ago(100), dealStatus: 'RELEASED', disputeStatus: null, ...over,
});

function fake(list: Candidate[], over: Partial<RetentionDeps> = {}) {
  const removed: string[] = []; const marked: string[] = [];
  const deps: RetentionDeps = {
    listCandidates: async () => list,
    removeObject: async (p) => { removed.push(p); },
    markDeleted: async (id) => { marked.push(id); return true; },
    now: () => NOW, ...over,
  };
  return { deps, removed, marked };
}

test('90 days: day 89 is kept, exactly 90 days is deleted', () => {
  assert.equal(isExpired(ago(89, 1), NOW), false);
  assert.equal(isExpired(ago(89, day - 1), NOW), false);   // 89 days 23:59:59.999
  assert.equal(isExpired(ago(90), NOW), true);              // exactly 90 days
  assert.equal(isExpired(ago(91), NOW), true);
  assert.equal(retentionDecision(cand('a', { uploadedAt: ago(89) }), NOW), 'keep_not_expired');
  assert.equal(retentionDecision(cand('a', { uploadedAt: ago(90) }), NOW), 'delete');
});

test('open disputes pause deletion, in every dispute stage', () => {
  for (const dealStatus of ['NEGOTIATION', 'STAFF_ARBITRATION', 'RETURN_IN_TRANSIT', 'RETURN_INSPECTION'] as const) {
    assert.equal(hasOpenDispute({ dealStatus, disputeStatus: null }), true, dealStatus);
  }
  assert.equal(hasOpenDispute({ dealStatus: 'WARRANTY', disputeStatus: 'negotiating' }), true);
  assert.equal(hasOpenDispute({ dealStatus: 'WARRANTY', disputeStatus: 'awaiting_staff' }), true);
  assert.equal(hasOpenDispute({ dealStatus: 'SETTLED', disputeStatus: 'resolved' }), false);
  assert.equal(hasOpenDispute({ dealStatus: 'RELEASED', disputeStatus: null }), false);
});

test('a video past 90 days with an open dispute is kept; after the dispute closes it is deleted', async () => {
  const open = cand('open', { dealStatus: 'STAFF_ARBITRATION', disputeStatus: 'awaiting_staff' });
  const w1 = fake([open]);
  const r1 = await runRetention(w1.deps);
  assert.deepEqual(r1.keptOpenDispute, ['open']);
  assert.equal(w1.removed.length, 0);
  assert.equal(w1.marked.length, 0);
  const closed = cand('open', { dealStatus: 'SETTLED', disputeStatus: 'resolved' });
  const w2 = fake([closed]);
  const r2 = await runRetention(w2.deps);
  assert.deepEqual(r2.deleted, ['open']);
  assert.deepEqual(w2.removed, ['deal-open/unboxing/open.mp4']);
});

test('the job deletes expired test videos and skips disputed deals in one run', async () => {
  const list = [
    cand('old1'), cand('old2', { uploadedAt: ago(200) }), cand('young', { uploadedAt: ago(10) }),
    cand('disputed', { dealStatus: 'NEGOTIATION', disputeStatus: 'negotiating' }),
  ];
  const w = fake(list);
  const r = await runRetention(w.deps);
  assert.equal(r.checked, 4);
  assert.deepEqual(r.deleted.sort(), ['old1', 'old2']);
  assert.deepEqual(r.keptNotExpired, ['young']);
  assert.deepEqual(r.keptOpenDispute, ['disputed']);
  assert.deepEqual(w.marked.sort(), ['old1', 'old2']);
  assert.equal(r.errors.length, 0);
});

test('file is removed before the record is marked, and a storage failure leaves the record for the next run', async () => {
  const order: string[] = [];
  const w = fake([cand('x'), cand('y')], {
    removeObject: async (p) => { order.push(`remove:${p}`); if (p.includes('/x.')) throw new Error('storage down'); },
    markDeleted: async (id) => { order.push(`mark:${id}`); return true; },
  });
  const r = await runRetention(w.deps);
  assert.deepEqual(r.deleted, ['y']);
  assert.equal(r.errors.length, 1);
  assert.equal(r.errors[0].videoId, 'x');
  assert.ok(!order.includes('mark:x'), 'x was not marked deleted');
  assert.ok(order.indexOf('remove:deal-y/unboxing/y.mp4') < order.indexOf('mark:y'));
});

test('the database refusing (SF020) is reported as an error, not a crash', async () => {
  const w = fake([cand('z')], { markDeleted: async () => { throw new Error('Video belongs to a deal with an open dispute'); } });
  const r = await runRetention(w.deps);
  assert.equal(r.deleted.length, 0);
  assert.match(r.errors[0].message, /open dispute/);
});

test('dry run reports what would be deleted and touches nothing', async () => {
  const w = fake([cand('a'), cand('b', { uploadedAt: ago(5) })]);
  const r = await runRetention(w.deps, { dryRun: true });
  assert.equal(r.dryRun, true);
  assert.deepEqual(r.deleted, ['a']);
  assert.equal(w.removed.length + w.marked.length, 0);
});

test('running twice is safe', async () => {
  const w = fake([cand('a')], { markDeleted: async (id) => { w2marked.push(id); return w2marked.length === 1; } });
  const w2marked: string[] = [];
  await runRetention(w.deps);
  const r = await runRetention(w.deps);
  assert.equal(r.errors.length, 0);
});
