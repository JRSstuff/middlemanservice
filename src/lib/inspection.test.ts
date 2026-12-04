import { describe, expect, it } from 'vitest';
import { calculateServiceFee, getDealAmounts } from './format';
import { getInspectionDeadline, inspectionWindowOpen } from './inspection';

describe('inspection deadlines', () => {
  it('opens both windows at receipt and closes each at its exact cutoff', () => {
    const received = '2026-12-04T01:30:00.000Z';
    const unboxing = Date.parse('2026-12-05T01:30:00.000Z');
    const hardware = Date.parse('2026-12-11T01:30:00.000Z');
    expect(getInspectionDeadline(received, 'unboxing')).toBe(unboxing);
    expect(getInspectionDeadline(received, 'hardware')).toBe(hardware);
    expect(inspectionWindowOpen(null, 'unboxing', unboxing - 1)).toBe(false);
    expect(inspectionWindowOpen(received, 'unboxing', unboxing - 1)).toBe(true);
    expect(inspectionWindowOpen(received, 'unboxing', unboxing)).toBe(false);
    expect(inspectionWindowOpen(received, 'hardware', unboxing)).toBe(true);
    expect(inspectionWindowOpen(received, 'hardware', hardware)).toBe(false);
  });

  it('keeps the original fee on older deals and pays the seller the full price', () => {
    const price_amount = 5_000_000;
    expect(getDealAmounts({ price_amount, service_fee_amount: calculateServiceFee(price_amount) }))
      .toEqual({ buyerDeposit: 5_150_000, sellerPayout: price_amount });
    expect(getDealAmounts({ price_amount, service_fee_amount: 125_000 }))
      .toEqual({ buyerDeposit: 5_125_000, sellerPayout: price_amount });
    expect(calculateServiceFee(150, 0.03)).toBe(5);
  });
});
