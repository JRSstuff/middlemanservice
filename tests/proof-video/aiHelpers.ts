import type { Settings } from '../../supabase/functions/_shared/types.ts';
import type { EvidencePacket, AiClient } from '../../supabase/functions/_shared/aiDispute.ts';

export const S: Settings = { discountCapBps: 1500, minorCreditCapBps: 500 };
export const base = (over: Partial<EvidencePacket> = {}): EvidencePacket => ({
  dealStatus: 'STAFF_ARBITRATION', amountCentavos: 4500000, issueType: 'functional_failure', reportDay: 3,
  buyerOfferBps: 1000, sellerCounterBps: 500, defectCategory: 'functional_minor', defectDisclosedBySeller: false,
  evidence: { serialsMatchUnboxing: true, sealIntact: true, duplicateFingerprint: false, proofCodeValid: true, videoEditedSuspected: false },
  returnedUnitResult: 'not_applicable', returnShippingCentavos: 0, ...over,
});
export const answer = (o: Record<string, unknown>) => JSON.stringify({ verdict: 'discount', discount_bps: 500, minor_cosmetic: true, reasons: ['Minor issue.'], ...o });
export const clientReturning = (text: string): AiClient & { calls: number } => { const c = { calls: 0, async complete() { c.calls++; return text; } }; return c; };

