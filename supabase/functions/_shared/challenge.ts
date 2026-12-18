// SAFU proof-video challenge code (Makkin, tracker tasks #17 and #18).
// A random 4-character code the seller must show in the live proof video. It expires in 15 minutes.
import { SAFU } from './types.ts';
import { STATUS_FOR_KIND } from './uploadValidation.ts';
import type { DealStatus } from './types.ts';

/** 32 characters. No I, O, 0 or 1, so a code is never misread on video. 32^4 = 1,048,576 codes. */
export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** 32 divides 256, so taking the low 5 bits of a random byte is unbiased. */
export function generateCode(random: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  return Array.from(random(SAFU.PROOF_CODE_LENGTH), (b) => CODE_ALPHABET[b & 31]).join('');
}

export interface ChallengeDeps {
  loadDeal(dealId: string): Promise<{ id: string; sellerId: string; status: DealStatus; shipByAt: Date | null } | null>;
  /** Marks any live (unused) code of this deal as superseded. */
  supersedeLiveCodes(dealId: string, at: Date): Promise<void>;
  insertChallenge(row: { id: string; dealId: string; sellerId: string; code: string; issuedAt: Date }): Promise<void>;
  newId(): string;
  now(): Date;
}

export type IssueResult =
  | { ok: true; code: string; issuedAt: Date; expiresAt: Date }
  | { ok: false; code: 'DEAL_NOT_FOUND' | 'WRONG_STAGE' | 'SHIPPING_WINDOW_EXPIRED'; message: string };

export async function issueChallenge(deps: ChallengeDeps, a: { dealId: string; sellerId: string }): Promise<IssueResult> {
  const deal = await deps.loadDeal(a.dealId);
  if (!deal || deal.sellerId !== a.sellerId) return { ok: false, code: 'DEAL_NOT_FOUND', message: 'Deal not found.' };
  if (deal.status !== STATUS_FOR_KIND.seller_proof) {
    return { ok: false, code: 'WRONG_STAGE', message: `A proof code can only be issued while the deal is ${STATUS_FOR_KIND.seller_proof}.` };
  }
  const now = deps.now();
  if (deal.shipByAt && now.getTime() > deal.shipByAt.getTime()) {
    return { ok: false, code: 'SHIPPING_WINDOW_EXPIRED', message: 'The 48-hour shipping window has ended.' };
  }
  await deps.supersedeLiveCodes(deal.id, now);
  const code = generateCode();
  await deps.insertChallenge({ id: deps.newId(), dealId: deal.id, sellerId: deal.sellerId, code, issuedAt: now });
  return { ok: true, code, issuedAt: now, expiresAt: new Date(now.getTime() + SAFU.PROOF_CODE_WINDOW_MS) };
}
