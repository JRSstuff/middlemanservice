import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('./supabase', () => ({
  isDemoMode: true,
  supabase: {
    from: vi.fn(),
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
    },
    storage: {
      from: vi.fn(() => ({
        upload: vi.fn().mockResolvedValue({ error: null }),
      })),
    },
  },
}));

import {
  SEED_USER_IDS,
  confirmReceiptInStore,
  createDealInStore,
  disbursePayoutInStore,
  getDealFromStore,
  listDealsFromStore,
  listDisputesFromStore,
  listPendingDepositsFromStore,
  resetDemoStore,
  saveNegotiationInStore,
  submitPaymentProofInStore,
  transitionDealInStore,
  verifyDepositInStore,
} from './safu-store';

describe('SAFU Unified Persistent Store Lifecycle', () => {
  beforeEach(() => {
    resetDemoStore();
  });

  it('creates a deal without duplicates (idempotency + BUG-03) and shows it immediately (BUG-04)', () => {
    const deal1 = createDealInStore({
      idempotencyKey: 'create-key-01',
      buyer_id: SEED_USER_IDS.buyer,
      seller_id: SEED_USER_IDS.seller,
      title: 'Dell XPS 15 9530 (Manila → Iloilo)',
      terms: '24h unboxing proof and 7-day hardware warranty',
      price_amount: 6_000_000, // ₱60,000.00
    });
    expect(deal1.service_fee_amount).toBe(150_000); // exact 2.5% = ₱1,500.00
    expect(deal1.payment_provider_ref).toMatch(/^SAFU-[A-Z0-9]{8}$/);

    // Same idempotency key returns identical deal, no duplicate created
    const dupByKey = createDealInStore({
      idempotencyKey: 'create-key-01',
      buyer_id: SEED_USER_IDS.buyer,
      seller_id: SEED_USER_IDS.seller,
      title: 'Dell XPS 15 9530 (Manila → Iloilo)',
      terms: '24h unboxing proof and 7-day hardware warranty',
      price_amount: 6_000_000,
    });
    expect(dupByKey.id).toBe(deal1.id);

    // Same payload submitted twice quickly (double-click) returns identical deal
    const dupByTime = createDealInStore({
      buyer_id: SEED_USER_IDS.buyer,
      seller_id: SEED_USER_IDS.seller,
      title: 'Dell XPS 15 9530 (Manila → Iloilo)',
      terms: '24h unboxing proof and 7-day hardware warranty',
      price_amount: 6_000_000,
    });
    expect(dupByTime.id).toBe(deal1.id);

    const allDeals = listDealsFromStore('all');
    expect(allDeals[0].id).toBe(deal1.id);
    expect(allDeals.filter((d) => d.id === deal1.id)).toHaveLength(1);
  });

  it('runs the full escrow lifecycle with deposit queue, Four-Eyes, receipt window, and payout lock', () => {
    const deal = createDealInStore({
      buyer_id: SEED_USER_IDS.buyer,
      seller_id: SEED_USER_IDS.seller,
      title: 'Acer Swift Go 14 (Manila → Zamboanga)',
      terms: 'Pass CrystalDiskInfo and Battery Report within 7 days',
      price_amount: 4_000_000, // ₱40,000.00 + ₱1,000.00 fee = ₱41,000.00
    });

    // Submit payment proof -> immediately queued in Verify Deposits (BUG-02)
    submitPaymentProofInStore({
      dealId: deal.id,
      referenceNumber: 'QRPH-ZAM-40000',
      amountCentavos: 4_100_000,
      submittedBy: SEED_USER_IDS.buyer,
      idempotencyKey: 'pay-zam-1',
    });

    const pendingQueue = listPendingDepositsFromStore();
    expect(pendingQueue.some((entry) => entry.deal.id === deal.id)).toBe(true);
    expect(getDealFromStore(deal.id)?.deal.status).toBe('PAYMENT_SUBMITTED');

    // Staff Officer A verifies deposit -> HELD
    verifyDepositInStore({
      dealId: deal.id,
      staffId: SEED_USER_IDS.staffA,
      bankReference: 'QRPH-ZAM-40000',
      verifiedAmountCentavos: 4_100_000,
    });
    expect(getDealFromStore(deal.id)?.deal.status).toBe('HELD');
    expect(listPendingDepositsFromStore().some((e) => e.deal.id === deal.id)).toBe(false);

    // Seller delivers -> starts 24h unboxing & 7-day warranty SLA
    transitionDealInStore({
      dealId: deal.id,
      targetStatus: 'DELIVERED',
      action: 'Marked as Delivered',
      actorId: SEED_USER_IDS.seller,
      metadata: { trackingNumber: 'LBC-ZAM-102938', carrier: 'LBC Express' },
    });
    const delivered = getDealFromStore(deal.id)!.deal;
    expect(delivered.status).toBe('DELIVERED');
    expect(delivered.unbox_by_at).toBeTruthy();
    expect(delivered.warranty_ends_at).toBeTruthy();

    // Buyer confirms physical receipt -> sets received_at & hardware_warranty_eligible
    const receipted = confirmReceiptInStore({
      dealId: deal.id,
      actorId: SEED_USER_IDS.buyer,
    });
    expect(receipted.received_at).toBeTruthy();
    expect(receipted.hardware_warranty_eligible).toBe(true);

    // Move to PAYOUT_PENDING
    transitionDealInStore({
      dealId: deal.id,
      targetStatus: 'PAYOUT_PENDING',
      action: 'Buyer Approved Payout',
      actorId: SEED_USER_IDS.buyer,
    });

    // Four-Eyes: Staff Officer A cannot approve payout after verifying deposit
    expect(() =>
      disbursePayoutInStore({
        dealId: deal.id,
        staffId: SEED_USER_IDS.staffA,
        payoutReference: 'INSTAPAY-ZAM-OUT1',
      }),
    ).toThrow(/Four-Eyes/i);

    // Staff Officer B succeeds -> RELEASED
    const payout = disbursePayoutInStore({
      dealId: deal.id,
      staffId: SEED_USER_IDS.staffB,
      payoutReference: 'INSTAPAY-ZAM-OUT2',
    });
    expect(payout.amount_centavos).toBe(4_000_000); // seller receives 100% of item price
    expect(getDealFromStore(deal.id)?.deal.status).toBe('RELEASED');

    // Payout is locked after RELEASED (DEF-06)
    expect(() =>
      disbursePayoutInStore({
        dealId: deal.id,
        staffId: SEED_USER_IDS.staffB,
        payoutReference: 'INSTAPAY-ZAM-OUT3',
      }),
    ).toThrow(/locked|terminal/i);
  });

  it('persists disputes and surfaces them in the disputed filter (DEF-04)', () => {
    const dealId = '22222222-2222-2222-2222-222222222222';
    transitionDealInStore({
      dealId,
      targetStatus: 'DISPUTED',
      action: 'Buyer Reported Issue',
      actorId: SEED_USER_IDS.buyer,
      note: 'Dead pixel cluster found during inspection',
    });

    saveNegotiationInStore({
      id: 'neg-def04',
      dealId,
      disputeId: null,
      raisedBy: SEED_USER_IDS.buyer,
      issueType: 'undisclosed_defect',
      description: 'Dead pixel cluster found in top-right quadrant of display.',
      status: 'awaiting_seller',
      offers: [
        {
          id: 'off-1',
          by: 'buyer',
          discountPct: 10,
          note: null,
          createdAt: new Date().toISOString(),
        },
      ],
      respondBy: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
      agreedPct: null,
      escalationReason: null,
      createdAt: new Date().toISOString(),
    });

    const disputedDeals = listDealsFromStore('disputed');
    expect(disputedDeals.some((d) => d.id === dealId)).toBe(true);
    expect(listDisputesFromStore().some((d) => d.deal_id === dealId)).toBe(true);
  });
});
