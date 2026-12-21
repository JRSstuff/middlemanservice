/**
 * SAFU Four-Eyes Staff Review Logic (flattened cleanly from PR #6)
 *
 * Enforces strict separation of duties:
 * - Deposit verifier !== payout approver
 * - Review proposer !== review approver (`proposed_by !== approved_by`)
 */

import type { ReviewOutcome } from '@/types/database';
import {
  approveFourEyesReviewInStore,
  listFourEyesReviewsFromStore,
  proposeFourEyesReviewInStore,
} from '@/lib/safu-store';

export type FourEyesDealStatus = 'STAFF_ARBITRATION' | 'RETURN_INSPECTION' | 'DISPUTED';
export type Outcome = ReviewOutcome;

export interface CaseRow {
  dispute_id: string;
  deal_id: string;
  deal_status: FourEyesDealStatus;
  amount_centavos: number;
  issue_type: string;
  report_day: number;
  buyer_offer_bps: number | null;
  seller_counter_bps: number | null;
  opened_at: string;
  review_id: string | null;
  proposed_by: string | null;
  proposed_outcome: Outcome | null;
  proposed_discount_bps: number | null;
  proposed_at: string | null;
  approval_decision: 'approved' | 'rejected' | null;
  applied_at: string | null;
}

export interface FourEyesSettings {
  discount_cap_bps: number; // 1500 to 2000 (15%-20%)
  minor_credit_cap_bps: number; // default 500 (5%)
}

export const DEFAULT_FOUR_EYES_SETTINGS: FourEyesSettings = {
  discount_cap_bps: 2000,
  minor_credit_cap_bps: 500,
};

export type CaseStage =
  | 'needs_proposal'
  | 'rejected_needs_new'
  | 'awaiting_second_staff'
  | 'approved_waiting_apply';

export function caseStage(row: CaseRow): CaseStage {
  if (row.review_id === null) return 'needs_proposal';
  if (row.approval_decision === null) return 'awaiting_second_staff';
  if (row.approval_decision === 'rejected') return 'rejected_needs_new';
  return 'approved_waiting_apply';
}

export const STAGE_LABEL: Record<CaseStage, string> = {
  needs_proposal: 'Needs a proposal',
  rejected_needs_new: 'Rejected: needs a new proposal',
  awaiting_second_staff: 'Waiting for second staff member',
  approved_waiting_apply: 'Approved: waiting to be applied',
};

export function allowedOutcomes(status: FourEyesDealStatus): Outcome[] {
  return status === 'RETURN_INSPECTION'
    ? ['full_refund', 'restocking_settlement']
    : ['discount', 'reject_claim', 'return_ordered'];
}

export const OUTCOME_LABEL: Record<Outcome, string> = {
  discount: 'Approve a partial discount',
  reject_claim: 'Reject the claim (release to seller)',
  return_ordered: 'Order a return (major undisclosed hardware defect)',
  full_refund: 'Full refund (defect confirmed on returned unit)',
  restocking_settlement: 'Settle with 5% restocking fee (unit works)',
};

export interface Decision {
  ok: boolean;
  reason?: string;
}

export function canApprove(row: CaseRow, staffId: string): Decision {
  if (caseStage(row) !== 'awaiting_second_staff') {
    return { ok: false, reason: 'There is no open proposal to approve.' };
  }
  if (row.proposed_by === staffId) {
    return {
      ok: false,
      reason: 'Four-Eyes: you prepared this case, so a different staff member must approve it.',
    };
  }
  return { ok: true };
}

export function canPropose(row: CaseRow): Decision {
  const stage = caseStage(row);
  if (stage === 'awaiting_second_staff') {
    return { ok: false, reason: 'This case already has an open proposal.' };
  }
  if (stage === 'approved_waiting_apply') {
    return { ok: false, reason: 'An approved outcome is waiting to be applied.' };
  }
  return { ok: true };
}

export function validateProposal(
  outcome: Outcome,
  discountBps: number | null,
  minorCosmetic: boolean,
  settings: FourEyesSettings = DEFAULT_FOUR_EYES_SETTINGS,
): string | null {
  if (outcome !== 'discount') {
    return discountBps !== null || minorCosmetic
      ? 'Only a discount outcome can carry a discount or the minor flag.'
      : null;
  }
  if (discountBps === null || !Number.isInteger(discountBps) || discountBps < 1) {
    return 'Enter a discount of at least 0.01%.';
  }
  if (discountBps > settings.discount_cap_bps) {
    return `The discount cannot be above the cap of ${bpsToPercent(settings.discount_cap_bps)}.`;
  }
  if (minorCosmetic && discountBps > settings.minor_credit_cap_bps) {
    return `A minor or cosmetic issue earns a small credit only (max ${bpsToPercent(settings.minor_credit_cap_bps)}).`;
  }
  return null;
}

export function bpsToPercent(bps: number): string {
  const whole = Math.trunc(bps / 100);
  const frac = Math.abs(bps % 100);
  if (frac === 0) return `${whole}%`;
  const f = String(frac).padStart(2, '0').replace(/0$/, '');
  return `${whole}.${f}%`;
}

export function discountPreviewCentavos(amountCentavos: number, bps: number): number {
  return Number((BigInt(amountCentavos) * BigInt(bps)) / 10000n);
}

export {
  proposeFourEyesReviewInStore,
  approveFourEyesReviewInStore,
  listFourEyesReviewsFromStore,
};
