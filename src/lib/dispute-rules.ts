/**
 * Dispute negotiation rules (from the Week 2 review).
 *
 * Everything the UI needs to know about the rules lives here, so when the
 * Research Paper changes a number you only edit this file. The database should
 * enforce the same limits (see docs/proposals/dispute-negotiation.sql).
 *
 * ASSUMPTIONS to confirm with Lanz / the Research Paper:
 *  - The 15-20% cap is the discount the buyer asks for, as a percent of the deal price.
 *  - The 7-day window is how long after delivery the buyer can report an issue.
 *  - The 24-hour window is how long the other side has to answer an offer.
 */

import type {
  DisputeNegotiation,
  DisputeOffer,
  IssueType,
  NegotiationParty,
} from '@/types/dispute-negotiation';

export const HOUR_MS = 60 * 60 * 1000;

/** Lowest and highest discount anyone can offer, in whole percent. */
export const DISCOUNT_MIN_PCT = 15;
export const DISCOUNT_MAX_PCT = 20;

/** How long after delivery the buyer can report an issue. */
export const REPORT_WINDOW_MS = 7 * 24 * HOUR_MS;

/** How long the other side has to answer an offer. */
export const RESPONSE_WINDOW_MS = 24 * HOUR_MS;

/** One buyer offer plus one seller counter. */
export const MAX_OFFERS = 2;

export const ISSUE_TYPE_LABELS: Record<IssueType, string> = {
  undisclosed_defect: 'Defect that was not disclosed',
  not_as_described: 'Not as described',
  damaged_in_transit: 'Damaged in transit',
  other: 'Other',
};

/* -------------------------------------------------------------------------- */
/*                               Price helpers                                */
/* -------------------------------------------------------------------------- */

/** Discount in minor units (centavos), rounded to a whole centavo. */
export function discountAmount(priceMinor: number, pct: number): number {
  return Math.round((priceMinor * pct) / 100);
}

/** What the buyer ends up paying after the discount. */
export function priceAfterDiscount(priceMinor: number, pct: number): number {
  return priceMinor - discountAmount(priceMinor, pct);
}

export function isValidDiscount(pct: number): boolean {
  return (
    Number.isInteger(pct) && pct >= DISCOUNT_MIN_PCT && pct <= DISCOUNT_MAX_PCT
  );
}

/* -------------------------------------------------------------------------- */
/*                                  Windows                                   */
/* -------------------------------------------------------------------------- */

export type ReportCheck =
  | { allowed: true; closesAt: Date }
  | { allowed: false; reason: 'not_delivered' | 'window_closed' };

/** Can the buyer still report an issue on this deal? */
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

/** "23h 10m", "45m" or "expired". */
export function timeLeftLabel(respondBy: string, now: Date = new Date()): string {
  const ms = new Date(respondBy).getTime() - now.getTime();
  if (ms <= 0) return 'expired';
  const totalMin = Math.floor(ms / 60000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

/* -------------------------------------------------------------------------- */
/*                               Turn-taking                                  */
/* -------------------------------------------------------------------------- */

export function lastOffer(negotiation: Pick<DisputeNegotiation, 'offers'>): DisputeOffer | null {
  return negotiation.offers[negotiation.offers.length - 1] ?? null;
}

/** Whose turn it is, or null if the negotiation is finished. */
export function whoseTurn(
  negotiation: Pick<DisputeNegotiation, 'status'>,
): NegotiationParty | null {
  if (negotiation.status === 'awaiting_seller') return 'seller';
  if (negotiation.status === 'awaiting_buyer') return 'buyer';
  return null;
}

/**
 * The range a seller can counter in. A counter must be lower than the buyer's
 * offer, so if the buyer asked for the minimum there is nothing lower to offer:
 * the seller can only accept or send the case to staff.
 */
export function counterRange(
  buyerOfferPct: number,
): { min: number; max: number } | null {
  const max = Math.min(buyerOfferPct - 1, DISCOUNT_MAX_PCT);
  if (max < DISCOUNT_MIN_PCT) return null;
  return { min: DISCOUNT_MIN_PCT, max };
}

/* -------------------------------------------------------------------------- */
/*                              Return shipping                               */
/* -------------------------------------------------------------------------- */

/**
 * Who pays to ship the item back if the case ends in a return.
 * Per the review the seller pays when the defect was not disclosed. For other
 * issues staff decide, so we return 'staff' instead of guessing.
 */
export function returnShippingPayer(issue: IssueType): 'seller' | 'staff' {
  return issue === 'undisclosed_defect' ? 'seller' : 'staff';
}
