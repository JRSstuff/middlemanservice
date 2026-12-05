/**
 * Types for the buyer/seller price negotiation that happens before a dispute
 * goes to SafeSwap staff.
 *
 * Money is always in minor units (centavos), like the rest of the app.
 */

export type NegotiationParty = 'buyer' | 'seller';

/** What the buyer says is wrong with the item. */
export type IssueType =
  | 'undisclosed_defect'
  | 'not_as_described'
  | 'damaged_in_transit'
  | 'other';

/**
 * awaiting_seller : buyer made an offer, seller must accept or counter
 * awaiting_buyer  : seller countered, buyer must accept or go to staff
 * agreed          : someone accepted an offer
 * escalated       : sent to SafeSwap staff (manual, declined, or timed out)
 */
export type NegotiationStatus =
  | 'awaiting_seller'
  | 'awaiting_buyer'
  | 'agreed'
  | 'escalated';

export type EscalationReason =
  | 'buyer_requested'
  | 'seller_requested'
  | 'seller_no_counter_possible'
  | 'response_timeout';

export interface DisputeOffer {
  id: string;
  by: NegotiationParty;
  /** Whole percent of the deal price, within the allowed range. */
  discountPct: number;
  note: string | null;
  createdAt: string;
}

export interface DisputeNegotiation {
  id: string;
  dealId: string;
  /** Link to the row in the existing `disputes` table, once it exists. */
  disputeId: string | null;
  raisedBy: string;
  issueType: IssueType;
  description: string;
  status: NegotiationStatus;
  /** At most one buyer offer followed by at most one seller counter. */
  offers: DisputeOffer[];
  /** When the party whose turn it is must answer. Null once finished. */
  respondBy: string | null;
  /** Set when status is 'agreed'. */
  agreedPct: number | null;
  escalationReason: EscalationReason | null;
  createdAt: string;
}
