import {
  DISCOUNT_MAX_PCT,
  DISCOUNT_MIN_PCT,
  canReportIssue,
  counterRange,
  isExpired,
  isValidDiscount,
  lastOffer,
  responseDeadline,
  whoseTurn,
} from '@/lib/dispute-rules';
import {
  getNegotiationFromStore,
  saveNegotiationInStore,
} from '@/lib/safu-store';
import type {
  DisputeNegotiation,
  DisputeOffer,
  EscalationReason,
  IssueType,
  NegotiationParty,
} from '@/types/dispute-negotiation';

const newId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `neg-${Date.now()}-${Math.random().toString(36).slice(2)}`;

export async function fetchNegotiation(dealId: string): Promise<DisputeNegotiation | null> {
  return getNegotiationFromStore(dealId);
}

export interface OpenInput {
  dealId: string;
  userId: string;
  issueType: IssueType;
  description: string;
  discountPct: number;
  deal?: { status: string; delivered_at: string | null };
}

export async function openNegotiation(input: OpenInput): Promise<DisputeNegotiation> {
  if (input.deal) {
    const check = canReportIssue(input.deal);
    if (!check.allowed) {
      throw new Error(
        check.reason === 'window_closed'
          ? 'The 7-day window to report an issue after delivery has closed.'
          : 'You can report an issue once the item is marked as delivered.',
      );
    }
  }
  const description = input.description.trim();
  if (description.length < 10) {
    throw new Error('Describe the issue in at least 10 characters.');
  }
  if (!isValidDiscount(input.discountPct)) {
    throw new Error(`Offer a discount between ${DISCOUNT_MIN_PCT}% and ${DISCOUNT_MAX_PCT}%.`);
  }
  const now = new Date().toISOString();
  const negotiation: DisputeNegotiation = {
    id: newId(),
    dealId: input.dealId,
    disputeId: null,
    raisedBy: input.userId,
    issueType: input.issueType,
    description,
    status: 'awaiting_seller',
    offers: [
      {
        id: newId(),
        by: 'buyer',
        discountPct: input.discountPct,
        note: null,
        createdAt: now,
      },
    ],
    respondBy: responseDeadline(),
    agreedPct: null,
    escalationReason: null,
    createdAt: now,
  };
  return saveNegotiationInStore(negotiation);
}

function save(
  n: DisputeNegotiation,
  patch: Partial<
    Pick<DisputeNegotiation, 'status' | 'respondBy' | 'agreedPct' | 'escalationReason'>
  >,
  newOffer?: Omit<DisputeOffer, 'id' | 'createdAt'>,
): DisputeNegotiation {
  const offers = newOffer
    ? [...n.offers, { id: newId(), createdAt: new Date().toISOString(), ...newOffer }]
    : n.offers;
  const next: DisputeNegotiation = { ...n, ...patch, offers };
  return saveNegotiationInStore(next);
}

function assertTurn(n: DisputeNegotiation, role: NegotiationParty) {
  if (whoseTurn(n) !== role) throw new Error('It is not your turn to respond.');
  if (isExpired(n)) {
    throw new Error('The 24-hour response window has ended. This case goes to staff.');
  }
}

export async function acceptOffer(n: DisputeNegotiation, role: NegotiationParty) {
  assertTurn(n, role);
  const offer = lastOffer(n);
  if (!offer) throw new Error('There is no offer to accept.');
  return save(n, { status: 'agreed', agreedPct: offer.discountPct, respondBy: null });
}

export async function counterOffer(
  n: DisputeNegotiation,
  discountPct: number,
  note: string,
) {
  assertTurn(n, 'seller');
  if (n.offers.length >= 2) throw new Error('Only one counter offer is allowed.');
  const buyerOffer = lastOffer(n);
  const range = buyerOffer ? counterRange(buyerOffer.discountPct) : null;
  if (!range) {
    throw new Error(
      'The buyer asked for the lowest discount. Accept it or send the case to staff.',
    );
  }
  if (
    !Number.isInteger(discountPct) ||
    discountPct < range.min ||
    discountPct > range.max
  ) {
    throw new Error(`Counter with a discount between ${range.min}% and ${range.max}%.`);
  }
  return save(
    n,
    { status: 'awaiting_buyer', respondBy: responseDeadline() },
    { by: 'seller', discountPct, note: note.trim() ? note.trim().slice(0, 200) : null },
  );
}

export async function escalateNegotiation(
  n: DisputeNegotiation,
  reason: EscalationReason,
) {
  if (n.status === 'agreed' || n.status === 'escalated') return n;
  return save(n, { status: 'escalated', escalationReason: reason, respondBy: null });
}
