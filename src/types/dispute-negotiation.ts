export type NegotiationParty = 'buyer' | 'seller';

export type IssueType =
  | 'undisclosed_defect'
  | 'not_as_described'
  | 'damaged_in_transit'
  | 'other';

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
  discountPct: number;
  note: string | null;
  createdAt: string;
}

export interface DisputeNegotiation {
  id: string;
  dealId: string;
  disputeId: string | null;
  raisedBy: string;
  issueType: IssueType;
  description: string;
  status: NegotiationStatus;
  offers: DisputeOffer[];
  respondBy: string | null;
  agreedPct: number | null;
  escalationReason: EscalationReason | null;
  createdAt: string;
}
