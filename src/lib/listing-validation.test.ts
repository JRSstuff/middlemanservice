import { describe, it, expect } from 'vitest';
import { createListingSchema } from './validation';

const valid = {
  deviceName: 'iPhone 13',
  brand: 'Apple',
  model: 'iPhone 13',
  condition: 'used' as const,
  priceMajor: 25000,
  serialNumber: 'ABC12345',
  disclosure: 'None',
};

const messages = (input: unknown) => {
  const r = createListingSchema.safeParse(input);
  return r.success ? {} : Object.fromEntries(r.error.issues.map((i) => [String(i.path[0]), i.message]));
};

describe('createListingSchema', () => {
  it('accepts a valid listing', () => {
    expect(createListingSchema.safeParse(valid).success).toBe(true);
  });
  it('flags every required field on an empty form', () => {
    const m = messages({ deviceName: '', brand: '', condition: undefined, priceMajor: undefined, serialNumber: '', disclosure: '' });
    for (const k of ['deviceName', 'brand', 'condition', 'priceMajor', 'serialNumber', 'disclosure']) expect(m[k]).toBeDefined();
  });
  it.each([-5, 0, NaN])('rejects price %s', (p) => {
    expect(messages({ ...valid, priceMajor: p }).priceMajor).toBeDefined();
  });
  it('rejects a serial number under 5 characters', () => {
    expect(messages({ ...valid, serialNumber: 'abc' }).serialNumber).toMatch(/at least 5/);
  });
  it('rejects whitespace-only fields', () => {
    expect(messages({ ...valid, deviceName: '   ' }).deviceName).toBeDefined();
    expect(messages({ ...valid, disclosure: '  ' }).disclosure).toBeDefined();
  });
  it('rejects an unknown condition', () => {
    expect(messages({ ...valid, condition: 'broken' }).condition).toBeDefined();
  });
});