import { describe, it, expect } from 'vitest';
import {
  STANDARD_SERVICE_FEE_BPS,
  STANDARD_SERVICE_FEE_LABEL,
  STANDARD_SERVICE_FEE_RATE,
  formatMoney,
  toMinorUnits,
  toMajorUnits,
  calculateServiceFee,
  calculatePercentageDiscount,
  calculateRefundSplit,
  determineReturnShippingPayer,
  getDealAmounts,
  truncateId,
} from './format';
import {
  createDealSchema,
  deliveryProofSchema,
  disputeSchema,
} from './validation';

describe('SAFU Money, Canonical 2.5% Fee & Return Shipping Utilities', () => {
  it('locks canonical 2.5% fee constants', () => {
    expect(STANDARD_SERVICE_FEE_BPS).toBe(250);
    expect(STANDARD_SERVICE_FEE_RATE).toBe(0.025);
    expect(STANDARD_SERVICE_FEE_LABEL).toBe('2.5%');
  });

  it('formats minor units (centavos) into localized currency string', () => {
    expect(formatMoney(8_500_000, 'PHP')).toBe('₱85,000.00');
    expect(formatMoney(5_200_000, 'PHP')).toBe('₱52,000.00');
    expect(formatMoney(5000, 'USD')).toBe('$50.00');
    expect(formatMoney(100, 'EUR')).toBe('€1.00');
  });

  it('converts major unit inputs into minor unit integers safely', () => {
    expect(toMinorUnits(150.5)).toBe(15050);
    expect(toMinorUnits('52,000.00')).toBe(5_200_000);
    expect(toMinorUnits('0.99')).toBe(99);
    expect(toMinorUnits(-50)).toBe(0);
  });

  it('converts minor units back to major units', () => {
    expect(toMajorUnits(15050)).toBe(150.5);
    expect(toMajorUnits(100)).toBe(1);
  });

  it('calculates locked 2.5% escrow service fee in exact integer centavos', () => {
    // Seed laptops: ₱85,000 -> ₱2,125 | ₱52,000 -> ₱1,300 | ₱38,000 -> ₱950
    expect(calculateServiceFee(8_500_000)).toBe(212_500);
    expect(calculateServiceFee(5_200_000)).toBe(130_000);
    expect(calculateServiceFee(3_800_000)).toBe(95_000);
    // Half-up rounding: 20 * 250 / 10000 = 0.5 -> 1 centavo
    expect(calculateServiceFee(20)).toBe(1);
    expect(calculateServiceFee(0)).toBe(0);
    expect(() => calculateServiceFee(-100)).toThrow(RangeError);
    expect(() => calculateServiceFee(100.5)).toThrow(RangeError);
  });

  it('computes percentage discounts with exact BigInt math and strict bounds validation', () => {
    expect(calculatePercentageDiscount(1_250_000, 0.15)).toBe(187_500);
    expect(calculatePercentageDiscount(5_200_000, 0.025)).toBe(130_000);
    expect(calculatePercentageDiscount(10_001, 0.15)).toBe(1_500);
    expect(calculatePercentageDiscount(1, 0.5)).toBe(1); // half-up
    expect(calculatePercentageDiscount(1000, 0)).toBe(0);
    expect(calculatePercentageDiscount(1000, 1)).toBe(1000);

    expect(() => calculatePercentageDiscount(-1, 0.1)).toThrow(RangeError);
    expect(() => calculatePercentageDiscount(10.5, 0.1)).toThrow(RangeError);
    expect(() => calculatePercentageDiscount(1000, -0.01)).toThrow(RangeError);
    expect(() => calculatePercentageDiscount(1000, 1.01)).toThrow(RangeError);
    expect(() => calculatePercentageDiscount(1000, Number.NaN)).toThrow(RangeError);
    expect(() => calculatePercentageDiscount(1000, Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });

  it('allocates integer refund splits without losing a single centavo', () => {
    expect(calculateRefundSplit(5_200_000, 1_040_000)).toEqual({
      buyer: 1_040_000,
      seller: 4_160_000,
    });
    expect(calculateRefundSplit(10_001, 3_333)).toEqual({
      buyer: 3_333,
      seller: 6_668,
    });
    expect(() => calculateRefundSplit(1000, 1001)).toThrow(RangeError);
    expect(() => calculateRefundSplit(1000, -1)).toThrow(RangeError);
    expect(() => calculateRefundSplit(-10, 0)).toThrow(RangeError);
    expect(() => calculateRefundSplit(1000, 10.5)).toThrow(RangeError);
  });

  it('assigns return shipping to seller ONLY for undisclosed defects', () => {
    expect(determineReturnShippingPayer('undisclosed_defect')).toBe('seller');
    expect(determineReturnShippingPayer(true)).toBe('seller');
    expect(determineReturnShippingPayer('not_as_described')).toBe('buyer');
    expect(determineReturnShippingPayer('damaged_in_transit')).toBe('buyer');
    expect(determineReturnShippingPayer('physical_condition')).toBe('buyer');
    expect(determineReturnShippingPayer('functional_failure')).toBe('buyer');
    expect(determineReturnShippingPayer('other')).toBe('buyer');
    expect(determineReturnShippingPayer(false)).toBe('buyer');
  });

  it('computes buyerDeposit = price + fee and sellerPayout = price via getDealAmounts', () => {
    expect(getDealAmounts({ price_amount: 5_200_000 })).toEqual({
      price: 5_200_000,
      fee: 130_000,
      buyerDeposit: 5_330_000,
      sellerPayout: 5_200_000,
    });
    expect(getDealAmounts({ price_amount: 3_800_000, service_fee_amount: 95_000 })).toEqual({
      price: 3_800_000,
      fee: 95_000,
      buyerDeposit: 3_895_000,
      sellerPayout: 3_800_000,
    });
  });

  it('truncates UUID for UI display', () => {
    expect(truncateId('11111111-2222-3333-4444-555555555555')).toBe('#11111111');
    expect(truncateId('short')).toBe('#short');
  });
});

describe('SAFU Form Validation Schemas', () => {
  it('validates valid deal creation payload', () => {
    const valid = {
      title: 'ASUS ROG Zephyrus G14',
      description: 'RTX 4060, 16GB RAM, 1TB SSD',
      terms: 'Buyer performs 24h unboxing and 7-day hardware checks',
      priceMajor: 52000,
      priceCurrency: 'PHP',
      counterpartyEmail: 'seller@safu.dev',
      creatorRole: 'buyer' as const,
    };
    const result = createDealSchema.safeParse(valid);
    expect(result.success).toBe(true);
  });

  it('rejects deal creation with short title or short terms', () => {
    const invalid = {
      title: 'ab',
      terms: 'too short',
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
      title: 'Valid Laptop Title',
      terms: 'Inspection terms are at least ten chars long',
      priceMajor: 0,
      priceCurrency: 'PHP',
      counterpartyEmail: 'valid@safu.dev',
      creatorRole: 'buyer' as const,
    };
    const result = createDealSchema.safeParse(invalidAmount);
    expect(result.success).toBe(false);
  });

  it('validates delivery proof schemas', () => {
    const validProof = {
      proofType: 'tracking_number' as const,
      carrier: 'LBC Express',
      trackingNumber: 'LBC-CDO-7845120',
      notes: 'Insured air cargo delivered to recipient',
    };
    expect(deliveryProofSchema.safeParse(validProof).success).toBe(true);
  });

  it('validates dispute schemas requiring detailed reason', () => {
    expect(disputeSchema.safeParse({ reason: 'GPU failed FurMark stress test' }).success).toBe(true);
    expect(disputeSchema.safeParse({ reason: 'bad' }).success).toBe(false);
  });
});
