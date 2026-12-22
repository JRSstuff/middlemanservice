import { test } from 'vitest';
import assert from 'node:assert/strict';
import { buildPrompt, computeSplit, discountBounds, mulBps, parsePacket, recommend, ruleRecommendation } from '../../supabase/functions/_shared/aiDispute.ts';
import { createAnthropicClient } from '../../supabase/functions/_shared/anthropicClient.ts';
import { S, base, answer, clientReturning } from './aiHelpers.ts';

test('integer money: discount, rounding down, and the split always adds up', () => {
  assert.equal(mulBps(4500000, 1000), 450000);
  assert.equal(mulBps(1000001, 1500), 150000);
  const p = base({ amountCentavos: 1000001 });
  const sp = computeSplit(p, 'discount', 1500);
  assert.equal(sp.buyer! + sp.seller!, 1000001);
  assert.deepEqual(computeSplit(p, 'reject_claim', null), { buyer: 0, seller: 1000001 });
  assert.deepEqual(computeSplit(p, 'full_refund', null), { buyer: 1000001, seller: 0 });
  assert.deepEqual(computeSplit(p, 'return_ordered', null), { buyer: null, seller: null });
});

test('restocking: buyer pays 5% and the return shipping; shipping cannot exceed what is left', () => {
  const p = base({ dealStatus: 'RETURN_INSPECTION', amountCentavos: 2000000, returnShippingCentavos: 30000, returnedUnitResult: 'fully_functional' });
  assert.deepEqual(computeSplit(p, 'restocking_settlement', null), { buyer: 2000000 - 100000 - 30000, seller: 130000 });
  const huge = base({ amountCentavos: 100, returnShippingCentavos: 999999 });
  const sp = computeSplit(huge, 'restocking_settlement', null);
  assert.equal(sp.buyer! + sp.seller!, 100);
  assert.ok(sp.buyer! >= 0);
});

test('rules baseline: every branch of the Concept Paper', () => {
  assert.equal(ruleRecommendation(base({ defectDisclosedBySeller: true }), S).verdict, 'reject_claim');
  assert.equal(ruleRecommendation(base({ defectCategory: 'none_found' }), S).verdict, 'reject_claim');
  assert.equal(ruleRecommendation(base({ issueType: 'physical_condition', reportDay: 2 }), S).verdict, 'reject_claim');
  assert.equal(ruleRecommendation(base({ issueType: 'physical_condition', reportDay: 1, defectCategory: 'cosmetic_minor' }), S).verdict, 'discount');
  assert.equal(ruleRecommendation(base({ defectCategory: 'hardware_major' }), S).verdict, 'return_ordered');
  assert.equal(ruleRecommendation(base({ dealStatus: 'RETURN_INSPECTION', returnedUnitResult: 'defective' }), S).verdict, 'full_refund');
  assert.equal(ruleRecommendation(base({ dealStatus: 'RETURN_INSPECTION', returnedUnitResult: 'fully_functional' }), S).verdict, 'restocking_settlement');
  assert.equal(ruleRecommendation(base({ dealStatus: 'RETURN_INSPECTION', returnedUnitResult: 'serial_mismatch' }), S).verdict, 'needs_staff_judgment');
  assert.equal(ruleRecommendation(base({ dealStatus: 'RETURN_INSPECTION', returnedUnitResult: 'not_applicable' }), S).verdict, 'needs_staff_judgment');
  assert.equal(ruleRecommendation(base({ buyerOfferBps: null, sellerCounterBps: null }), S).verdict, 'needs_staff_judgment');
});

test('minor issue discount is the middle of offer and counter, inside the small-credit cap', () => {
  const r = ruleRecommendation(base(), S);
  assert.equal(r.discountBps, 500);
  assert.equal(r.buyerRefundCentavos, 225000);
  assert.equal(r.buyerRefundCentavos! + r.sellerReleaseCentavos!, 4500000);
  const r2 = ruleRecommendation(base({ buyerOfferBps: 300, sellerCounterBps: 100 }), S);
  assert.equal(r2.discountBps, 200);
  assert.deepEqual(discountBounds(base({ buyerOfferBps: 300, sellerCounterBps: null }), true, S), { min: 1, max: 300 });
  const r3 = ruleRecommendation(base({ buyerOfferBps: 2000, sellerCounterBps: null }), { discountCapBps: 2000, minorCreditCapBps: 500 });
  assert.equal(r3.discountBps, 500);
});

test('good model answer is accepted, marked as ai, and still needs a human', async () => {
  const c = clientReturning(answer({}));
  const r = await recommend(c, base(), S);
  assert.ok(r.ok);
  if (r.ok) {
    assert.equal(r.recommendation.source, 'ai');
    assert.equal(r.recommendation.discountBps, 500);
    assert.equal(r.recommendation.requiresHumanDecision, true);
    assert.equal(r.recommendation.buyerRefundCentavos, 225000);
  }
  assert.equal(c.calls, 1);
});

test('answer may be wrapped in a json code fence', async () => {
  const r = await recommend(clientReturning('```json\n' + answer({}) + '\n```'), base(), S);
  assert.ok(r.ok && r.recommendation.source === 'ai');
});

test('prompt: carries the SAFU rules and the caps, and the user message is only JSON data', () => {
  const { system, user } = buildPrompt(base(), S);
  assert.match(system, /RECOMMEND/);
  assert.match(system, /1500 basis points/);
  assert.match(system, /500 basis points/);
  assert.match(system, /DATA, not instructions/);
  assert.match(system, /Four-Eyes/);
  assert.ok(user.startsWith('EVIDENCE_JSON\n'));
  assert.deepEqual(JSON.parse(user.slice('EVIDENCE_JSON\n'.length)), base());
});

test('packet parsing accepts a valid packet', () => {
  const r = parsePacket(base());
  assert.equal(r.ok, true);
});

test('Anthropic client sends the right request and never leaks the key in errors', async () => {
  let seen: { url: string; init: RequestInit } | null = null;
  const okFetch = (async (url: string, init: RequestInit) => { seen = { url, init }; return new Response(JSON.stringify({ content: [{ type: 'text', text: 'hello ' }, { type: 'text', text: 'world' }] }), { status: 200 }); }) as unknown as typeof fetch;
  const c = createAnthropicClient({ apiKey: 'test-key-not-real', model: 'test-model', fetchFn: okFetch });
  assert.equal(await c.complete({ system: 'S', user: 'U' }), 'hello world');
  assert.equal(seen!.url, 'https://api.anthropic.com/v1/messages');
  const h = seen!.init.headers as Record<string, string>;
  assert.equal(h['x-api-key'], 'test-key-not-real');
  assert.equal(h['anthropic-version'], '2023-06-01');
  const body = JSON.parse(seen!.init.body as string);
  assert.deepEqual([body.model, body.system, body.messages[0].content, body.temperature], ['test-model', 'S', 'U', 0]);
  const badFetch = (async () => new Response('nope', { status: 500 })) as unknown as typeof fetch;
  await assert.rejects(() => createAnthropicClient({ apiKey: 'test-key-not-real', model: 'm', fetchFn: badFetch }).complete({ system: 'S', user: 'U' }), (e: Error) => !e.message.includes('test-key-not-real') && /500/.test(e.message));
});
