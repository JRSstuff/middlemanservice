// Shared SAFU types for Makkin's modules. They mirror the database enums in
// lanz/sql/20261121000100_safu_core_schema.sql. Keep the two in sync.

export type Role = 'buyer' | 'seller' | 'staff';

export type DealStatus =
  | 'AWAITING_FUNDING' | 'ESCROW_HELD' | 'PROOF_VERIFIED' | 'SHIPPED' | 'DELIVERED' | 'WARRANTY'
  | 'NEGOTIATION' | 'STAFF_ARBITRATION' | 'RETURN_IN_TRANSIT' | 'RETURN_INSPECTION'
  | 'RELEASED' | 'REFUNDED' | 'SETTLED' | 'CANCELLED';

export type VideoKind = 'seller_proof' | 'packing' | 'unboxing' | 'return';

export type DisputeStatus = 'negotiating' | 'awaiting_staff' | 'resolved';

/** Settings row (public.safu_settings). Basis points: 100 bps = 1%. */
export interface Settings {
  discountCapBps: number;      // 1500 to 2000 (15% to 20%)
  minorCreditCapBps: number;   // team assumption, default 500
}

/** Concept Paper constants. Money is integer centavos everywhere. */
export const SAFU = {
  PROOF_CODE_LENGTH: 4,
  PROOF_CODE_WINDOW_MS: 15 * 60 * 1000,        // code expires 15 minutes after issue
  RETENTION_DAYS: 90,
  RESTOCKING_FEE_BPS: 500,                      // 5%
  INSURANCE_THRESHOLD_CENTAVOS: 1_000_000,      // PHP 10,000; insurance mandatory ABOVE this
} as const;
