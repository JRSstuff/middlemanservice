/**
 * SAFU Unified Reactive Persistent Store
 *
 * Single source of truth for demo/local-first persistence (`localStorage`) with
 * best-effort Supabase synchronization when configured (`!isDemoMode`).
 *
 * Enforces:
 * - Locked 2.5% integer-centavo service fee math
 * - Four-Eyes compliance (deposit verifier / proposer !== payout / dispute approver)
 * - Duplicate bank reference rejection across all deals
 * - Idempotent deal creation (BUG-03) & immediate dashboard visibility (BUG-04)
 * - Deposit proof immediately queued for Staff Verify Deposits (BUG-02)
 * - Synchronous state persistence across reloads (BUG-06, BUG-07, DEF-03, DEF-04)
 * - Terminal payout lock after RELEASED / REFUNDED / CANCELLED (DEF-06)
 */

import type { Database, DealStatus, ReviewOutcome } from '@/types/database';
import type { DisputeNegotiation } from '@/types/dispute-negotiation';
import { calculateServiceFee } from '@/lib/format';
import { isTerminalStatus } from '@/lib/state-machine';
import { HARDWARE_WARRANTY_MS, UNBOXING_WINDOW_MS } from '@/lib/inspection';
import { isDemoMode, supabase } from '@/lib/supabase';

export type DealRow = Database['public']['Tables']['deals']['Row'];
export type TimelineRow = Database['public']['Tables']['deal_timeline']['Row'];
export type DeliveryProofRow = Database['public']['Tables']['delivery_proofs']['Row'];
export type PaymentRow = Database['public']['Tables']['payments']['Row'];
export type DisputeRow = Database['public']['Tables']['disputes']['Row'];
export type DisputeReviewRow = Database['public']['Tables']['dispute_reviews']['Row'];
export type VideoRow = Database['public']['Tables']['videos']['Row'];
export type ListingRow = Database['public']['Tables']['listings']['Row'];

export interface DealWithParticipants extends DealRow {
  buyer?: { display_name: string; email: string };
  seller?: { display_name: string; email: string };
}

export interface StoredVideoEvidence {
  id: string;
  dealId: string;
  kind: 'seller-video' | 'buyer-inspection' | 'seller_proof' | 'packing' | 'unboxing' | 'return';
  path: string;
  bucket: 'proof-videos';
  mimeType: string;
  sizeBytes: number;
  fingerprintSha256: string;
  code: string | null;
  codeIssuedAt: string | null;
  uploadedBy: string;
  createdAt: string;
  status: 'uploaded' | 'saved_locally';
  localUrl?: string;
}

export interface InspectionClaim {
  id: string;
  dealId: string;
  submittedBy: string;
  checklist: {
    physicalMatch: boolean;
    serialMatch: boolean;
    displayAndPorts: boolean;
    furmarkPassed: boolean;
    crystalDiskPassed: boolean;
    batteryReportPassed: boolean;
  };
  notes: string;
  createdAt: string;
}

export interface SafuListing {
  id: string;
  seller_id: string;
  device_name: string;
  brand: string;
  condition: 'new' | 'like_new' | 'used';
  price_amount: number; // integer centavos
  price_currency: string;
  serial_number: string;
  disclosure: string;
  status: 'active' | 'sold' | 'withdrawn';
  created_at: string;
}

export interface SafuStoreState {
  version: number;
  deals: DealWithParticipants[];
  timelines: Record<string, TimelineRow[]>;
  payments: PaymentRow[];
  paymentIdempotencyKeys: Record<string, string>; // key -> paymentId
  dealIdempotencyKeys: Record<string, string>; // key -> dealId
  deliveryProofs: DeliveryProofRow[];
  listings: SafuListing[];
  videos: StoredVideoEvidence[];
  inspectionClaims: InspectionClaim[];
  disputes: DisputeRow[];
  negotiations: Record<string, DisputeNegotiation>;
  reviews: DisputeReviewRow[];
}

export const SAFU_STORE_KEY = 'SAFU_UNIFIED_STORE_V1';
const STORE_VERSION = 1;

export const SEED_USER_IDS = {
  buyer: '00000000-0000-0000-0000-000000000001',
  seller: '00000000-0000-0000-0000-000000000002',
  staffA: '00000000-0000-0000-0000-000000000003',
  staffB: '00000000-0000-0000-0000-000000000004',
} as const;

const SEED_USER_ID_SET = new Set<string>(Object.values(SEED_USER_IDS));

export function isDemoUserId(userId?: string | null): boolean {
  if (!userId) return true;
  return SEED_USER_ID_SET.has(userId);
}

/**
 * Checks whether a real authenticated Supabase session exists (never true for
 * Demo Personas, preventing unauthenticated 404 REST/RPC console errors).
 */
export async function hasActiveSupabaseSession(): Promise<boolean> {
  if (isDemoMode) return false;
  try {
    const auth = (supabase as { auth?: { getSession?: () => Promise<{ data?: { session?: unknown } }> } }).auth;
    if (typeof auth?.getSession !== 'function') return false;
    const { data } = await auth.getSession();
    return Boolean(data?.session);
  } catch {
    return false;
  }
}

const makeId = (prefix = 'id'): string =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

