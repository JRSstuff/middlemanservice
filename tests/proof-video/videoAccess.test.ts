import { test } from 'vitest';
import assert from 'node:assert/strict';
import { getVideo, listDealVideos, SIGNED_URL_SECONDS, type VideoAccessDeps, type VideoRecord } from '../../supabase/functions/_shared/videoAccess.ts';

const DEAL = 'dddddddd-0000-0000-0000-000000000001';
const OTHER_DEAL = 'dddddddd-0000-0000-0000-000000000002';
const V1 = 'bbbbbbbb-0000-0000-0000-000000000001';
const V2 = 'bbbbbbbb-0000-0000-0000-000000000002';
const V3 = 'bbbbbbbb-0000-0000-0000-000000000003';
const rec = (over: Partial<VideoRecord> = {}): VideoRecord => ({
  id: V1, dealId: DEAL, kind: 'seller_proof', storagePath: `${DEAL}/seller_proof/${V1}.mp4`,
  mimeType: 'video/mp4', sizeBytes: 1234, uploadedAt: new Date('2026-11-20T10:00:00Z'), deletedAt: null, ...over,
});

/**
 * Fake of the database. `visible` is the set of rows the CALLER's login can see: the real database decides this
 * with row-level security (tested in supabase/tests/..._storage_security_test.sql). An outsider's world is an
 * empty list; a deal party's world holds the deal's rows.
 */
function world(visible: VideoRecord[], opts: { signFails?: boolean; signThrows?: boolean } = {}) {
  const signed: Array<{ path: string; seconds: number }> = [];
  const deps: VideoAccessDeps = {
    loadVideo: async (id) => visible.find((v) => v.id === id) ?? null,
    loadDealVideos: async (dealId) => visible.filter((v) => v.dealId === dealId),
    signUrl: async (path, seconds) => {
      signed.push({ path, seconds });
      if (opts.signThrows) throw new Error('storage down');
      return opts.signFails ? null : `https://example.test/sign/${path}?t=abc`;
    },
  };
  return { deps, signed };
}

test('an allowed user gets a 5-minute link for the video', async () => {
  const { deps, signed } = world([rec()]);
  const r = await getVideo(deps, { videoId: V1 });
  assert.equal(r.ok, true);
  if (r.ok) {
    assert.equal(r.videoId, V1);
    assert.equal(r.kind, 'seller_proof');
    assert.equal(r.expiresInSeconds, 300);
    assert.match(r.url, /^https:\/\/example\.test\/sign\//);
  }
  assert.deepEqual(signed, [{ path: `${DEAL}/seller_proof/${V1}.mp4`, seconds: SIGNED_URL_SECONDS }]);
});

test('a user who may not see the video gets the same answer as a video that does not exist, and no link is made', async () => {
  const outsider = world([]);                 // the database shows this caller no rows
  const missing = world([rec()]);             // a real caller asking for an id that does not exist
  const denied = await getVideo(outsider.deps, { videoId: V1 });
  const absent = await getVideo(missing.deps, { videoId: V3 });
  assert.deepEqual(denied, absent);
  assert.equal(denied.ok, false);
  if (!denied.ok) assert.equal(denied.code, 'VIDEO_NOT_FOUND');
  assert.equal(outsider.signed.length, 0);
  assert.equal(missing.signed.length, 0);
});

test('a video removed by the 90-day retention job says so and makes no link', async () => {
  const { deps, signed } = world([rec({ deletedAt: new Date('2027-02-20T00:00:00Z') })]);
  const r = await getVideo(deps, { videoId: V1 });
  assert.equal(r.ok, false);
  if (!r.ok) { assert.equal(r.code, 'VIDEO_DELETED'); assert.match(r.message, /90-day/); }
  assert.equal(signed.length, 0);
});

test('if storage refuses the link (or fails) the caller sees "not found", never a raw error', async () => {
  for (const opts of [{ signFails: true }, { signThrows: true }]) {
    const { deps } = world([rec()], opts);
    const r = await getVideo(deps, { videoId: V1 });
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.code, 'VIDEO_NOT_FOUND');
  }
});

test('bad input is rejected before any database call', async () => {
  let calls = 0;
  const deps: VideoAccessDeps = {
    loadVideo: async () => { calls++; return null; }, loadDealVideos: async () => { calls++; return []; },
    signUrl: async () => { calls++; return null; },
  };
  for (const bad of [undefined, null, '', 'abc', 123, {}, `${V1}; drop table videos`, "' or 1=1 --"]) {
    const a = await getVideo(deps, { videoId: bad });
    const b = await listDealVideos(deps, { dealId: bad });
    assert.equal(a.ok, false); assert.equal(b.ok, false);
    if (!a.ok) assert.equal(a.code, 'BAD_REQUEST');
    if (!b.ok) assert.equal(b.code, 'BAD_REQUEST');
  }
  assert.equal(calls, 0);
});

test('a deal list shows only visible, not-deleted videos of that deal, oldest first, with no storage paths', async () => {
  const rows = [
    rec({ id: V2, kind: 'packing', uploadedAt: new Date('2026-11-21T10:00:00Z') }),
    rec({ id: V1 }),
    rec({ id: V3, deletedAt: new Date('2027-02-20T00:00:00Z') }),
    rec({ id: 'bbbbbbbb-0000-0000-0000-000000000009', dealId: OTHER_DEAL }),
  ];
  const { deps } = world(rows);
  const r = await listDealVideos(deps, { dealId: DEAL });
  assert.equal(r.ok, true);
  if (r.ok) {
    assert.deepEqual(r.videos.map((v) => v.id), [V1, V2]);
    assert.ok(r.videos.every((v) => !('storagePath' in v)));
  }
});

test('an outsider sees an empty list, not an error that reveals the deal exists', async () => {
  const { deps } = world([]);
  const r = await listDealVideos(deps, { dealId: DEAL });
  assert.deepEqual(r, { ok: true, dealId: DEAL, videos: [] });
});
