import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('./supabase', () => ({
  isDemoMode: true,
  supabase: {
    from: vi.fn(),
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
    },
    storage: {
      from: vi.fn(() => ({
        upload: vi.fn().mockResolvedValue({ error: null }),
      })),
    },
  },
}));

import {
  DEFAULT_FOUR_EYES_SETTINGS,
  allowedOutcomes,
  approveFourEyesReviewInStore,
  bpsToPercent,
  canApprove,
  canPropose,
  caseStage,
  discountPreviewCentavos,
  listFourEyesReviewsFromStore,
  proposeFourEyesReviewInStore,
  validateProposal,
  type CaseRow,
} from './four-eyes';
import { resetDemoStore, SEED_USER_IDS } from './safu-store';

function makeCase(overrides: Partial<CaseRow> = {}): CaseRow {
  return {
    dispute_id: 'dsp-1',
    deal_id: '22222222-2222-2222-2222-222222222222',
    deal_status: 'STAFF_ARBITRATION',
    amount_centavos: 5_200_000,
    issue_type: 'undisclosed_defect',
    report_day: 2,
    buyer_offer_bps: 1500,
    seller_counter_bps: 1000,
    opened_at: '2026-12-01T00:00:00.000Z',
    review_id: null,
    proposed_by: null,
    proposed_outcome: null,
    proposed_discount_bps: null,
    proposed_at: null,
    approval_decision: null,
    applied_at: null,
    ...overrides,
  };
}

describe('SAFU Four-Eyes Rules', () => {
  beforeEach(() => {
    resetDemoStore();
  });

  it('derives case lifecycle stage accurately', () => {
    expect(caseStage(makeCase())).toBe('needs_proposal');
    expect(caseStage(makeCase({ review_id: 'r1', approval_decision: null }))).toBe(
      'awaiting_second_staff',
    );
    expect(caseStage(makeCase({ review_id: 'r1', approval_decision: 'rejected' }))).toBe(
      'rejected_needs_new',
    );
    expect(caseStage(makeCase({ review_id: 'r1', approval_decision: 'approved' }))).toBe(
      'approved_waiting_apply',
    );
  });

  it('returns allowed outcomes based on deal status', () => {
    expect(allowedOutcomes('STAFF_ARBITRATION')).toEqual([
      'discount',
      'reject_claim',
      'return_ordered',
    ]);
    expect(allowedOutcomes('DISPUTED')).toEqual([
      'discount',
      'reject_claim',
      'return_ordered',
    ]);
    expect(allowedOutcomes('RETURN_INSPECTION')).toEqual([
      'full_refund',
      'restocking_settlement',
    ]);
  });

  it('blocks self-approval and allows a second staff officer to approve', () => {
    const open = makeCase({
      review_id: 'rev-1',
      proposed_by: SEED_USER_IDS.staffA,
      proposed_outcome: 'discount',
      proposed_discount_bps: 1000,
    });

    const selfDecision = canApprove(open, SEED_USER_IDS.staffA);
    expect(selfDecision.ok).toBe(false);
    expect(selfDecision.reason).toMatch(/different staff/i);

    const peerDecision = canApprove(open, SEED_USER_IDS.staffB);
    expect(peerDecision.ok).toBe(true);

    expect(canApprove(makeCase(), SEED_USER_IDS.staffB).ok).toBe(false);
  });

  it('prevents duplicate open proposals or proposing on approved cases', () => {
    expect(canPropose(makeCase()).ok).toBe(true);
    expect(canPropose(makeCase({ review_id: 'r1', approval_decision: 'rejected' })).ok).toBe(true);
    expect(canPropose(makeCase({ review_id: 'r1', approval_decision: null })).ok).toBe(false);
    expect(canPropose(makeCase({ review_id: 'r1', approval_decision: 'approved' })).ok).toBe(false);
  });

  it('validates proposal bounds (discount cap & minor cosmetic cap)', () => {
    expect(validateProposal('discount', 1500, false, DEFAULT_FOUR_EYES_SETTINGS)).toBeNull();
    expect(validateProposal('discount', 2000, false, DEFAULT_FOUR_EYES_SETTINGS)).toBeNull();
    expect(validateProposal('discount', 2001, false, DEFAULT_FOUR_EYES_SETTINGS)).toMatch(/cap of 20%/i);
    expect(validateProposal('discount', 0, false, DEFAULT_FOUR_EYES_SETTINGS)).toMatch(/at least 0\.01%/i);
    expect(validateProposal('discount', 500, true, DEFAULT_FOUR_EYES_SETTINGS)).toBeNull();
    expect(validateProposal('discount', 600, true, DEFAULT_FOUR_EYES_SETTINGS)).toMatch(/max 5%/i);
    expect(validateProposal('reject_claim', null, false)).toBeNull();
    expect(validateProposal('reject_claim', 500, false)).toMatch(/only a discount outcome/i);
    expect(validateProposal('return_ordered', null, true)).toMatch(/only a discount outcome/i);
  });

  it('formats basis points and previews integer centavo discount', () => {
    expect(bpsToPercent(250)).toBe('2.5%');
    expect(bpsToPercent(500)).toBe('5%');
    expect(bpsToPercent(2000)).toBe('20%');
    expect(bpsToPercent(125)).toBe('1.25%');
    expect(discountPreviewCentavos(5_200_000, 1000)).toBe(520_000);
    expect(discountPreviewCentavos(8_500_000, 250)).toBe(212_500);
  });

  it('enforces Four-Eyes persistence in safu-store (Staff A proposes, Staff A blocked, Staff B approves)', () => {
    const proposal = proposeFourEyesReviewInStore({
      disputeId: 'dsp-store-1',
      staffId: SEED_USER_IDS.staffA,
      outcome: 'discount',
      discountBps: 1000,
      notes: 'Thermal throttling verified in FurMark report.',
    });

    expect(() =>
      proposeFourEyesReviewInStore({
        disputeId: 'dsp-store-1',
        staffId: SEED_USER_IDS.staffB,
        outcome: 'reject_claim',
      }),
    ).toThrow(/already has an open/i);

    expect(() =>
      approveFourEyesReviewInStore({
        reviewId: proposal.id,
        staffId: SEED_USER_IDS.staffA,
        approve: true,
      }),
    ).toThrow(/Four-Eyes/i);

    const approved = approveFourEyesReviewInStore({
      reviewId: proposal.id,
      staffId: SEED_USER_IDS.staffB,
      approve: true,
      notes: 'Concurred with FurMark log.',
    });
    expect(approved.approval_decision).toBe('approved');
    expect(approved.approved_by).toBe(SEED_USER_IDS.staffB);
    expect(listFourEyesReviewsFromStore()).toHaveLength(1);
  });
});
