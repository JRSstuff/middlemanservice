import { describe, it, expect } from 'vitest';
import { analyzeDealRisk, analyzeDisputeCase } from './ai-assistant';

describe('SAFU AI Escrow Assistant', () => {
  it('identifies healthy, well-specified laptop deals with high trust score', () => {
    const analysis = analyzeDealRisk({
      title: 'MacBook Pro M3 Max 16-inch',
      description: '36GB RAM, 1TB SSD, battery health 97%, serial verified',
      terms: 'Insured LBC Express shipping. 24h unboxing proof and 7-day FurMark / CrystalDiskInfo inspection warranty.',
      price_amount: 8_500_000,
    });

    expect(analysis.riskLevel).toBe('LOW');
    expect(analysis.trustScore).toBeGreaterThanOrEqual(80);
    expect(analysis.positiveSignals.length).toBeGreaterThan(0);
    expect(analysis.headline).toContain('SAFU');
  });

  it('detects off-platform scam keywords and flags elevated risk', () => {
    const analysis = analyzeDealRisk({
      title: 'Gaming Laptop Cheap',
      terms: 'Message me on telegram or viber for outside personal gcash payment.',
      price_amount: 3_000_000,
    });

    expect(analysis.riskLevel).toBe('ELEVATED');
    expect(analysis.trustScore).toBeLessThan(60);
    expect(analysis.riskFactors.some((r) => r.includes('Off-platform'))).toBe(true);
  });

  it('recommends full refund for non-delivery when no tracking proof is uploaded', () => {
    const recommendation = analyzeDisputeCase({
      dealTitle: 'Lenovo ThinkPad X1 Carbon Gen 11',
      agreedTerms: 'Delivery within 3 days via insured LBC Express with tracking.',
      disputeReason: 'Item not received',
      disputeDetails: 'Package never arrived and seller is unresponsive.',
      hasDeliveryProof: false,
    });

    expect(recommendation.recommendedAction).toBe('FULL_REFUND');
    expect(recommendation.confidenceScore).toBeGreaterThan(80);
    expect(recommendation.suggestedTerms).toContain('Four-Eyes');
  });

  it('suggests 1%–20% partial discount or return for undisclosed hardware defects', () => {
    const recommendation = analyzeDisputeCase({
      dealTitle: 'ASUS ROG Zephyrus G14',
      agreedTerms: 'Must pass FurMark and CrystalDiskInfo checks.',
      disputeReason: 'Undisclosed defect',
      disputeDetails: 'GPU crashed during FurMark stress test due to overheating.',
      hasDeliveryProof: true,
    });

    expect(recommendation.recommendedAction).toBe('PARTIAL_REFUND_RETURN');
    expect(recommendation.suggestedTerms).toContain('1%–20%');
    expect(recommendation.suggestedTerms.toLowerCase()).toContain('seller pays return shipping');
  });
});
