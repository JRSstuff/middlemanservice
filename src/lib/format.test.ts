import { describe, it, expect } from 'vitest';
import { calculatePercentageDiscount, calculateRefundSplit, determineReturnShippingPayer } from './format';

describe('canonical money helpers', () => {
  it('rounds half-centavos up when calculating a discount', () => {
    expect(calculatePercentageDiscount(175, 0.18)).toBe(32);
    expect(calculateRefundSplit(175, calculatePercentageDiscount(175, 0.18)).seller).toBe(143);
    expect(calculatePercentageDiscount(1, 1)).toBe(1);
    expect(calculatePercentageDiscount(1, 0)).toBe(0);
  });

  it.each([NaN, Infinity, -1, 1.5, Number.MAX_SAFE_INTEGER + 1])(
    'rejects invalid centavos (%s)',
    (amount) => expect(() => calculatePercentageDiscount(amount, 0.15)).toThrow(RangeError),
  );

  it.each([NaN, Infinity, -0.01, 1.01])('rejects invalid rates (%s)', (rate) => {
    expect(() => calculatePercentageDiscount(100, rate)).toThrow(RangeError);
  });

  it('preserves the total in a refund and rejects refunds above it', () => {
    expect(calculateRefundSplit(175, 32)).toEqual({ buyer: 32, seller: 143 });
    expect(() => calculateRefundSplit(175, 176)).toThrow(RangeError);
  });
  it('assigns return shipping according to defect disclosure', () => {
    expect(determineReturnShippingPayer(true)).toBe('seller');
    expect(determineReturnShippingPayer(false)).toBe('buyer');
  });
});