export function createSeedState(now = Date.now()): SafuStoreState {
  const deal1Id = '11111111-1111-1111-1111-111111111111';
  const deal2Id = '22222222-2222-2222-2222-222222222222';
  const deal3Id = '33333333-3333-3333-3333-333333333333';

  const d1Price = 8_500_000; // ₱85,000.00
  const d1Fee = calculateServiceFee(d1Price); // 212_500 = ₱2,125.00
  const d2Price = 5_200_000; // ₱52,000.00
  const d2Fee = calculateServiceFee(d2Price); // 130_000 = ₱1,300.00
  const d3Price = 3_800_000; // ₱38,000.00
  const d3Fee = calculateServiceFee(d3Price); // 95_000 = ₱950.00

  const deliveredAt2 = new Date(now - 6 * 3600 * 1000).toISOString();
  const unboxBy2 = new Date(Date.parse(deliveredAt2) + UNBOXING_WINDOW_MS).toISOString();
  const warrantyEnds2 = new Date(Date.parse(deliveredAt2) + HARDWARE_WARRANTY_MS).toISOString();

  const deals: DealWithParticipants[] = [
    {
      id: deal1Id,
      listing_id: 'aaaa1111-1111-1111-1111-111111111111',
      buyer_id: SEED_USER_IDS.buyer,
      seller_id: SEED_USER_IDS.seller,
      title: 'MacBook Pro M3 Max 16-inch (Manila → Davao City)',
      description: '36GB unified memory, 1TB SSD, Space Black. Original 140W MagSafe charger and box included. Battery health 97%, 18 cycles.',
      terms: 'Insured LBC Express air cargo Manila to Davao City. Continuous 24h unboxing video required; 7-day hardware warranty SLA applies.',
      status: 'HELD',
      price_amount: d1Price,
      price_currency: 'PHP',
      service_fee_amount: d1Fee,
      insured: true,
      payment_provider_ref: 'SAFU-11111111',
      payment_session_id: 'qrph_seed_001',
      payment_ref: 'QRPH-MNL-DVO-85000',
      payout_ref: null,
      waybill_number: null,
      waybill_uploaded_at: null,
      expires_at: new Date(now + 3 * 24 * 3600 * 1000).toISOString(),
      paid_at: new Date(now - 2 * 3600 * 1000).toISOString(),
      ship_by_at: new Date(now + 46 * 3600 * 1000).toISOString(),
      delivered_at: null,
      received_at: null,
      hardware_warranty_eligible: false,
      unbox_by_at: null,
      warranty_ends_at: null,
      confirmed_at: null,
      buyer_refund_centavos: null,
      seller_release_centavos: null,
      closed_at: null,
      created_at: new Date(now - 4 * 3600 * 1000).toISOString(),
      updated_at: new Date(now - 2 * 3600 * 1000).toISOString(),
      buyer: { display_name: 'Buyer Alex', email: 'buyer@safu.dev' },
      seller: { display_name: 'Seller Maria', email: 'seller@safu.dev' },
    },
    {
      id: deal2Id,
      listing_id: 'bbbb2222-2222-2222-2222-222222222222',
      buyer_id: SEED_USER_IDS.buyer,
      seller_id: SEED_USER_IDS.seller,
      title: 'ASUS ROG Zephyrus G14 (Quezon City → Cagayan de Oro)',
      description: 'Ryzen 9 7940HS, RTX 4060, 16GB RAM, 1TB NVMe. Minor desk scuff on bottom panel disclosed with photos.',
      terms: 'Pass FurMark 10-min thermal test, CrystalDiskInfo SMART check, and Windows Battery Report within 7-day hardware warranty.',
      status: 'DELIVERED',
      price_amount: d2Price,
      price_currency: 'PHP',
      service_fee_amount: d2Fee,
      insured: true,
      payment_provider_ref: 'SAFU-22222222',
      payment_session_id: 'qrph_seed_002',
      payment_ref: 'QRPH-QC-CDO-52000',
      payout_ref: null,
      waybill_number: 'LBC-CDO-7845120',
      waybill_uploaded_at: new Date(now - 48 * 3600 * 1000).toISOString(),
      expires_at: new Date(now + 5 * 24 * 3600 * 1000).toISOString(),
      paid_at: new Date(now - 60 * 3600 * 1000).toISOString(),
      ship_by_at: new Date(now - 12 * 3600 * 1000).toISOString(),
      delivered_at: deliveredAt2,
      received_at: null,
      hardware_warranty_eligible: false,
      unbox_by_at: unboxBy2,
      warranty_ends_at: warrantyEnds2,
      confirmed_at: null,
      buyer_refund_centavos: null,
      seller_release_centavos: null,
      closed_at: null,
      created_at: new Date(now - 72 * 3600 * 1000).toISOString(),
      updated_at: deliveredAt2,
      buyer: { display_name: 'Buyer Alex', email: 'buyer@safu.dev' },
      seller: { display_name: 'Seller Maria', email: 'seller@safu.dev' },
    },
    {
      id: deal3Id,
      listing_id: 'cccc3333-3333-3333-3333-333333333333',
      buyer_id: SEED_USER_IDS.buyer,
      seller_id: SEED_USER_IDS.seller,
      title: 'Lenovo ThinkPad X1 Carbon Gen 11 (Makati → General Santos City)',
      description: 'Core i7-1355U, 16GB LPDDR5, 512GB NVMe, matte FHD+. Clean keyboard, original USB-C 65W adapter included.',
      terms: 'Serial number match via live seller proof video. Buyer verifies SSD health and battery wear within 7 days of delivery.',
      status: 'CREATED',
      price_amount: d3Price,
      price_currency: 'PHP',
      service_fee_amount: d3Fee,
      insured: true,
      payment_provider_ref: 'SAFU-33333333',
      payment_session_id: null,
      payment_ref: null,
      payout_ref: null,
      waybill_number: null,
      waybill_uploaded_at: null,
      expires_at: new Date(now + 72 * 3600 * 1000).toISOString(),
      paid_at: null,
      ship_by_at: null,
      delivered_at: null,
      received_at: null,
      hardware_warranty_eligible: false,
      unbox_by_at: null,
      warranty_ends_at: null,
      confirmed_at: null,
      buyer_refund_centavos: null,
      seller_release_centavos: null,
      closed_at: null,
      created_at: new Date(now - 12 * 3600 * 1000).toISOString(),
      updated_at: new Date(now - 12 * 3600 * 1000).toISOString(),
      buyer: { display_name: 'Buyer Alex', email: 'buyer@safu.dev' },
      seller: { display_name: 'Seller Maria', email: 'seller@safu.dev' },
    },
  ];

  const timelines: Record<string, TimelineRow[]> = {
    [deal1Id]: [
      {
        id: 't-seed-1a',
        deal_id: deal1Id,
        actor_id: SEED_USER_IDS.seller,
        from_status: null,
        to_status: 'CREATED',
        action: 'Deal Created',
        note: 'Manila → Davao City escrow terms established (2.5% fee = ₱2,125.00).',
        created_at: new Date(now - 4 * 3600 * 1000).toISOString(),
      },
      {
        id: 't-seed-1b',
        deal_id: deal1Id,
        actor_id: SEED_USER_IDS.buyer,
        from_status: 'CREATED',
        to_status: 'PAYMENT_SUBMITTED',
        action: 'Buyer Submitted QR Ph Deposit Proof',
        note: 'Reference: QRPH-MNL-DVO-85000 (₱87,125.00)',
        created_at: new Date(now - 3 * 3600 * 1000).toISOString(),
      },
      {
        id: 't-seed-1c',
        deal_id: deal1Id,
        actor_id: SEED_USER_IDS.staffA,
        from_status: 'PAYMENT_SUBMITTED',
        to_status: 'HELD',
        action: 'Staff Officer A Verified Deposit & Protected Funds',
        note: 'Funds verified & locked in SAFU escrow vault. Seller may ship with insured courier.',
        created_at: new Date(now - 2 * 3600 * 1000).toISOString(),
      },
    ],
    [deal2Id]: [
      {
        id: 't-seed-2a',
        deal_id: deal2Id,
        actor_id: SEED_USER_IDS.buyer,
        from_status: null,
        to_status: 'CREATED',
        action: 'Deal Created',
        note: 'Quezon City → Cagayan de Oro escrow deal (2.5% fee = ₱1,300.00).',
        created_at: new Date(now - 72 * 3600 * 1000).toISOString(),
      },
      {
        id: 't-seed-2b',
        deal_id: deal2Id,
        actor_id: SEED_USER_IDS.staffA,
        from_status: 'PAYMENT_SUBMITTED',
        to_status: 'HELD',
        action: 'Staff Officer A Verified Deposit & Protected Funds',
        note: 'Bank Ref: QRPH-QC-CDO-52000 (₱53,300.00)',
        created_at: new Date(now - 60 * 3600 * 1000).toISOString(),
      },
      {
        id: 't-seed-2c',
        deal_id: deal2Id,
        actor_id: SEED_USER_IDS.seller,
        from_status: 'HELD',
        to_status: 'DELIVERED',
        action: 'Item Dispatched & Delivered via LBC Express',
        note: 'Insured air cargo tracking: LBC-CDO-7845120. 24h unboxing & 7-day warranty SLA started.',
        created_at: deliveredAt2,
      },
    ],
    [deal3Id]: [
      {
        id: 't-seed-3a',
        deal_id: deal3Id,
        actor_id: SEED_USER_IDS.buyer,
        from_status: null,
        to_status: 'CREATED',
        action: 'Deal Created',
        note: 'Makati → General Santos City escrow deal awaiting QR Ph deposit (₱38,950.00 total).',
        created_at: new Date(now - 12 * 3600 * 1000).toISOString(),
      },
    ],
  };

  const payments: PaymentRow[] = [
    {
      id: 'pay-seed-001',
      deal_id: deal1Id,
      direction: 'in',
      amount_centavos: d1Price + d1Fee,
      currency: 'PHP',
      reference_number: 'QRPH-MNL-DVO-85000',
      proof_path: null,
      status: 'verified',
      submitted_by: SEED_USER_IDS.buyer,
      reviewed_by: SEED_USER_IDS.staffA,
      second_approver_id: null,
      reviewed_at: new Date(now - 2 * 3600 * 1000).toISOString(),
      reject_reason: null,
      metadata: { route: 'Manila -> Davao City' },
      created_at: new Date(now - 3 * 3600 * 1000).toISOString(),
    },
    {
      id: 'pay-seed-002',
      deal_id: deal2Id,
      direction: 'in',
      amount_centavos: d2Price + d2Fee,
      currency: 'PHP',
      reference_number: 'QRPH-QC-CDO-52000',
      proof_path: null,
      status: 'verified',
      submitted_by: SEED_USER_IDS.buyer,
      reviewed_by: SEED_USER_IDS.staffA,
      second_approver_id: null,
      reviewed_at: new Date(now - 60 * 3600 * 1000).toISOString(),
      reject_reason: null,
      metadata: { route: 'Quezon City -> Cagayan de Oro' },
      created_at: new Date(now - 62 * 3600 * 1000).toISOString(),
    },
  ];

  const deliveryProofs: DeliveryProofRow[] = [
    {
      id: 'dp-seed-002',
      deal_id: deal2Id,
      seller_id: SEED_USER_IDS.seller,
      proof_type: 'tracking_number',
      file_path: null,
      tracking_number: 'LBC-CDO-7845120',
      carrier: 'LBC Express (Insured Air Cargo)',
      notes: 'Double-boxed with anti-static wrap and tamper seal.',
      created_at: deliveredAt2,
    },
  ];

  const listings: SafuListing[] = [
    {
      id: 'aaaa1111-1111-1111-1111-111111111111',
      seller_id: SEED_USER_IDS.seller,
      device_name: 'MacBook Pro M3 Max 16-inch',
      brand: 'Apple',
      condition: 'like_new',
      price_amount: d1Price,
      price_currency: 'PHP',
      serial_number: 'C02M3MAX91PH',
      disclosure: 'Includes original 140W charger and box. Battery 97% (18 cycles). No dents.',
      status: 'sold',
      created_at: new Date(now - 5 * 3600 * 1000).toISOString(),
    },
    {
      id: 'bbbb2222-2222-2222-2222-222222222222',
      seller_id: SEED_USER_IDS.seller,
      device_name: 'ASUS ROG Zephyrus G14',
      brand: 'ASUS',
      condition: 'used',
      price_amount: d2Price,
      price_currency: 'PHP',
      serial_number: 'R9NRG14X4060',
      disclosure: 'Minor hairline scuff on bottom aluminum plate; charger and sleeve included.',
      status: 'sold',
      created_at: new Date(now - 80 * 3600 * 1000).toISOString(),
    },
    {
      id: 'cccc3333-3333-3333-3333-333333333333',
      seller_id: SEED_USER_IDS.seller,
      device_name: 'Lenovo ThinkPad X1 Carbon Gen 11',
      brand: 'Lenovo',
      condition: 'like_new',
      price_amount: d3Price,
      price_currency: 'PHP',
      serial_number: 'PF4X1CG11MNL',
      disclosure: 'Light office use. Original 65W USB-C adapter included. Zero dead pixels.',
      status: 'active',
      created_at: new Date(now - 14 * 3600 * 1000).toISOString(),
    },
  ];

  return {
    version: STORE_VERSION,
    deals,
    timelines,
    payments,
    paymentIdempotencyKeys: {},
    dealIdempotencyKeys: {},
    deliveryProofs,
    listings,
    videos: [],
    inspectionClaims: [],
    disputes: [],
    negotiations: {},
    reviews: [],
  };
}

