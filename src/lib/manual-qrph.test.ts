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

import { manualQrphProvider, generateQrPhSvg } from './manual-qrph-provider';
import { resetDemoStore } from './safu-store';
import { canTransition, getAvailableTransitions, STATUS_META } from './state-machine';

describe('SAFU Manual QR Ph Payment Provider', () => {
  beforeEach(() => {
    resetDemoStore();
  });

  it('generates high-contrast SAFU QR Ph SVG with exact amount and reference code', () => {
    const svg = generateQrPhSvg('87,125.00', 'SAFU-11111111');
    expect(svg).toContain('data:image/svg+xml');
    const decoded = decodeURIComponent(svg);
    expect(decoded).toContain('SAFU QR Ph Escrow');
    expect(decoded).toContain('87,125.00');
    expect(decoded).toContain('SAFU-11111111');
    expect(decoded).toContain('GCash, Maya, BDO, BPI, UnionBank');
  });

  it('creates payment instructions with SAFU-XXXXXXXX prefix and exact 2.5% centavo fee', async () => {
    // Seed Deal 1: MacBook Pro M3 Max = ₱85,000.00 (8,500,000) + 2.5% fee (212,500) = ₱87,125.00 (8,712,500)
    const instructions = await manualQrphProvider.createPaymentInstructions(
      '11111111-1111-1111-1111-111111111111',
    );
    expect(instructions.amountCentavos).toBe(8_712_500);
    expect(instructions.currency).toBe('PHP');
    expect(instructions.referenceCode).toMatch(/^SAFU-[A-Z0-9]{8}$/);
    expect(instructions.referenceCode).toBe('SAFU-11111111');
    expect(instructions.accountName).toContain('SAFU');
  });

  it('creates seller payout instructions for ASUS ROG Zephyrus G14 seed deal (₱52,000.00)', async () => {
    // Seed Deal 2: ASUS ROG Zephyrus G14 = ₱52,000.00 (5,200,000 centavos) — seller receives 100% of price
    const payout = await manualQrphProvider.createPayoutInstructions(
      '22222222-2222-2222-2222-222222222222',
    );
    expect(payout.sellerAccountNumberMasked).toContain('••••');
    expect(payout.payoutAmountCentavos).toBe(5_200_000);
    expect(payout.sellerInstitution).toBeDefined();
    expect(payout.currency).toBe('PHP');
  });

  it('calculates buyer deposit (price + 2.5%) and seller payout (price) for ThinkPad seed deal', async () => {
    // Seed Deal 3: Lenovo ThinkPad X1 Carbon Gen 11 = ₱38,000.00 (3,800,000) + 2.5% (95,000) = 3,895,000
    const instructions = await manualQrphProvider.createPaymentInstructions(
      '33333333-3333-3333-3333-333333333333',
    );
    const payout = await manualQrphProvider.createPayoutInstructions(
      '33333333-3333-3333-3333-333333333333',
    );
    expect(instructions.referenceCode).toBe('SAFU-33333333');
    expect(instructions.amountCentavos).toBe(3_895_000);
    expect(payout.payoutAmountCentavos).toBe(3_800_000);
  });
});

describe('Manual QR Ph State Machine Transitions', () => {
  it('allows buyer to submit payment proof from CREATED', () => {
    expect(canTransition('CREATED', 'PAYMENT_SUBMITTED', 'buyer')).toBe(true);
    expect(canTransition('CREATED', 'PAYMENT_SUBMITTED', 'seller')).toBe(false);
  });

  it('allows staff to verify deposit and move to HELD', () => {
    expect(canTransition('PAYMENT_SUBMITTED', 'HELD', 'staff')).toBe(true);
    expect(canTransition('PAYMENT_SUBMITTED', 'HELD', 'buyer')).toBe(false);
    expect(canTransition('PAYMENT_SUBMITTED', 'HELD', 'seller')).toBe(false);
  });

  it('allows staff to reject payment and buyer to resubmit', () => {
    expect(canTransition('PAYMENT_SUBMITTED', 'PAYMENT_REJECTED', 'staff')).toBe(true);
    expect(canTransition('PAYMENT_REJECTED', 'PAYMENT_SUBMITTED', 'buyer')).toBe(true);
  });

  it('allows staff to disburse seller payout when PAYOUT_PENDING', () => {
    expect(canTransition('PAYOUT_PENDING', 'RELEASED', 'staff')).toBe(true);
    expect(canTransition('PAYOUT_PENDING', 'RELEASED', 'seller')).toBe(false);
    expect(canTransition('PAYOUT_PENDING', 'RELEASED', 'buyer')).toBe(false);
  });

  it('strictly enforces RELEASED and REFUNDED as terminal states', () => {
    expect(STATUS_META.RELEASED.isTerminal).toBe(true);
    expect(STATUS_META.REFUNDED.isTerminal).toBe(true);
    expect(getAvailableTransitions('RELEASED', 'staff')).toHaveLength(0);
    expect(getAvailableTransitions('RELEASED', 'seller')).toHaveLength(0);
    expect(getAvailableTransitions('REFUNDED', 'staff')).toHaveLength(0);
  });
});
