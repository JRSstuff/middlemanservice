import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CaseRow, Settings, caseStage, canApprove, canPropose, validateProposal,
  allowedOutcomes, bpsToPercent, formatPhp, discountPreviewCentavos,
} from './fourEyes.ts';

const base: CaseRow = {
  dispute_id: 'd', deal_id: 'deal', deal_status: 'STAFF_ARBITRATION', amount_centavos: 4500000,
  issue_type: 'functional_failure', report_day: 3, buyer_offer_bps: 1000, seller_counter_bps: 500,
  opened_at: '2026-11-20T00:00:00Z', review_id: null, proposed_by: null, proposed_outcome: null,
  proposed_discount_bps: null, proposed_at: null, approval_decision: null, applied_at: null,
};
const settings: Settings = { discount_cap_bps: 1500, minor_credit_cap_bps: 500 };
const proposed: CaseRow = { ...base, review_id: 'r', proposed_by: 'staff-A', proposed_outcome: 'discount', proposed_discount_bps: 1000, proposed_at: 'x' };

test('case stages', () => {
  assert.equal(caseStage(base), 'needs_proposal');
  assert.equal(caseStage(proposed), 'awaiting_second_staff');
  assert.equal(caseStage({ ...proposed, approval_decision: 'rejected' }), 'rejected_needs_new');
  assert.equal(caseStage({ ...proposed, approval_decision: 'approved' }), 'approved_waiting_apply');
});

test('Four-Eyes: nobody approves a case they prepared', () => {
  assert.equal(canApprove(proposed, 'staff-A').ok, false);
  assert.match(canApprove(proposed, 'staff-A').reason!, /Four-Eyes/);
  assert.equal(canApprove(proposed, 'staff-B').ok, true);
});

test('cannot approve when nothing is open or already decided', () => {
  assert.equal(canApprove(base, 'staff-B').ok, false);
  assert.equal(canApprove({ ...proposed, approval_decision: 'approved' }, 'staff-B').ok, false);
});

test('proposing is blocked while a proposal is open or an approval is waiting', () => {
  assert.equal(canPropose(base).ok, true);
  assert.equal(canPropose({ ...proposed, approval_decision: 'rejected' }).ok, true);
  assert.equal(canPropose(proposed).ok, false);
  assert.equal(canPropose({ ...proposed, approval_decision: 'approved' }).ok, false);
});

test('outcomes allowed per stage match the transition table', () => {
  assert.deepEqual(allowedOutcomes('STAFF_ARBITRATION'), ['discount', 'reject_claim', 'return_ordered']);
  assert.deepEqual(allowedOutcomes('RETURN_INSPECTION'), ['full_refund', 'restocking_settlement']);
});

test('discount validation: cap, minor credit, other outcomes', () => {
  assert.equal(validateProposal('discount', 1500, false, settings), null);
  assert.match(validateProposal('discount', 1501, false, settings)!, /cap of 15%/);
  assert.match(validateProposal('discount', 0, false, settings)!, /at least/);
  assert.match(validateProposal('discount', null, false, settings)!, /at least/);
  assert.equal(validateProposal('discount', 500, true, settings), null);
  assert.match(validateProposal('discount', 501, true, settings)!, /small credit/);
  assert.equal(validateProposal('reject_claim', null, false, settings), null);
  assert.ok(validateProposal('reject_claim', 100, false, settings));
  assert.ok(validateProposal('return_ordered', null, true, settings));
  // a 20% cap is respected when the team sets it
  assert.equal(validateProposal('discount', 2000, false, { ...settings, discount_cap_bps: 2000 }), null);
});

test('formatting uses integer math', () => {
  assert.equal(bpsToPercent(1000), '10%');
  assert.equal(bpsToPercent(1050), '10.5%');
  assert.equal(bpsToPercent(1525), '15.25%');
  assert.equal(bpsToPercent(1), '0.01%');
  assert.equal(formatPhp(4500000), 'PHP 45,000.00');
  assert.equal(formatPhp(1000001), 'PHP 10,000.01');
  assert.equal(formatPhp(5), 'PHP 0.05');
  assert.equal(discountPreviewCentavos(4500000, 1000), 450000);
  assert.equal(discountPreviewCentavos(1000001, 1500), 150000); // rounded down
});
