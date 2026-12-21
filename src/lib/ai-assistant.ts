/**
 * @file ai-assistant.ts
 * @description AI-powered safety, risk analysis, and dispute resolution assistant for SAFU.
 *
 * Provides assistive capabilities for Philippine P2P hardware escrow:
 * 1. Deal Risk Screener: Analyzes transaction terms for scam patterns and missing inspection clauses.
 * 2. Dispute Recommendation Engine: Synthesizes buyer/seller claims against agreed inspection terms.
 */

export interface DealRiskAssessment {
  riskLevel: 'LOW' | 'MODERATE' | 'ELEVATED';
  trustScore: number; // 0 - 100
  headline: string;
  positiveSignals: string[];
  riskFactors: string[];
  recommendations: string[];
}

export interface DisputeRecommendation {
  recommendedAction:
    | 'FULL_REFUND'
    | 'RELEASE_TO_SELLER'
    | 'PARTIAL_REFUND_RETURN'
    | 'MANUAL_MEDIATION';
  confidenceScore: number; // 0 - 100
  rationale: string;
  suggestedTerms: string;
}

export function analyzeDealRisk(deal: {
  title: string;
  description?: string | null;
  terms: string;
  price_amount: number;
}): DealRiskAssessment {
  const content = `${deal.title} ${deal.description || ''} ${deal.terms}`.toLowerCase();

  const positiveSignals: string[] = [];
  const riskFactors: string[] = [];
  const recommendations: string[] = [];
  let score = 85;

  const offPlatformKeywords = [
    'telegram',
    'viber',
    'whatsapp',
    'outside',
    'direct transfer',
    'bypass',
    'personal gcash',
  ];
  const hasOffPlatform = offPlatformKeywords.some((kw) => content.includes(kw));
  if (hasOffPlatform) {
    score -= 35;
    riskFactors.push('Off-platform communication or payment attempt detected.');
    recommendations.push(
      'Keep all payments and evidence strictly inside SAFU to preserve escrow protection.',
    );
  } else {
    positiveSignals.push('Transaction terms strictly contained within SAFU escrow flow.');
  }

  const inspectionKeywords = [
    'inspection',
    'unbox',
    'warranty',
    'furmark',
    'crystaldisk',
    'battery',
    'serial',
    'hours',
    'days',
    'condition',
  ];
  const hasInspectionTerms =
    inspectionKeywords.filter((kw) => content.includes(kw)).length >= 2;
  if (hasInspectionTerms) {
    score += 10;
    positiveSignals.push('Specific hardware inspection and acceptance criteria documented.');
  } else {
    score -= 15;
    riskFactors.push('Inspection criteria may be ambiguous or lack hardware benchmark steps.');
    recommendations.push(
      'Specify 24h unboxing proof and 7-day hardware checks (FurMark, CrystalDiskInfo, Battery Report).',
    );
  }

  if (deal.price_amount >= 1_000_000) {
    // >= ₱10,000.00 requires declared-value insurance per SAFU rules
    if (content.includes('insured') || content.includes('insurance') || content.includes('lbc')) {
      positiveSignals.push('High-value shipment references insured courier handling.');
    } else {
      riskFactors.push(
        'High-value hardware (>= ₱10,000): declared-value courier insurance is mandatory.',
      );
      recommendations.push(
        'Ship via insured courier (e.g., LBC Express, Air21) and capture continuous unboxing video.',
      );
    }
  }

  if (deal.terms.length < 25) {
    score -= 10;
    riskFactors.push('Inspection terms are very brief.');
  } else {
    positiveSignals.push('Comprehensive item and inspection descriptions provided.');
  }

  const finalScore = Math.max(10, Math.min(99, score));
  let riskLevel: 'LOW' | 'MODERATE' | 'ELEVATED' = 'LOW';
  let headline = 'Safe & Standard SAFU Escrow Terms';

  if (finalScore < 60) {
    riskLevel = 'ELEVATED';
    headline = 'Elevated Risk Detected — Exercise Caution';
  } else if (finalScore < 80) {
    riskLevel = 'MODERATE';
    headline = 'Moderate Risk — Additional Inspection Terms Recommended';
  }

  return {
    riskLevel,
    trustScore: finalScore,
    headline,
    positiveSignals,
    riskFactors,
    recommendations,
  };
}

export function analyzeDisputeCase(params: {
  dealTitle: string;
  agreedTerms: string;
  disputeReason: string;
  disputeDetails: string;
  hasDeliveryProof: boolean;
}): DisputeRecommendation {
  const reason = params.disputeReason.toLowerCase();
  const details = params.disputeDetails.toLowerCase();

  if (
    reason.includes('not received') ||
    reason.includes('missing') ||
    details.includes('never arrived')
  ) {
    if (!params.hasDeliveryProof) {
      return {
        recommendedAction: 'FULL_REFUND',
        confidenceScore: 92,
        rationale:
          'Seller did not provide verifiable courier tracking or proof of delivery within the SLA window.',
        suggestedTerms:
          'Four-Eyes staff review recommended: issue full refund to buyer via QR Ph reversal.',
      };
    }
  }

  if (
    reason.includes('counterfeit') ||
    reason.includes('fake') ||
    reason.includes('undisclosed') ||
    details.includes('damaged') ||
    details.includes('broken') ||
    details.includes('defect')
  ) {
    return {
      recommendedAction: 'PARTIAL_REFUND_RETURN',
      confidenceScore: 84,
      rationale:
        'Hardware appears to differ from disclosed condition or failed stress/SMART verification.',
      suggestedTerms:
        'Offer 1%–20% partial discount or require tracked return (seller pays return shipping for undisclosed defects).',
    };
  }

  return {
    recommendedAction: 'MANUAL_MEDIATION',
    confidenceScore: 75,
    rationale:
      'Dispute contains conflicting claims. SAFU staff should compare live proof video, serials, and unboxing footage.',
    suggestedTerms:
      'Escalate to Four-Eyes staff arbitration using `proof-videos` evidence and FurMark/CrystalDiskInfo logs.',
  };
}
