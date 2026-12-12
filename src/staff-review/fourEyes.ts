// SAFU Four-Eyes staff review: pure logic (no React, no network). Owner: Lanz Sarip, tracker task #32.
// Mirrors the database rules in 20261121000100_safu_core_schema.sql. The DATABASE is the authority:
// this file only decides what the screen shows and what it lets the user click.

export type DealStatus = 'STAFF_ARBITRATION' | 'RETURN_INSPECTION';
export type Outcome = 'discount' | 'reject_claim' | 'return_ordered' | 'full_refund' | 'restocking_settlement';

/** One row of the staff_case_queue view. */
export interface CaseRow {
  dispute_id: string;
  deal_id: string;
  deal_status: DealStatus;
  amount_centavos: number;
  issue_type: 'physical_condition' | 'functional_failure';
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

export interface Settings {
  discount_cap_bps: number;       // 1500 to 2000
  minor_credit_cap_bps: number;   // team assumption, default 500
}

export type CaseStage =
  | 'needs_proposal'            // nobody has prepared the case yet
  | 'rejected_needs_new'        // a second staff member rejected the last proposal
  | 'awaiting_second_staff'     // prepared, waiting for a DIFFERENT staff member
  | 'approved_waiting_apply';   // approved, the escrow function has not applied it yet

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

export function allowedOutcomes(status: DealStatus): Outcome[] {
  return status === 'STAFF_ARBITRATION'
    ? ['discount', 'reject_claim', 'return_ordered']
    : ['full_refund', 'restocking_settlement'];
}

export const OUTCOME_LABEL: Record<Outcome, string> = {
  discount: 'Approve a discount',
  reject_claim: 'Reject the claim (release to seller)',
  return_ordered: 'Order a return (major undisclosed hardware defect)',
  full_refund: 'Full refund (defect confirmed on returned unit)',
  restocking_settlement: 'Settle with 5% restocking fee (unit works)',
};

export interface Decision { ok: boolean; reason?: string }

/** Four-Eyes: the approver must be a different staff member than the one who prepared the case. */
export function canApprove(row: CaseRow, staffId: string): Decision {
  if (caseStage(row) !== 'awaiting_second_staff') return { ok: false, reason: 'There is no open proposal to approve.' };
  if (row.proposed_by === staffId) return { ok: false, reason: 'Four-Eyes: you prepared this case, so a different staff member must approve it.' };
  return { ok: true };
}

export function canPropose(row: CaseRow): Decision {
  const stage = caseStage(row);
  if (stage === 'awaiting_second_staff') return { ok: false, reason: 'This case already has an open proposal.' };
  if (stage === 'approved_waiting_apply') return { ok: false, reason: 'An approved outcome is waiting to be applied.' };
  return { ok: true };
}

/** Same checks as propose_review (SF003). Returns an error message or null. */
export function validateProposal(
  outcome: Outcome, discountBps: number | null, minorCosmetic: boolean, s: Settings,
): string | null {
  if (outcome !== 'discount') {
    return discountBps !== null || minorCosmetic ? 'Only a discount outcome can carry a discount or the minor flag.' : null;
  }
  if (discountBps === null || !Number.isInteger(discountBps) || discountBps < 1) return 'Enter a discount of at least 0.01%.';
  if (discountBps > s.discount_cap_bps) return `The discount cannot be above the cap of ${bpsToPercent(s.discount_cap_bps)}.`;
  if (minorCosmetic && discountBps > s.minor_credit_cap_bps) {
    return `A minor or cosmetic issue earns a small credit only (max ${bpsToPercent(s.minor_credit_cap_bps)}).`;
  }
  return null;
}

/** 1000 -> "10%", 1050 -> "10.5%", 1525 -> "15.25%". Integer math only. */
export function bpsToPercent(bps: number): string {
  const whole = Math.trunc(bps / 100);
  const frac = bps % 100;
  if (frac === 0) return `${whole}%`;
  const f = String(frac).padStart(2, '0').replace(/0$/, '');
  return `${whole}.${f}%`;
}

/** 450000 -> "PHP 4,500.00". Money is integer centavos. */
export function formatPhp(centavos: number): string {
  const pesos = Math.trunc(centavos / 100);
  const cents = String(centavos % 100).padStart(2, '0');
  return `PHP ${pesos.toLocaleString('en-US')}.${cents}`;
}

/** Preview of the buyer's discount in centavos (rounded down). The real split comes from the escrow module. */
export function discountPreviewCentavos(amountCentavos: number, bps: number): number {
  return Number((BigInt(amountCentavos) * BigInt(bps)) / 10000n);
}
