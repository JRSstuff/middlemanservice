import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('./supabase', () => ({
  isDemoMode: true,
  supabase: {
    from: vi.fn(),
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
    },
    storage: {
      from: vi.fn(() => ({
        upload: vi.fn().mockResolvedValue({ error: null }),
      })),
    },
  },
}));

import { manualQrphProvider } from './manual-qrph-provider';
import { resetDemoStore, SEED_USER_IDS } from './safu-store';
import { canTransition } from './state-machine';

describe('SAFU Security, Idempotency & Four-Eyes Checks', () => {
  beforeEach(() => {
    resetDemoStore();
  });

  it('prevents buyers from directly modifying status or executing staff transitions', () => {
    expect(canTransition('PAYMENT_SUBMITTED', 'HELD', 'buyer')).toBe(false);
    expect(canTransition('PAYOUT_PENDING', 'RELEASED', 'buyer')).toBe(false);
    expect(canTransition('DISPUTED', 'RELEASED', 'buyer')).toBe(false);
  });

  it('prevents sellers from directly modifying status or confirming payout', () => {
    expect(canTransition('CREATED', 'HELD', 'seller')).toBe(false);
    expect(canTransition('DELIVERED', 'CONFIRMED', 'seller')).toBe(false);
    expect(canTransition('PAYOUT_PENDING', 'RELEASED', 'seller')).toBe(false);
  });

  it('is idempotent on the same idempotency key and rejects duplicate bank references with different keys', async () => {
    const dealId = '33333333-3333-3333-3333-333333333333';
    const ref = 'GCASH-DUP-1001';
    const firstKey = 'idem-key-alpha';
    const secondKey = 'idem-key-beta';

    // First submit succeeds
    const res1 = await manualQrphProvider.submitPaymentProof(dealId, {
      referenceNumber: ref,
      amountCentavos: 3_895_000,
      idempotencyKey: firstKey,
    });
    expect(res1.status).toBe('PAYMENT_SUBMITTED');

    // Retry with the exact same idempotency key returns the same payment record
    const retry = await manualQrphProvider.submitPaymentProof(dealId, {
      referenceNumber: ref,
      amountCentavos: 3_895_000,
      idempotencyKey: firstKey,
    });
    expect(retry.status).toBe('PAYMENT_SUBMITTED');
    expect(retry.paymentId).toBe(res1.paymentId);

    // Submitting the exact same bank reference with a DIFFERENT idempotency key MUST be rejected
    await expect(
      manualQrphProvider.submitPaymentProof(dealId, {
        referenceNumber: ref,
        amountCentavos: 3_895_000,
        idempotencyKey: secondKey,
      }),
    ).rejects.toThrow(/already been used|duplicate/i);
  });

  it('requires an explanation when staff rejects a payment receipt', async () => {
    const dealId = '33333333-3333-3333-3333-333333333333';
    await expect(
      manualQrphProvider.rejectPayment(dealId, SEED_USER_IDS.staffA, ''),
    ).rejects.toThrow(/rejection reason is required/i);
  });

  it('requires an outbound reference when staff disburses payout', async () => {
    const dealId = '22222222-2222-2222-2222-222222222222';
    await expect(
      manualQrphProvider.confirmPayout(dealId, SEED_USER_IDS.staffB, { payoutReference: '' }),
    ).rejects.toThrow(/payout reference number is required/i);
  });

  it('blocks the deposit verifier from approving payout on the same deal (Four-Eyes)', async () => {
    const dealId = '22222222-2222-2222-2222-222222222222'; // Staff Officer A verified seed deposit
    await expect(
      manualQrphProvider.confirmPayout(dealId, SEED_USER_IDS.staffA, {
        payoutReference: 'INSTAPAY-OUT-001',
      }),
    ).rejects.toThrow(/Four-Eyes/i);

    const ok = await manualQrphProvider.confirmPayout(dealId, SEED_USER_IDS.staffB, {
      payoutReference: 'INSTAPAY-OUT-002',
    });
    expect(ok.success).toBe(true);
  });

  it('captures previous deal status before RETURNING * in SQL transition_deal', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const sqlPath = path.resolve(process.cwd(), 'supabase/safu_complete_schema.sql');
    const sql = fs.readFileSync(sqlPath, 'utf8');
    expect(sql.charCodeAt(0)).not.toBe(0xfeff);
    expect(sql).toContain('v_prev_status public.deal_status;');
    expect(sql).toContain('v_prev_status := v_deal.status;');
    expect(sql).toContain('VALUES (p_deal_id, v_uid, v_prev_status, p_target_status, p_action, p_note);');
  });
});
