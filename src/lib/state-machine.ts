import type { DealStatus } from '@/types/database';

export type TransitionActorRole = 'buyer' | 'seller' | 'staff' | 'admin' | 'system';

export interface TransitionRule {
  from: DealStatus;
  to: DealStatus;
  allowedRoles: TransitionActorRole[];
  description: string;
}

/**
 * Single source of truth for allowed 13-state SAFU transaction transitions.
 */
export const TRANSITIONS: TransitionRule[] = [
  // CREATED
  {
    from: 'CREATED',
    to: 'PAYMENT_SUBMITTED',
    allowedRoles: ['buyer', 'staff', 'system'],
    description: 'Buyer uploads QR Ph payment proof and bank reference',
  },
  {
    from: 'CREATED',
    to: 'CANCELLED',
    allowedRoles: ['buyer', 'seller', 'staff', 'admin', 'system'],
    description: 'Cancel transaction prior to payment',
  },
  {
    from: 'CREATED',
    to: 'EXPIRED',
    allowedRoles: ['staff', 'admin', 'system'],
    description: 'Payment window expired (72h default)',
  },

  // PAYMENT_SUBMITTED
  {
    from: 'PAYMENT_SUBMITTED',
    to: 'HELD',
    allowedRoles: ['staff', 'admin', 'system'],
    description: 'SAFU staff verifies bank deposit and confirms escrow hold',
  },
  {
    from: 'PAYMENT_SUBMITTED',
    to: 'PAYMENT_REJECTED',
    allowedRoles: ['staff', 'admin', 'system'],
    description: 'Staff rejects invalid reference or amount mismatch',
  },
  {
    from: 'PAYMENT_SUBMITTED',
    to: 'CANCELLED',
    allowedRoles: ['buyer', 'staff', 'admin', 'system'],
    description: 'Buyer cancels before deposit verification',
  },

  // PAYMENT_REJECTED
  {
    from: 'PAYMENT_REJECTED',
    to: 'PAYMENT_SUBMITTED',
    allowedRoles: ['buyer', 'staff', 'system'],
    description: 'Buyer resubmits corrected payment proof',
  },
  {
    from: 'PAYMENT_REJECTED',
    to: 'CANCELLED',
    allowedRoles: ['buyer', 'staff', 'admin', 'system'],
    description: 'Cancel rejected transaction',
  },

  // HELD (Protected in SAFU Escrow Vault)
  {
    from: 'HELD',
    to: 'DELIVERED',
    allowedRoles: ['seller', 'staff', 'admin', 'system'],
    description: 'Seller marks item dispatched with courier tracking & proof',
  },
  {
    from: 'HELD',
    to: 'DISPUTED',
    allowedRoles: ['buyer', 'seller', 'staff', 'admin'],
    description: 'Contest transaction prior to delivery',
  },
  {
    from: 'HELD',
    to: 'REFUNDED',
    allowedRoles: ['staff', 'admin', 'system'],
    description: 'Staff issues manual refund to buyer',
  },
  {
    from: 'HELD',
    to: 'EXPIRED',
    allowedRoles: ['staff', 'admin', 'system'],
    description: 'Seller failed to dispatch within 48h window',
  },

  // DELIVERED (24h unboxing + 7-day hardware warranty SLA active)
  {
    from: 'DELIVERED',
    to: 'CONFIRMED',
    allowedRoles: ['buyer', 'staff', 'admin', 'system'],
    description: 'Buyer confirms receipt and hardware inspection passed',
  },
  {
    from: 'DELIVERED',
    to: 'PAYOUT_PENDING',
    allowedRoles: ['buyer', 'staff', 'admin', 'system'],
    description: 'Buyer confirms receipt or 7-day warranty auto-releases to payout queue',
  },
  {
    from: 'DELIVERED',
    to: 'DISPUTED',
    allowedRoles: ['buyer', 'seller', 'staff', 'admin'],
    description: 'Buyer reports defect or discrepancy within inspection window',
  },

  // CONFIRMED
  {
    from: 'CONFIRMED',
    to: 'PAYOUT_PENDING',
    allowedRoles: ['staff', 'admin', 'system'],
    description: 'Staff queues seller payout for Four-Eyes approval',
  },
  {
    from: 'CONFIRMED',
    to: 'RELEASED',
    allowedRoles: ['staff', 'admin', 'system'],
    description: 'Second staff officer executes seller payout and records reference',
  },

  // PAYOUT_PENDING
  {
    from: 'PAYOUT_PENDING',
    to: 'RELEASED',
    allowedRoles: ['staff', 'admin', 'system'],
    description: 'Second staff officer confirms manual QR Ph payout to seller',
  },
  {
    from: 'PAYOUT_PENDING',
    to: 'DISPUTED',
    allowedRoles: ['staff', 'admin', 'buyer', 'seller'],
    description: 'Urgent dispute lodged before payout disbursement',
  },

  // DISPUTED
  {
    from: 'DISPUTED',
    to: 'PAYOUT_PENDING',
    allowedRoles: ['staff', 'admin', 'system'],
    description: 'Staff resolves dispute in seller favor (queued for payout)',
  },
  {
    from: 'DISPUTED',
    to: 'RELEASED',
    allowedRoles: ['staff', 'admin', 'system'],
    description: 'Four-Eyes staff decision releases funds to seller',
  },
  {
    from: 'DISPUTED',
    to: 'REFUNDED',
    allowedRoles: ['staff', 'admin', 'system'],
    description: 'Four-Eyes staff decision issues refund to buyer',
  },

  // EXPIRED
  {
    from: 'EXPIRED',
    to: 'REFUNDED',
    allowedRoles: ['staff', 'admin', 'system'],
    description: 'Auto-refund on expired unfulfilled transaction',
  },
];

