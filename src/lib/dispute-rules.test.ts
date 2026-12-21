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
  DISCOUNT_MAX_PCT,
  DISCOUNT_MIN_PCT,
  RESPONSE_WINDOW_MS,
  REPORT_WINDOW_MS,
  canReportIssue,
  counterRange,
  discountAmount,
  isExpired,
  isValidDiscount,
  priceAfterDiscount,
  responseDeadline,
  returnShippingPayer,
  timeLeftLabel,
  whoseTurn,
} from './dispute-rules';
import {
  acceptOffer,
  counterOffer,
  escalateNegotiation,
  fetchNegotiation,
  openNegotiation,
} from './dispute-negotiation-api';
import { resetDemoStore } from './safu-store';

describe('SAFU discount limits (1%–20%)', () => {
  it('only accepts whole percents from 1 to 20', () => {
    expect(DISCOUNT_MIN_PCT).toBe(1);
    expect(DISCOUNT_MAX_PCT).toBe(20);
    expect(isValidDiscount(DISCOUNT_MIN_PCT)).toBe(true);
    expect(isValidDiscount(10)).toBe(true);
    expect(isValidDiscount(DISCOUNT_MAX_PCT)).toBe(true);
    expect(isValidDiscount(0)).toBe(false);
    expect(isValidDiscount(-5)).toBe(false);
    expect(isValidDiscount(21)).toBe(false);
    expect(isValidDiscount(12.5)).toBe(false);
  });

  it('works in centavos and never loses a centavo', () => {
    expect(discountAmount(1_250_000, 15)).toBe(187_500);
    expect(priceAfterDiscount(1_250_000, 15)).toBe(1_062_500);
    expect(discountAmount(10_001, 15) + priceAfterDiscount(10_001, 15)).toBe(10_001);
  });
});

describe('counter offers', () => {
  it('must be strictly lower than the buyer offer and within 1%–20%', () => {
    expect(counterRange(20)).toEqual({ min: 1, max: 19 });
    expect(counterRange(10)).toEqual({ min: 1, max: 9 });
    expect(counterRange(2)).toEqual({ min: 1, max: 1 });
  });

  it('is impossible when the buyer already asked for the 1% minimum', () => {
    expect(counterRange(1)).toBeNull();
  });
});

describe('time windows (7-day report + 24h response SLA)', () => {
  const delivered = '2026-12-01T00:00:00.000Z';

  it('lets the buyer report within 7 days of delivery', () => {
    const day6 = new Date(Date.parse(delivered) + 6 * 24 * 3600 * 1000);
    expect(canReportIssue({ status: 'DELIVERED', delivered_at: delivered }, day6).allowed).toBe(true);
  });

  it('closes after 7 days', () => {
    const after = new Date(Date.parse(delivered) + REPORT_WINDOW_MS + 1000);
    expect(canReportIssue({ status: 'DELIVERED', delivered_at: delivered }, after)).toEqual({
      allowed: false,
      reason: 'window_closed',
    });
  });

  it('is not available before delivery', () => {
    expect(canReportIssue({ status: 'HELD', delivered_at: null }).allowed).toBe(false);
  });

  it('gives the other side 24 hours to answer', () => {
    const now = new Date('2026-12-03T10:00:00.000Z');
    const by = responseDeadline(now);
    expect(Date.parse(by) - now.getTime()).toBe(RESPONSE_WINDOW_MS);
    expect(isExpired({ status: 'awaiting_seller', respondBy: by }, new Date(Date.parse(by) - 1))).toBe(false);
    expect(isExpired({ status: 'awaiting_seller', respondBy: by }, new Date(Date.parse(by)))).toBe(true);
    expect(isExpired({ status: 'agreed', respondBy: by }, new Date(Date.parse(by) + 1))).toBe(false);
  });

  it('formats the countdown', () => {
    const now = new Date('2026-12-03T10:00:00.000Z');
    expect(timeLeftLabel('2026-12-04T09:10:00.000Z', now)).toBe('23h 10m');
    expect(timeLeftLabel('2026-12-03T10:45:00.000Z', now)).toBe('45m');
    expect(timeLeftLabel('2026-12-03T09:00:00.000Z', now)).toBe('expired');
  });
});

describe('turns and canonical return shipping', () => {
  it('knows whose turn it is', () => {
    expect(whoseTurn({ status: 'awaiting_seller' })).toBe('seller');
    expect(whoseTurn({ status: 'awaiting_buyer' })).toBe('buyer');
    expect(whoseTurn({ status: 'agreed' })).toBeNull();
    expect(whoseTurn({ status: 'escalated' })).toBeNull();
  });

  it('makes the seller pay return shipping for undisclosed defects only, else buyer', () => {
    expect(returnShippingPayer('undisclosed_defect')).toBe('seller');
    expect(returnShippingPayer('not_as_described')).toBe('buyer');
    expect(returnShippingPayer('damaged_in_transit')).toBe('buyer');
    expect(returnShippingPayer('other')).toBe('buyer');
  });
});

describe('negotiation api rules (persisted in safu-store)', () => {
  beforeEach(() => {
    resetDemoStore();
  });

  it('enforces the 7-day post-delivery window when opening a negotiation', async () => {
    const expiredDelivery = new Date(Date.now() - REPORT_WINDOW_MS - 60_000).toISOString();
    await expect(
      openNegotiation({
        dealId: 'deal-expired',
        userId: 'buyer-1',
        issueType: 'undisclosed_defect',
        description: 'Screen has dead pixels that were not mentioned.',
        discountPct: 18,
        deal: { status: 'DELIVERED', delivered_at: expiredDelivery },
      }),
    ).rejects.toThrow(/7-day window/i);
  });

  it('enforces 1 buyer offer + 1 lower seller counter, persistence, and escalation lock', async () => {
    const recentDelivery = new Date(Date.now() - 3600_000).toISOString();
    const opened = await openNegotiation({
      dealId: 'deal-flow',
      userId: 'buyer-1',
      issueType: 'not_as_described',
      description: 'Received the wrong SSD capacity compared to listing.',
      discountPct: 20,
      deal: { status: 'DELIVERED', delivered_at: recentDelivery },
    });
    expect(opened.status).toBe('awaiting_seller');
    expect(opened.offers).toHaveLength(1);

    const loaded = await fetchNegotiation('deal-flow');
    expect(loaded?.id).toBe(opened.id);

    await expect(counterOffer(opened, 20, 'Same')).rejects.toThrow(/1% and 19%/i);

    const countered = await counterOffer(opened, 12, 'Can do 12% off');
    expect(countered.status).toBe('awaiting_buyer');
    expect(countered.offers).toHaveLength(2);

    await expect(counterOffer(countered, 5, 'Second try')).rejects.toThrow(/not your turn/i);

    const agreed = await acceptOffer(countered, 'buyer');
    expect(agreed.status).toBe('agreed');
    expect(agreed.agreedPct).toBe(12);

    const afterAgree = await escalateNegotiation(agreed, 'buyer_requested');
    expect(afterAgree.status).toBe('agreed');
  });
});
