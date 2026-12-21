import { describe, it, expect } from 'vitest';
import { createListingSchema, LISTING_CONDITIONS } from './validation';

describe('SAFU createListingSchema validation', () => {
  const validPayload = {
    deviceName: 'Lenovo ThinkPad X1 Carbon Gen 11',
    brand: 'Lenovo',
    condition: 'like_new' as const,
    priceMajor: 38000,
    serialNumber: 'PF4X1CG11MNL',
    disclosure: 'Original 65W charger included; zero dead pixels.',
  };

  it('accepts a complete valid laptop listing', () => {
    const result = createListingSchema.safeParse(validPayload);
    expect(result.success).toBe(true);
    expect(LISTING_CONDITIONS).toEqual(['new', 'like_new', 'used']);
  });

  it('trims whitespace and rejects empty required fields', () => {
    const result = createListingSchema.safeParse({
      deviceName: '   ',
      brand: '',
      condition: 'used',
      priceMajor: 25000,
      serialNumber: 'ABCDE',
      disclosure: '   ',
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const fields = result.error.issues.flatMap((i) => i.path);
      expect(fields).toContain('deviceName');
      expect(fields).toContain('brand');
      expect(fields).toContain('disclosure');
    }
  });

  it('rejects serial numbers shorter than 5 characters', () => {
    const result = createListingSchema.safeParse({
      ...validPayload,
      serialNumber: '1234',
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((i) => i.path.includes('serialNumber'))).toBe(true);
    }
  });

  it('rejects invalid condition and non-positive price', () => {
    const result = createListingSchema.safeParse({
      ...validPayload,
      condition: 'refurbished',
      priceMajor: 0,
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const fields = result.error.issues.flatMap((i) => i.path);
      expect(fields).toContain('condition');
      expect(fields).toContain('priceMajor');
    }
  });

  it('accepts "None" as an explicit disclosure string', () => {
    const result = createListingSchema.safeParse({
      ...validPayload,
      disclosure: 'None',
    });
    expect(result.success).toBe(true);
  });
});