let memoryState: SafuStoreState | null = null;
const listeners = new Set<() => void>();

function canUseStorage(): boolean {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
}

function loadState(): SafuStoreState {
  if (memoryState) return memoryState;
  if (canUseStorage()) {
    try {
      const raw = window.localStorage.getItem(SAFU_STORE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as SafuStoreState;
        if (parsed && parsed.version === STORE_VERSION && Array.isArray(parsed.deals)) {
          memoryState = parsed;
          return parsed;
        }
      }
    } catch {
      // Corrupt storage: fall back to clean seed
    }
  }
  const seeded = createSeedState();
  memoryState = seeded;
  persistState(seeded);
  return seeded;
}

function persistState(next: SafuStoreState): void {
  memoryState = next;
  if (canUseStorage()) {
    try {
      window.localStorage.setItem(SAFU_STORE_KEY, JSON.stringify(next));
    } catch {
      // Quota or privacy mode
    }
  }
  listeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // Listener errors should not break store writes
    }
  });
}

export function subscribeSafuStore(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getSafuSnapshot(): SafuStoreState {
  return loadState();
}

export function resetDemoStore(): SafuStoreState {
  const seeded = createSeedState();
  persistState(seeded);
  return seeded;
}

// ----------------------------------------------------------------------------
// Deals & Timelines
// ----------------------------------------------------------------------------

export function listDealsFromStore(
  filter?: 'all' | 'active' | 'completed' | 'disputed',
): DealWithParticipants[] {
  const { deals } = loadState();
  if (!filter || filter === 'all') return [...deals];
  if (filter === 'active') {
    return deals.filter((d) =>
      ['CREATED', 'PAYMENT_SUBMITTED', 'PAYMENT_REJECTED', 'FUNDED', 'HELD', 'DELIVERED', 'PAYOUT_PENDING'].includes(d.status),
    );
  }
  if (filter === 'completed') {
    return deals.filter((d) =>
      ['CONFIRMED', 'RELEASED', 'CANCELLED', 'REFUNDED'].includes(d.status),
    );
  }
  if (filter === 'disputed') {
    return deals.filter((d) => d.status === 'DISPUTED');
  }
  return [...deals];
}

export function getDealFromStore(dealId: string): {
  deal: DealWithParticipants;
  timeline: TimelineRow[];
  deliveryProofs: DeliveryProofRow[];
  payments: PaymentRow[];
  videos: StoredVideoEvidence[];
} | null {
  const s = loadState();
  const deal = s.deals.find((d) => d.id === dealId);
  if (!deal) return null;
  return {
    deal,
    timeline: [...(s.timelines[dealId] || [])],
    deliveryProofs: s.deliveryProofs.filter((p) => p.deal_id === dealId),
    payments: s.payments.filter((p) => p.deal_id === dealId),
    videos: s.videos.filter((v) => v.dealId === dealId),
  };
}

export interface CreateDealInput {
  id?: string;
  idempotencyKey?: string;
  listing_id?: string | null;
  buyer_id: string;
  seller_id: string;
  title: string;
  description?: string | null;
  terms: string;
  price_amount: number; // integer centavos
  price_currency?: string;
  insured?: boolean;
  buyer?: { display_name: string; email: string };
  seller?: { display_name: string; email: string };
}

export function createDealInStore(input: CreateDealInput): DealWithParticipants {
  const s = loadState();

  // BUG-03: Idempotency check (explicit key, explicit ID, or duplicate submission within 5s)
  if (input.idempotencyKey && s.dealIdempotencyKeys[input.idempotencyKey]) {
    const existingId = s.dealIdempotencyKeys[input.idempotencyKey];
    const existing = s.deals.find((d) => d.id === existingId);
    if (existing) return existing;
  }
  if (input.id) {
    const existingById = s.deals.find((d) => d.id === input.id);
    if (existingById) return existingById;
  }
  const nowMs = Date.now();
  const recentDup = s.deals.find(
    (d) =>
      d.buyer_id === input.buyer_id &&
      d.seller_id === input.seller_id &&
      d.title.trim().toLowerCase() === input.title.trim().toLowerCase() &&
      d.price_amount === input.price_amount &&
      nowMs - Date.parse(d.created_at) < 5_000,
  );
  if (recentDup) return recentDup;

  const dealId = input.id || makeId('deal');
  const nowIso = new Date(nowMs).toISOString();
  const serviceFee = calculateServiceFee(input.price_amount);

  const newDeal: DealWithParticipants = {
    id: dealId,
    listing_id: input.listing_id ?? null,
    buyer_id: input.buyer_id,
    seller_id: input.seller_id,
    title: input.title.trim(),
    description: input.description ?? null,
    terms: input.terms.trim(),
    status: 'CREATED',
    price_amount: input.price_amount,
    price_currency: input.price_currency || 'PHP',
    service_fee_amount: serviceFee,
    insured: input.insured ?? input.price_amount > 1_000_000,
    payment_provider_ref: `SAFU-${dealId.slice(0, 8).toUpperCase()}`,
    payment_session_id: null,
    payment_ref: null,
    payout_ref: null,
    waybill_number: null,
    waybill_uploaded_at: null,
    expires_at: new Date(nowMs + 72 * 3600 * 1000).toISOString(),
    paid_at: null,
    ship_by_at: null,
    delivered_at: null,
    received_at: null,
    hardware_warranty_eligible: false,
    unbox_by_at: null,
    warranty_ends_at: null,
    confirmed_at: null,
    buyer_refund_centavos: null,
    seller_release_centavos: null,
    closed_at: null,
    created_at: nowIso,
    updated_at: nowIso,
    buyer: input.buyer ?? { display_name: 'Buyer Alex', email: 'buyer@safu.dev' },
    seller: input.seller ?? { display_name: 'Seller Maria', email: 'seller@safu.dev' },
  };

  const timelineEntry: TimelineRow = {
    id: makeId('t'),
    deal_id: dealId,
    actor_id: input.buyer_id,
    from_status: null,
    to_status: 'CREATED',
    action: 'Deal Created',
    note: `Escrow initialized (2.5% fee = ₱${(serviceFee / 100).toFixed(2)}).`,
    created_at: nowIso,
  };

  persistState({
    ...s,
    deals: [newDeal, ...s.deals], // BUG-04: immediate visibility at top of dashboard
    timelines: { ...s.timelines, [dealId]: [timelineEntry] },
    dealIdempotencyKeys: input.idempotencyKey
      ? { ...s.dealIdempotencyKeys, [input.idempotencyKey]: dealId }
      : s.dealIdempotencyKeys,
  });

  if (!isDemoMode && !isDemoUserId(newDeal.buyer_id) && !isDemoUserId(newDeal.seller_id)) {
    void hasActiveSupabaseSession().then((hasSession) => {
      if (!hasSession) return;
      return (supabase.from('deals') as any)
        .insert({
          id: newDeal.id,
          buyer_id: newDeal.buyer_id,
          seller_id: newDeal.seller_id,
          title: newDeal.title,
          description: newDeal.description,
          terms: newDeal.terms,
          status: newDeal.status,
          price_amount: newDeal.price_amount,
          price_currency: newDeal.price_currency,
          service_fee_amount: newDeal.service_fee_amount,
        })
        .then(() => undefined, () => undefined);
    });
  }

  return newDeal;
}

export function transitionDealInStore(params: {
  dealId: string;
  targetStatus: DealStatus;
  action: string;
  actorId?: string | null;
  note?: string | null;
  metadata?: Record<string, any>;
}): DealWithParticipants {
  const s = loadState();
  const idx = s.deals.findIndex((d) => d.id === params.dealId);
  if (idx === -1) throw new Error('Deal not found');

  const current = s.deals[idx];

  // DEF-06: Terminal state / payout lock
  if (isTerminalStatus(current.status)) {
    throw new Error(
      `Deal is already in terminal state ${current.status} and cannot be modified.`,
    );
  }

  // Enforce Four-Eyes if moving to RELEASED with an actorId
  if (params.targetStatus === 'RELEASED' && params.actorId) {
    const verifiedDeposit = s.payments.find(
      (p) => p.deal_id === params.dealId && p.direction === 'in' && p.status === 'verified',
    );
    if (verifiedDeposit?.reviewed_by && verifiedDeposit.reviewed_by === params.actorId) {
      throw new Error(
        'Four-Eyes Compliance Violation: The staff member who verified the buyer deposit cannot approve the payout for the same deal.',
      );
    }
  }

  const nowIso = new Date().toISOString();
  const nowMs = Date.parse(nowIso);
  const meta = params.metadata ?? {};

  const updated: DealWithParticipants = {
    ...current,
    status: params.targetStatus,
    updated_at: nowIso,
    paid_at: params.targetStatus === 'HELD' && !current.paid_at ? nowIso : current.paid_at,
    ship_by_at:
      params.targetStatus === 'HELD' && !current.ship_by_at
        ? new Date(nowMs + 48 * 3600 * 1000).toISOString()
        : current.ship_by_at,
    delivered_at:
      params.targetStatus === 'DELIVERED' && !current.delivered_at
        ? nowIso
        : current.delivered_at,
    unbox_by_at:
      params.targetStatus === 'DELIVERED' && !current.unbox_by_at
        ? new Date(nowMs + UNBOXING_WINDOW_MS).toISOString()
        : current.unbox_by_at,
    warranty_ends_at:
      params.targetStatus === 'DELIVERED' && !current.warranty_ends_at
        ? new Date(nowMs + HARDWARE_WARRANTY_MS).toISOString()
        : current.warranty_ends_at,
    confirmed_at:
      ['CONFIRMED', 'PAYOUT_PENDING'].includes(params.targetStatus) &&
      current.status === 'DELIVERED' &&
      !current.confirmed_at
        ? nowIso
        : current.confirmed_at,
    closed_at: isTerminalStatus(params.targetStatus) ? nowIso : current.closed_at,
    payment_ref: meta.bankReference || meta.referenceNumber || current.payment_ref || null,
    payout_ref: meta.payoutReference || current.payout_ref || null,
    waybill_number: meta.trackingNumber || current.waybill_number || null,
    waybill_uploaded_at:
      meta.trackingNumber && !current.waybill_uploaded_at
        ? nowIso
        : current.waybill_uploaded_at,
    seller_release_centavos:
      params.targetStatus === 'RELEASED'
        ? current.price_amount
        : params.targetStatus === 'REFUNDED'
          ? 0
          : current.seller_release_centavos ?? null,
    buyer_refund_centavos:
      params.targetStatus === 'REFUNDED'
        ? current.price_amount
        : params.targetStatus === 'RELEASED'
          ? 0
          : current.buyer_refund_centavos ?? null,
  };

  const timelineItem: TimelineRow = {
    id: makeId('t'),
    deal_id: params.dealId,
    actor_id: params.actorId ?? null,
    from_status: current.status,
    to_status: params.targetStatus,
    action: params.action,
    note: params.note ?? null,
    created_at: nowIso,
  };

  const nextDeals = [...s.deals];
  nextDeals[idx] = updated;

  const existingProofs = s.deliveryProofs;
  const nextProofs =
    params.targetStatus === 'DELIVERED' && meta.trackingNumber
      ? [
          {
            id: makeId('dp'),
            deal_id: params.dealId,
            seller_id: params.actorId || current.seller_id,
            proof_type: 'tracking_number' as const,
            file_path: meta.filePath || null,
            tracking_number: String(meta.trackingNumber),
            carrier: String(meta.carrier || 'LBC Express'),
            notes: params.note || null,
            created_at: nowIso,
          },
          ...existingProofs,
        ]
      : existingProofs;

  persistState({
    ...s,
    deals: nextDeals,
    timelines: {
      ...s.timelines,
      [params.dealId]: [...(s.timelines[params.dealId] || []), timelineItem],
    },
    deliveryProofs: nextProofs,
  });

  return updated;
}

export function confirmReceiptInStore(params: {
  dealId: string;
  actorId: string;
  note?: string;
}): DealWithParticipants {
  const s = loadState();
  const idx = s.deals.findIndex((d) => d.id === params.dealId);
  if (idx === -1) throw new Error('Deal not found');
  const current = s.deals[idx];
  if (!current.delivered_at) {
    throw new Error('Cannot confirm receipt before the seller marks the item as delivered.');
  }
  const nowIso = new Date().toISOString();
  const nowMs = Date.parse(nowIso);
  const receivedAt = current.received_at || nowIso;

  const updated: DealWithParticipants = {
    ...current,
    received_at: receivedAt,
    hardware_warranty_eligible: true,
    unbox_by_at: current.unbox_by_at || new Date(nowMs + UNBOXING_WINDOW_MS).toISOString(),
    warranty_ends_at: current.warranty_ends_at || new Date(nowMs + HARDWARE_WARRANTY_MS).toISOString(),
    updated_at: nowIso,
  };

  const timelineItem: TimelineRow = {
    id: makeId('t'),
    deal_id: params.dealId,
    actor_id: params.actorId,
    from_status: current.status,
    to_status: current.status,
    action: 'Buyer Confirmed Physical Receipt',
    note: params.note || '24h unboxing & 7-day hardware warranty SLA verified.',
    created_at: nowIso,
  };

  const nextDeals = [...s.deals];
  nextDeals[idx] = updated;

  persistState({
    ...s,
    deals: nextDeals,
    timelines: {
      ...s.timelines,
      [params.dealId]: [...(s.timelines[params.dealId] || []), timelineItem],
    },
  });

  return updated;
}

// ----------------------------------------------------------------------------
// Payments & Deposit Verification Queue (BUG-02, Four-Eyes, Duplicate Refs)
// ----------------------------------------------------------------------------

export function submitPaymentProofInStore(params: {
  dealId: string;
  referenceNumber: string;
  amountCentavos: number;
  proofFilePath?: string;
  submittedBy?: string | null;
  idempotencyKey?: string;
}): PaymentRow {
  const s = loadState();
  const normalizedRef = params.referenceNumber.trim().toUpperCase();
  if (!normalizedRef || normalizedRef.length < 4) {
    throw new Error('Please enter a valid bank / QR Ph reference number (min 4 characters).');
  }

  // Exact idempotency key retry returns existing payment
  if (params.idempotencyKey && s.paymentIdempotencyKeys[params.idempotencyKey]) {
    const existingId = s.paymentIdempotencyKeys[params.idempotencyKey];
    const existing = s.payments.find((p) => p.id === existingId);
    if (existing) return existing;
  }

  // Strict duplicate bank reference rejection across all records
  const duplicate = s.payments.find(
    (p) => p.reference_number.trim().toUpperCase() === normalizedRef,
  );
  if (duplicate) {
    throw new Error(
      `Bank reference number "${normalizedRef}" has already been used in another transaction. Duplicate references are rejected to prevent fraud.`,
    );
  }

  const deal = s.deals.find((d) => d.id === params.dealId);
  if (!deal) throw new Error('Deal not found');
  if (isTerminalStatus(deal.status)) {
    throw new Error(`Deal is already ${deal.status} and cannot accept payment proofs.`);
  }

  const nowIso = new Date().toISOString();
  const payment: PaymentRow = {
    id: makeId('pay'),
    deal_id: params.dealId,
    direction: 'in',
    amount_centavos: params.amountCentavos,
    currency: deal.price_currency || 'PHP',
    reference_number: normalizedRef,
    proof_path: params.proofFilePath ?? null,
    status: 'submitted',
    submitted_by: params.submittedBy ?? deal.buyer_id,
    reviewed_by: null,
    second_approver_id: null,
    reviewed_at: null,
    reject_reason: null,
    metadata: { idempotencyKey: params.idempotencyKey ?? null },
    created_at: nowIso,
  };

  persistState({
    ...s,
    payments: [payment, ...s.payments],
    paymentIdempotencyKeys: params.idempotencyKey
      ? { ...s.paymentIdempotencyKeys, [params.idempotencyKey]: payment.id }
      : s.paymentIdempotencyKeys,
  });

  // Immediately move deal to PAYMENT_SUBMITTED so Staff Verify Deposits shows it (BUG-02)
  if (deal.status === 'CREATED' || deal.status === 'PAYMENT_REJECTED') {
    transitionDealInStore({
      dealId: params.dealId,
      targetStatus: 'PAYMENT_SUBMITTED',
      action: 'Buyer Submitted QR Ph Payment Receipt',
      actorId: params.submittedBy ?? deal.buyer_id,
      note: `Reference: ${normalizedRef} (₱${(params.amountCentavos / 100).toFixed(2)})`,
      metadata: { paymentId: payment.id, referenceNumber: normalizedRef },
    });
  }

  return payment;
}

export function verifyDepositInStore(params: {
  dealId: string;
  staffId: string;
  bankReference: string;
  verifiedAmountCentavos: number;
}): PaymentRow {
  const s = loadState();
  const nowIso = new Date().toISOString();
  const normalizedRef = params.bankReference.trim().toUpperCase();

  let targetIdx = s.payments.findIndex(
    (p) => p.deal_id === params.dealId && p.direction === 'in' && p.status === 'submitted',
  );
  let nextPayments = [...s.payments];

  let payment: PaymentRow;
  if (targetIdx !== -1) {
    payment = {
      ...nextPayments[targetIdx],
      status: 'verified',
      reference_number: normalizedRef || nextPayments[targetIdx].reference_number,
      reviewed_by: params.staffId,
      reviewed_at: nowIso,
    };
    nextPayments[targetIdx] = payment;
  } else {
    payment = {
      id: makeId('pay'),
      deal_id: params.dealId,
      direction: 'in',
      amount_centavos: params.verifiedAmountCentavos,
      currency: 'PHP',
      reference_number: normalizedRef,
      proof_path: null,
      status: 'verified',
      submitted_by: null,
      reviewed_by: params.staffId,
      second_approver_id: null,
      reviewed_at: nowIso,
      reject_reason: null,
      metadata: {},
      created_at: nowIso,
    };
    nextPayments = [payment, ...nextPayments];
  }

  persistState({ ...s, payments: nextPayments });

  transitionDealInStore({
    dealId: params.dealId,
    targetStatus: 'HELD',
    action: 'Staff Verified QR Ph Deposit & Protected Funds',
    actorId: params.staffId,
    note: `Verified by staff #${params.staffId.slice(0, 8)}. Bank Ref: ${payment.reference_number}`,
    metadata: {
      staffId: params.staffId,
      bankReference: payment.reference_number,
      verifiedAmount: params.verifiedAmountCentavos,
    },
  });

  return payment;
}

export function rejectDepositInStore(params: {
  dealId: string;
  staffId: string;
  reason: string;
}): void {
  if (!params.reason || params.reason.trim().length < 5) {
    throw new Error('A specific rejection reason is required (min 5 characters).');
  }
  const s = loadState();
  const nowIso = new Date().toISOString();
  const nextPayments = s.payments.map((p) =>
    p.deal_id === params.dealId && p.direction === 'in' && p.status === 'submitted'
      ? {
          ...p,
          status: 'rejected' as const,
          reviewed_by: params.staffId,
          reviewed_at: nowIso,
          reject_reason: params.reason.trim(),
        }
      : p,
  );
  persistState({ ...s, payments: nextPayments });

  transitionDealInStore({
    dealId: params.dealId,
    targetStatus: 'PAYMENT_REJECTED',
    action: 'Staff Rejected Payment Receipt',
    actorId: params.staffId,
    note: params.reason.trim(),
    metadata: { staffId: params.staffId, reason: params.reason.trim() },
  });
}

export function disbursePayoutInStore(params: {
  dealId: string;
  staffId: string;
  payoutReference: string;
  proofFilePath?: string;
}): PaymentRow {
  const ref = params.payoutReference.trim().toUpperCase();
  if (!ref || ref.length < 4) {
    throw new Error('A valid bank/InstaPay payout reference number is required.');
  }

  const s = loadState();
  const deal = s.deals.find((d) => d.id === params.dealId);
  if (!deal) throw new Error('Deal not found');
  if (isTerminalStatus(deal.status)) {
    throw new Error(
      `Payout locked: deal is already in terminal state ${deal.status}.`,
    );
  }

  // Four-Eyes: deposit verifier cannot approve payout
  const verifiedDeposit = s.payments.find(
    (p) => p.deal_id === params.dealId && p.direction === 'in' && p.status === 'verified',
  );
  if (verifiedDeposit?.reviewed_by && verifiedDeposit.reviewed_by === params.staffId) {
    throw new Error(
      'Four-Eyes Compliance Violation: The staff member who verified the buyer payment cannot approve the payout for the same transaction.',
    );
  }

  // Duplicate reference check
  const dup = s.payments.find((p) => p.reference_number.trim().toUpperCase() === ref);
  if (dup) {
    throw new Error(`Payout reference "${ref}" has already been recorded.`);
  }

  const nowIso = new Date().toISOString();
  const payoutPayment: PaymentRow = {
    id: makeId('pay'),
    deal_id: params.dealId,
    direction: 'out',
    amount_centavos: deal.price_amount, // seller receives 100% of item price
    currency: deal.price_currency || 'PHP',
    reference_number: ref,
    proof_path: params.proofFilePath ?? null,
    status: 'completed',
    submitted_by: params.staffId,
    reviewed_by: params.staffId,
    second_approver_id: null,
    reviewed_at: nowIso,
    reject_reason: null,
    metadata: {},
    created_at: nowIso,
  };

  persistState({ ...s, payments: [payoutPayment, ...s.payments] });

  transitionDealInStore({
    dealId: params.dealId,
    targetStatus: 'RELEASED',
    action: 'Staff Disbursed Seller Payout via InstaPay/QR Ph',
    actorId: params.staffId,
    note: `Disbursed by staff #${params.staffId.slice(0, 8)}. Payout Ref: ${ref}`,
    metadata: { staffId: params.staffId, payoutReference: ref },
  });

  return payoutPayment;
}

export function refundInStore(params: {
  dealId: string;
  staffId: string;
  reason: string;
  refundReference: string;
  proofFilePath?: string;
}): PaymentRow {
  const ref = params.refundReference.trim().toUpperCase();
  if (!ref || ref.length < 4) {
    throw new Error('A valid refund reference number is required.');
  }
  const s = loadState();
  const deal = s.deals.find((d) => d.id === params.dealId);
  if (!deal) throw new Error('Deal not found');
  if (isTerminalStatus(deal.status)) {
    throw new Error(`Deal is already in terminal state ${deal.status}.`);
  }

  const nowIso = new Date().toISOString();
  const refundPayment: PaymentRow = {
    id: makeId('pay'),
    deal_id: params.dealId,
    direction: 'refund',
    amount_centavos: deal.price_amount,
    currency: deal.price_currency || 'PHP',
    reference_number: ref,
    proof_path: params.proofFilePath ?? null,
    status: 'completed',
    submitted_by: params.staffId,
    reviewed_by: params.staffId,
    second_approver_id: null,
    reviewed_at: nowIso,
    reject_reason: params.reason.trim(),
    metadata: {},
    created_at: nowIso,
  };

  persistState({ ...s, payments: [refundPayment, ...s.payments] });

  transitionDealInStore({
    dealId: params.dealId,
    targetStatus: 'REFUNDED',
    action: 'Staff Issued Manual Escrow Refund to Buyer',
    actorId: params.staffId,
    note: `Reason: ${params.reason.trim()}. Ref: ${ref}`,
    metadata: { staffId: params.staffId, refundReference: ref, reason: params.reason.trim() },
  });

  return refundPayment;
}

export function listPendingDepositsFromStore(): Array<{
  payment: PaymentRow;
  deal: DealWithParticipants;
}> {
  const s = loadState();
  return s.payments
    .filter((p) => p.direction === 'in' && p.status === 'submitted')
    .map((payment) => {
      const deal = s.deals.find((d) => d.id === payment.deal_id);
      return deal ? { payment, deal } : null;
    })
    .filter((x): x is { payment: PaymentRow; deal: DealWithParticipants } => x !== null);
}

// ----------------------------------------------------------------------------
// Listings
// ----------------------------------------------------------------------------

export function listListingsFromStore(): SafuListing[] {
  return [...loadState().listings];
}

export function addListingInStore(
  input: Omit<SafuListing, 'id' | 'created_at' | 'status'> & { status?: SafuListing['status'] },
): SafuListing {
  const s = loadState();
  const listing: SafuListing = {
    ...input,
    id: makeId('lst'),
    status: input.status ?? 'active',
    created_at: new Date().toISOString(),
  };
  persistState({ ...s, listings: [listing, ...s.listings] });
  return listing;
}

// ----------------------------------------------------------------------------
// Video Evidence (unified proof-videos bucket)
// ----------------------------------------------------------------------------

export function saveVideoEvidenceInStore(video: StoredVideoEvidence): StoredVideoEvidence {
  const s = loadState();
  // Replay protection: reject duplicate SHA-256 fingerprint
  if (
    video.fingerprintSha256 &&
    s.videos.some((v) => v.fingerprintSha256 === video.fingerprintSha256)
  ) {
    throw new Error('This video file has already been uploaded (duplicate SHA-256 fingerprint).');
  }
  persistState({ ...s, videos: [video, ...s.videos] });
  return video;
}

export function listVideosForDeal(dealId: string): StoredVideoEvidence[] {
  return loadState().videos.filter((v) => v.dealId === dealId);
}

// ----------------------------------------------------------------------------
// Inspection Claims
// ----------------------------------------------------------------------------

export function saveInspectionClaimInStore(
  input: Omit<InspectionClaim, 'id' | 'createdAt'>,
): InspectionClaim {
  const s = loadState();
  const claim: InspectionClaim = {
    ...input,
    id: makeId('insp'),
    createdAt: new Date().toISOString(),
  };
  persistState({ ...s, inspectionClaims: [claim, ...s.inspectionClaims] });
  return claim;
}

export function listInspectionClaimsForDeal(dealId: string): InspectionClaim[] {
  return loadState().inspectionClaims.filter((c) => c.dealId === dealId);
}

// ----------------------------------------------------------------------------
// Disputes & Negotiations (DEF-04 persistent)
// ----------------------------------------------------------------------------

export function getNegotiationFromStore(dealId: string): DisputeNegotiation | null {
  return loadState().negotiations[dealId] ?? null;
}

export function saveNegotiationInStore(negotiation: DisputeNegotiation): DisputeNegotiation {
  const s = loadState();
  const existingDisputeIdx = s.disputes.findIndex((d) => d.deal_id === negotiation.dealId);
  const nowIso = new Date().toISOString();
  const buyerOffer = negotiation.offers.find((o) => o.by === 'buyer');
  const sellerOffer = negotiation.offers.find((o) => o.by === 'seller');

  const disputeRecord: DisputeRow = {
    id: negotiation.disputeId || (existingDisputeIdx !== -1 ? s.disputes[existingDisputeIdx].id : makeId('dsp')),
    deal_id: negotiation.dealId,
    raised_by: negotiation.raisedBy,
    issue_type: negotiation.issueType,
    reason: negotiation.description,
    report_day: 1,
    buyer_offer_bps: buyerOffer ? buyerOffer.discountPct * 100 : null,
    seller_counter_bps: sellerOffer ? sellerOffer.discountPct * 100 : null,
    agreed_bps: negotiation.agreedPct !== null ? negotiation.agreedPct * 100 : null,
    negotiation_status: negotiation.status,
    escalation_reason: negotiation.escalationReason,
    respond_by: negotiation.respondBy,
    status:
      negotiation.status === 'agreed'
        ? 'resolved'
        : negotiation.status === 'escalated'
          ? 'under_review'
          : 'open',
    resolution_notes: null,
    resolved_by: null,
    created_at: negotiation.createdAt || nowIso,
    resolved_at: negotiation.status === 'agreed' ? nowIso : null,
  };

  const nextDisputes =
    existingDisputeIdx !== -1
      ? s.disputes.map((d, i) => (i === existingDisputeIdx ? disputeRecord : d))
      : [disputeRecord, ...s.disputes];

  const syncedNeg: DisputeNegotiation = { ...negotiation, disputeId: disputeRecord.id };

  persistState({
    ...s,
    disputes: nextDisputes,
    negotiations: { ...s.negotiations, [negotiation.dealId]: syncedNeg },
  });

  return syncedNeg;
}

export function listDisputesFromStore(): DisputeRow[] {
  return [...loadState().disputes];
}

// ----------------------------------------------------------------------------
// Four-Eyes Dispute Reviews
// ----------------------------------------------------------------------------

export function proposeFourEyesReviewInStore(params: {
  disputeId: string;
  staffId: string;
  outcome: ReviewOutcome;
  discountBps?: number | null;
  minorCosmetic?: boolean;
  notes?: string | null;
}): DisputeReviewRow {
  const s = loadState();
  const existingOpen = s.reviews.find(
    (r) => r.dispute_id === params.disputeId && r.approval_decision === null,
  );
  if (existingOpen) {
    throw new Error('This dispute already has an open Four-Eyes review proposal.');
  }
  const review: DisputeReviewRow = {
    id: makeId('rev'),
    dispute_id: params.disputeId,
    proposed_by: params.staffId,
    proposed_outcome: params.outcome,
    proposed_discount_bps: params.outcome === 'discount' ? (params.discountBps ?? null) : null,
    proposed_minor_cosmetic: Boolean(params.minorCosmetic),
    proposed_notes: params.notes ?? null,
    proposed_at: new Date().toISOString(),
    approved_by: null,
    approval_decision: null,
    approved_at: null,
    approval_notes: null,
    applied_at: null,
  };
  persistState({ ...s, reviews: [review, ...s.reviews] });
  return review;
}

export function approveFourEyesReviewInStore(params: {
  reviewId: string;
  staffId: string;
  approve: boolean;
  notes?: string | null;
}): DisputeReviewRow {
  const s = loadState();
  const idx = s.reviews.findIndex((r) => r.id === params.reviewId);
  if (idx === -1) throw new Error('Review proposal not found.');

  const current = s.reviews[idx];
  if (current.approval_decision !== null) {
    throw new Error('This review has already been decided.');
  }
  if (current.proposed_by === params.staffId) {
    throw new Error(
      'Four-Eyes Compliance Violation: You prepared this proposal, so a DIFFERENT staff officer must approve or reject it.',
    );
  }

  const updated: DisputeReviewRow = {
    ...current,
    approved_by: params.staffId,
    approval_decision: params.approve ? 'approved' : 'rejected',
    approved_at: new Date().toISOString(),
    approval_notes: params.notes ?? null,
    applied_at: params.approve ? new Date().toISOString() : null,
  };
  const nextReviews = [...s.reviews];
  nextReviews[idx] = updated;
  persistState({ ...s, reviews: nextReviews });
  return updated;
}

export function listFourEyesReviewsFromStore(): DisputeReviewRow[] {
  return [...loadState().reviews];
}
