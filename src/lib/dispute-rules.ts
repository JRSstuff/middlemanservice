import {
  calculatePercentageDiscount,
  determineReturnShippingPayer,
} from '@/lib/format';
import type {
  DisputeNegotiation,
  DisputeOffer,
  IssueType,
  NegotiationParty,
} from '@/types/dispute-negotiation';

export const HOUR_MS = 60 * 60 * 1000;

/** SAFU partial discount negotiation bounds: 1% to 20% integer percentages. */
export const DISCOUNT_MIN_PCT = 1;
export const DISCOUNT_MAX_PCT = 20;

export const REPORT_WINDOW_MS = 7 * 24 * HOUR_MS;
export const RESPONSE_WINDOW_MS = 24 * HOUR_MS;
export const MAX_OFFERS = 2;

export const ISSUE_TYPE_LABELS: Record<IssueType, string> = {
  undisclosed_defect: 'Defect that was not disclosed',
  not_as_described: 'Not as described',
  damaged_in_transit: 'Damaged in transit',
  other: 'Other',
};

export function discountAmount(priceMinor: number, pct: number): number {
  if (!Number.isInteger(pct) || pct < 0 || pct > 100) {
    throw new RangeError('Discount percentage must be a whole integer between 0 and 100.');
  }
  return calculatePercentageDiscount(priceMinor, pct / 100);
}

export function priceAfterDiscount(priceMinor: number, pct: number): number {
  return priceMinor - discountAmount(priceMinor, pct);
}

export function isValidDiscount(pct: number): boolean {
  return (
    Number.isInteger(pct) && pct >= DISCOUNT_MIN_PCT && pct <= DISCOUNT_MAX_PCT
  );
}

export type ReportCheck =
  | { allowed: true; closesAt: Date }
  | { allowed: false; reason: 'not_delivered' | 'window_closed' };

export function canReportIssue(
  deal: { status: string; delivered_at: string | null },
  now: Date = new Date(),
): ReportCheck {
  if (deal.status !== 'DELIVERED' || !deal.delivered_at) {
    return { allowed: false, reason: 'not_delivered' };
  }
  const closesAt = new Date(
    new Date(deal.delivered_at).getTime() + REPORT_WINDOW_MS,
  );
  if (now.getTime() > closesAt.getTime()) {
    return { allowed: false, reason: 'window_closed' };
  }
  return { allowed: true, closesAt };
}

export function responseDeadline(from: Date = new Date()): string {
  return new Date(from.getTime() + RESPONSE_WINDOW_MS).toISOString();
}

export function isExpired(
  negotiation: Pick<DisputeNegotiation, 'respondBy' | 'status'>,
  now: Date = new Date(),
): boolean {
  if (!negotiation.respondBy) return false;
  if (negotiation.status !== 'awaiting_seller' && negotiation.status !== 'awaiting_buyer') {
    return false;
  }
  return new Date(negotiation.respondBy).getTime() <= now.getTime();
}

export function timeLeftLabel(respondBy: string, now: Date = new Date()): string {
  const ms = new Date(respondBy).getTime() - now.getTime();
  if (ms <= 0) return 'expired';
  const totalMin = Math.floor(ms / 60_000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

export function lastOffer(negotiation: Pick<DisputeNegotiation, 'offers'>): DisputeOffer | null {
  return negotiation.offers[negotiation.offers.length - 1] ?? null;
}

export function whoseTurn(
  negotiation: Pick<DisputeNegotiation, 'status'>,
): NegotiationParty | null {
  if (negotiation.status === 'awaiting_seller') return 'seller';
  if (negotiation.status === 'awaiting_buyer') return 'buyer';
  return null;
}

export function counterRange(
  buyerOfferPct: number,
): { min: number; max: number } | null {
  const max = Math.min(buyerOfferPct - 1, DISCOUNT_MAX_PCT);
  if (max < DISCOUNT_MIN_PCT) return null;
  return { min: DISCOUNT_MIN_PCT, max };
}

/**
 * Canonical return shipping payer helper:
 * `undisclosed_defect` => `'seller'`, otherwise `'buyer'`.
 */
export function returnShippingPayer(issue: IssueType): 'seller' | 'buyer' {
  return determineReturnShippingPayer(issue);
}
