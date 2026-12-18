import { test } from 'vitest';
import assert from 'node:assert/strict';
import { CODE_ALPHABET, generateCode, issueChallenge, ChallengeDeps } from '../../supabase/functions/_shared/challenge.ts';
import { SELLER, BUYER, T0, min } from './helpers.ts';

test('alphabet has 32 unique characters and no look-alikes', () => {
  assert.equal(CODE_ALPHABET.length, 32);
  assert.equal(new Set(CODE_ALPHABET).size, 32);
  for (const bad of ['I', 'O', '0', '1']) assert.ok(!CODE_ALPHABET.includes(bad));
});

test('codes are 4 characters from the alphabet and are not all the same', () => {
  const seen = new Set<string>();
  for (let i = 0; i < 2000; i++) {
    const c = generateCode();
    assert.match(c, /^[A-HJ-NP-Z2-9]{4}$/);
    seen.add(c);
  }
  assert.ok(seen.size > 1900, `only ${seen.size} distinct codes out of 2000`);
});

test('the low 5 bits of each random byte pick the character', () => {
  assert.equal(generateCode(() => new Uint8Array([0, 1, 31, 32])), 'AB9A');
});

function deps(over: Partial<ChallengeDeps> = {}) {
  const log: string[] = [];
  const d: ChallengeDeps = {
    loadDeal: async () => ({ id: 'deal-1', sellerId: SELLER, status: 'ESCROW_HELD', shipByAt: new Date(T0.getTime() + 48 * 60 * min(1)) }),
    supersedeLiveCodes: async () => { log.push('supersede'); },
    insertChallenge: async (row) => { log.push(`insert:${row.code}`); },
    newId: () => 'chal-1', now: () => T0, ...over,
  };
  return { d, log };
}

test('issues a code that expires in 15 minutes and supersedes the old one first', async () => {
  const { d, log } = deps();
  const r = await issueChallenge(d, { dealId: 'deal-1', sellerId: SELLER });
  assert.equal(r.ok, true);
  if (r.ok) { assert.equal(r.expiresAt.getTime() - r.issuedAt.getTime(), min(15)); assert.equal(log[0], 'supersede'); assert.match(log[1], /^insert:/); }
});

test('refuses: not the seller, wrong stage, shipping window over', async () => {
  const wrongSeller = await issueChallenge(deps().d, { dealId: 'deal-1', sellerId: BUYER });
  assert.equal(!wrongSeller.ok && wrongSeller.code, 'DEAL_NOT_FOUND');
  const stage = await issueChallenge(deps({ loadDeal: async () => ({ id: 'deal-1', sellerId: SELLER, status: 'SHIPPED', shipByAt: null }) }).d, { dealId: 'deal-1', sellerId: SELLER });
  assert.equal(!stage.ok && stage.code, 'WRONG_STAGE');
  const late = await issueChallenge(deps({ now: () => new Date(T0.getTime() + 49 * 60 * min(1)) }).d, { dealId: 'deal-1', sellerId: SELLER });
  assert.equal(!late.ok && late.code, 'SHIPPING_WINDOW_EXPIRED');
});