export const TERMINAL_STATUSES: readonly DealStatus[] = [
  'RELEASED',
  'REFUNDED',
  'CANCELLED',
];

export function isTerminalStatus(status: DealStatus): boolean {
  return TERMINAL_STATUSES.includes(status);
}

/**
 * Check if a state transition is permitted for a given user role.
 */
export function canTransition(
  from: DealStatus,
  to: DealStatus,
  role: TransitionActorRole,
): boolean {
  return TRANSITIONS.some(
    (t) => t.from === from && t.to === to && t.allowedRoles.includes(role),
  );
}

/**
 * Get all possible next transitions available for a user role.
 */
export function getAvailableTransitions(
  from: DealStatus,
  role: TransitionActorRole,
): TransitionRule[] {
  return TRANSITIONS.filter(
    (t) => t.from === from && t.allowedRoles.includes(role),
  );
}

/**
 * Returns true if a DELIVERED deal has passed its 7-day warranty deadline
 * with no open dispute and is eligible for automatic payout queueing.
 */
export function isAutoReleaseEligible(
  deal: {
    status: DealStatus;
    delivered_at: string | null;
    warranty_ends_at?: string | null;
  },
  hasOpenDispute = false,
  now: Date = new Date(),
): boolean {
  if (deal.status !== 'DELIVERED' || hasOpenDispute) return false;
  const warrantyEndIso =
    deal.warranty_ends_at ||
    (deal.delivered_at
      ? new Date(Date.parse(deal.delivered_at) + 7 * 24 * 60 * 60 * 1000).toISOString()
      : null);
  if (!warrantyEndIso) return false;
  return Date.parse(warrantyEndIso) <= now.getTime();
}

/**
 * Human-friendly SAFU metadata for each of the 13 states.
 */
export const STATUS_META: Record<
  DealStatus,
  {
    label: string;
    description: string;
    badgeVariant: 'success' | 'warning' | 'danger' | 'info' | 'primary';
    isTerminal: boolean;
  }
> = {
  CREATED: {
    label: 'Awaiting Payment',
    description: 'Deal terms created. Buyer must scan QR Ph to deposit funds into SAFU escrow.',
    badgeVariant: 'warning',
    isTerminal: false,
  },
  PAYMENT_SUBMITTED: {
    label: 'Payment Awaiting Verification',
    description: 'Buyer uploaded payment receipt. SAFU Staff Officer A is verifying the deposit.',
    badgeVariant: 'warning',
    isTerminal: false,
  },
  PAYMENT_REJECTED: {
    label: 'Payment Rejected',
    description: 'Staff could not verify payment proof. Buyer must review and resubmit.',
    badgeVariant: 'danger',
    isTerminal: false,
  },
  FUNDED: {
    label: 'Payment In Transit',
    description: 'Payment deposit received and processing into SAFU escrow.',
    badgeVariant: 'warning',
    isTerminal: false,
  },
  HELD: {
    label: 'Protected in SAFU Escrow',
    description: 'Funds verified & locked in SAFU escrow. Seller may safely ship the hardware.',
    badgeVariant: 'success',
    isTerminal: false,
  },
  DELIVERED: {
    label: 'Delivered — Inspection Active',
    description: 'Item delivered. 24h unboxing proof & 7-day hardware warranty SLA active.',
    badgeVariant: 'primary',
    isTerminal: false,
  },
  CONFIRMED: {
    label: 'Receipt Confirmed',
    description: 'Buyer confirmed receipt. Seller payout is queued for Four-Eyes disbursement.',
    badgeVariant: 'info',
    isTerminal: false,
  },
  PAYOUT_PENDING: {
    label: 'Payout Pending (Four-Eyes)',
    description: 'Queued for Staff Officer B approval via QR Ph / InstaPay (SLA: <24h).',
    badgeVariant: 'warning',
    isTerminal: false,
  },
  RELEASED: {
    label: 'Completed & Disbursed',
    description: 'Funds disbursed to seller account. Deal locked and complete.',
    badgeVariant: 'info',
    isTerminal: true,
  },
  DISPUTED: {
    label: 'Under Dispute',
    description: 'Dispute lodged. Escrow funds frozen pending negotiation or Four-Eyes staff review.',
    badgeVariant: 'danger',
    isTerminal: false,
  },
  CANCELLED: {
    label: 'Cancelled',
    description: 'Transaction cancelled prior to fulfillment.',
    badgeVariant: 'info',
    isTerminal: true,
  },
  REFUNDED: {
    label: 'Refunded',
    description: 'Funds returned to buyer bank/e-wallet account.',
    badgeVariant: 'info',
    isTerminal: true,
  },
  EXPIRED: {
    label: 'Expired',
    description: 'Payment or dispatch window exceeded.',
    badgeVariant: 'warning',
    isTerminal: false,
  },
};
