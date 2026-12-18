import { describe, it, expect } from 'vitest';
import {
  formatMoney,
  toMinorUnits,
  toMajorUnits,
  calculateServiceFee,
  calculatePercentageDiscount,
  calculateRefundSplit,
  determineReturnShippingPayer,
  truncateId,
} from './format';
import {
  createDealSchema,
  deliveryProofSchema,
  disputeSchema,
} from './validation';

describe('SafeSwap Money & Formatting Utilities', () => {
  it('formats minor units (centavos) into localized currency string', () => {
    expect(formatMoney(17500000, 'PHP')).toBe('₱175,000.00');
    expect(formatMoney(5000, 'USD')).toBe('$50.00');
    expect(formatMoney(100, 'EUR')).toBe('€1.00');
  });

  it('converts major unit inputs into minor unit integers safely', () => {
    expect(toMinorUnits(150.5)).toBe(15050);
    expect(toMinorUnits('25,000.00')).toBe(2500000);
    expect(toMinorUnits('0.99')).toBe(99);
    expect(toMinorUnits(-50)).toBe(0);
  });

  it('converts minor units back to major units', () => {
    expect(toMajorUnits(15050)).toBe(150.5);
    expect(toMajorUnits(100)).toBe(1);
  });

  it('calculates the locked 2.5% escrow service fee accurately', () => {
    // ₱175,000.00 (17500000 centavos) * 2.5% = ₱4,375.00 (437500 centavos)
    expect(calculateServiceFee(17500000)).toBe(437500);
    // ₱50,000.00 (5000000 centavos) * 2.5% = ₱1,250.00 (125000 centavos)
    expect(calculateServiceFee(5000000)).toBe(125000);
    expect(calculateServiceFee(100000)).toBe(2500);
    expect(calculateServiceFee(500000)).toBe(12500);
    expect(calculateServiceFee(50)).toBe(1);
  });

  it('calculates percentage discounts as whole centavos', () => {
    expect(calculatePercentageDiscount(10000, 0.15)).toBe(1500);
    expect(calculatePercentageDiscount(50, 0.01)).toBe(1);
  });

  it('supports zero, 2.5%, 100%, and half-centavo rounding boundaries', () => {
    expect(calculatePercentageDiscount(12345, 0)).toBe(0);
    expect(calculatePercentageDiscount(10000, 0.025)).toBe(250);
    expect(calculatePercentageDiscount(12345, 1)).toBe(12345);
    expect(calculatePercentageDiscount(50, 0.01)).toBe(1);
    expect(calculatePercentageDiscount(49, 0.01)).toBe(0);
    expect(calculatePercentageDiscount(50, 0.29)).toBe(15);
  });

  it('rejects invalid centavo amounts and discount rates', () => {
    for (const amount of [
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      -1,
      1.5,
      Number.MAX_SAFE_INTEGER + 1,
    ]) {
      expect(() => calculatePercentageDiscount(amount, 0.1)).toThrow(RangeError);
    }

    for (const rate of [
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      -0.01,
      1.01,
    ]) {
      expect(() => calculatePercentageDiscount(100, rate)).toThrow(RangeError);
    }
  });

  it('splits refunds into whole-centavo buyer and seller shares', () => {
    const split = calculateRefundSplit(10001, 2500);
    expect(split).toEqual({ buyer: 2500, seller: 7501 });
    expect(split.buyer + split.seller).toBe(10001);
  });

  it('rejects refund splits with invalid whole-centavo allocations', () => {
    expect(() => calculateRefundSplit(100, 101)).toThrow(RangeError);
    expect(() => calculateRefundSplit(100, -1)).toThrow(RangeError);
    expect(() => calculateRefundSplit(100.5, 50)).toThrow(RangeError);
  });

  it('assigns return shipping to the seller only for undisclosed defects', () => {
    expect(determineReturnShippingPayer(true)).toBe('seller');
    expect(determineReturnShippingPayer(false)).toBe('buyer');
  });

  it('truncates UUID for UI display', () => {
    expect(truncateId('11111111-2222-3333-4444-555555555555')).toBe('#11111111');
    expect(truncateId('short')).toBe('#short');
  });
});

describe('SafeSwap Form Validation Schemas', () => {
  it('validates valid deal creation payload', () => {
    const valid = {
      title: 'Vintage Leather Jacket',
      description: 'Size 40, original condition',
      terms: 'Buyer inspects zipper and lining within 48h',
      priceMajor: 4500,
      priceCurrency: 'PHP',
      counterpartyEmail: 'seller@example.com',
      creatorRole: 'buyer' as const,
    };
    const result = createDealSchema.safeParse(valid);
    expect(result.success).toBe(true);
  });

  it('rejects deal creation with short title or short terms', () => {
    const invalid = {
      title: 'ab', // < 3 chars
      terms: 'too short', // < 10 chars
      priceMajor: 100,
      priceCurrency: 'PHP',
      counterpartyEmail: 'invalid-email',
      creatorRole: 'buyer' as const,
    };
    const result = createDealSchema.safeParse(invalid);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((i) => i.path.includes('title'))).toBe(true);
      expect(result.error.issues.some((i) => i.path.includes('terms'))).toBe(true);
      expect(result.error.issues.some((i) => i.path.includes('counterpartyEmail'))).toBe(true);
    }
  });

  it('rejects non-positive amounts', () => {
    const invalidAmount = {
      title: 'Valid Title Here',
      terms: 'Inspection terms are at least ten chars long',
      priceMajor: 0,
      priceCurrency: 'PHP',
      counterpartyEmail: 'valid@example.com',
      creatorRole: 'buyer' as const,
    };
    const result = createDealSchema.safeParse(invalidAmount);
    expect(result.success).toBe(false);
  });

  it('validates delivery proof schemas', () => {
    const validProof = {
      proofType: 'tracking_number' as const,
      carrier: 'LBC Express',
      trackingNumber: 'LBC-12345',
      notes: 'Delivered to recipient residence',
    };
    expect(deliveryProofSchema.safeParse(validProof).success).toBe(true);
  });

  it('validates dispute schemas requiring detailed reason', () => {
    expect(disputeSchema.safeParse({ reason: 'Item broken on delivery' }).success).toBe(true);
    expect(disputeSchema.safeParse({ reason: 'bad' }).success).toBe(false);
  });
});
