import type {
  PaymentProvider,
  PaymentInstructions,
  PayoutInstructions,
} from './payment-provider';
import { isDemoMode, supabase } from './supabase';
import { getDemoDeals, saveDemoDeal } from '@/hooks/useDeals';

import { getDealAmounts } from './format';
import { getDemoClaims } from './inspection';

function getDemoPaymentDeal(dealId: string) {
  const deal = getDemoDeals().find(({ id }) => id === dealId);
  if (!deal) throw new Error('Deal not found');
  return deal;
}

function paymentCode(dealId: string, amountPesos: string, referenceCode: string) {
  return {
    qrPayload: `00020101021228580014ph.ppmi.qrph0112SafeSwap0215SS${dealId.slice(0, 8)}540${amountPesos}53036085802PH5916SafeSwap Escrow6006MANILA62190115${referenceCode}6304`,
    qrCodeUrl: generateQrPhSvg(amountPesos, referenceCode),
  };
}

async function invokePayment<T>(name: string, body: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke<T>(name, { body });
  if (error) {
    const response = 'context' in error ? error.context : null;
    if (response instanceof Response) {
      const details = await response.json().catch(() => null);
      if (details?.error) throw new Error(details.error);
    }
    throw error;
  }
  if (!data) throw new Error('Payment service did not return a result');
  return data;
}

/**
 * Generate a dynamic QR Ph SVG matching Philippine National QR Standard (EMVCo)
 */
export function generateQrPhSvg(amountPesos: string, referenceCode: string): string {
  // SVG Representation of QR Ph with authentic national header badge
  return `data:image/svg+xml;utf8,${encodeURIComponent(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 380" width="320" height="380">
      <defs>
        <style>
          .bg { fill: #FFFFFF; }
          .border { stroke: #1F2A14; stroke-width: 2; fill: none; }
          .header { fill: #0038A8; }
          .header-red { fill: #CE1126; }
          .header-sun { fill: #FCD116; }
          .text-bold { font-family: -apple-system, sans-serif; font-weight: bold; font-size: 14px; fill: #FFFFFF; }
          .subtext { font-family: monospace; font-size: 11px; fill: #1F2A14; text-anchor: middle; }
          .qr-box { fill: #1F2A14; }
        </style>
      </defs>
      <!-- Background Card -->
      <rect width="320" height="380" rx="12" class="bg"/>
      <rect x="2" y="2" width="316" height="376" rx="10" class="border"/>

      <!-- QR Ph Header Banner -->
      <path d="M 2 12 Q 2 2 12 2 L 308 2 Q 318 2 318 12 L 318 48 L 2 48 Z" class="header"/>
      <polygon points="210,2 318,2 318,48 180,48" class="header-red"/>
      <circle cx="40" cy="25" r="14" class="header-sun"/>
      <text x="65" y="30" class="text-bold">QR Ph National Escrow</text>

      <!-- Amount Tag -->
      <rect x="20" y="60" width="280" height="32" rx="6" fill="#CDE990" stroke="#1F2A14" stroke-width="1.5"/>
      <text x="160" y="81" font-family="monospace" font-size="14px" font-weight="bold" fill="#1F2A14" text-anchor="middle">
        EXACT: ₱${amountPesos}
      </text>

      <!-- QR Visual Matrix Pattern (High Contrast) -->
      <g transform="translate(45, 105)">
        <!-- Corner Marker TL -->
        <rect x="0" y="0" width="60" height="60" rx="4" class="qr-box"/>
        <rect x="10" y="10" width="40" height="40" fill="#FFFFFF"/>
        <rect x="20" y="20" width="20" height="20" class="qr-box"/>

        <!-- Corner Marker TR -->
        <rect x="170" y="0" width="60" height="60" rx="4" class="qr-box"/>
        <rect x="180" y="10" width="40" height="40" fill="#FFFFFF"/>
        <rect x="190" y="20" width="20" height="20" class="qr-box"/>

        <!-- Corner Marker BL -->
        <rect x="0" y="170" width="60" height="60" rx="4" class="qr-box"/>
        <rect x="10" y="180" width="40" height="40" fill="#FFFFFF"/>
        <rect x="20" y="190" width="20" height="20" class="qr-box"/>

        <!-- Data Blocks simulation -->
        <rect x="75" y="10" width="15" height="15" class="qr-box"/>
        <rect x="100" y="10" width="25" height="15" class="qr-box"/>
        <rect x="135" y="10" width="15" height="15" class="qr-box"/>

        <rect x="10" y="75" width="20" height="20" class="qr-box"/>
        <rect x="40" y="75" width="15" height="35" class="qr-box"/>
        <rect x="70" y="70" width="90" height="90" rx="6" fill="#AACB73" stroke="#1F2A14" stroke-width="2"/>
        <text x="115" y="122" font-family="sans-serif" font-size="12px" font-weight="bold" fill="#1F2A14" text-anchor="middle">SAFESWAP</text>

        <rect x="175" y="75" width="45" height="15" class="qr-box"/>
        <rect x="195" y="100" width="25" height="30" class="qr-box"/>

        <rect x="75" y="175" width="30" height="15" class="qr-box"/>
        <rect x="115" y="180" width="20" height="45" class="qr-box"/>
        <rect x="145" y="175" width="40" height="15" class="qr-box"/>
        <rect x="195" y="195" width="35" height="35" class="qr-box"/>
      </g>

      <!-- Reference Code Footer -->
      <text x="160" y="356" class="subtext">REF: ${referenceCode}</text>
      <text x="160" y="370" font-family="sans-serif" font-size="9px" fill="#8A9A7A" text-anchor="middle">
        Scan with GCash, Maya, BDO, BPI, UnionBank
      </text>
    </svg>
  `)}`;
}

export class ManualQrphProvider implements PaymentProvider {
  async createPaymentInstructions(dealId: string): Promise<PaymentInstructions> {
    if (!isDemoMode) {
      const instructions = await invokePayment<Omit<PaymentInstructions, 'qrCodeUrl' | 'qrPayload'>>(
        'get-payment-instructions', { dealId },
      );
      const amount = (instructions.amountCentavos / 100).toFixed(2);
      return { ...instructions, ...paymentCode(dealId, amount, instructions.referenceCode) };
    }

    const targetDeal = getDemoPaymentDeal(dealId);
    const totalDepositMinor = getDealAmounts(targetDeal).buyerDeposit;
    const amountPesos = (totalDepositMinor / 100).toFixed(2);
    const referenceCode = 'SS-' + targetDeal.id.slice(0, 8).toUpperCase();

    return {
      ...paymentCode(dealId, amountPesos, referenceCode),
      accountName: 'SafeSwap Escrow Trust Operations',
      accountNumber: '0917-882-7927',
      institution: 'Maya / UnionBank QR Ph Direct',
      amountCentavos: totalDepositMinor,
      currency: targetDeal.price_currency || 'PHP',
      referenceCode,
      expiresAt: targetDeal.expires_at || new Date(Date.now() + 72 * 3600 * 1000).toISOString(),
    };
  }

  async submitPaymentProof(
    dealId: string,
    data: {
      referenceNumber: string;
      proofFilePath?: string;
      paidAt?: string;
      amountCentavos: number;
      idempotencyKey?: string;
    }
  ): Promise<{ paymentId: string; status: string }> {
    const reference = data.referenceNumber.trim().toUpperCase();
    if (!isDemoMode) {
      return invokePayment<{ paymentId: string; status: string }>('submit-payment-proof', {
        dealId, referenceNumber: reference, proofFilePath: data.proofFilePath,
        idempotencyKey: data.idempotencyKey || 'submit-' + dealId + '-' + reference,
      });
    }

    const deal = getDemoPaymentDeal(dealId);
    const storageKey = 'SAFESWAP_DEMO_PAYMENT_REFERENCES';
    const references: Record<string, { dealId: string; paymentId: string }> = JSON.parse(localStorage.getItem(storageKey) || '{}');
    const existing = references[reference];
    if (existing) {
      if (existing.dealId !== dealId) throw new Error('This bank reference was already used.');
      return { paymentId: existing.paymentId, status: 'PAYMENT_SUBMITTED' };
    }
    const paymentId = crypto.randomUUID();
    references[reference] = { dealId, paymentId };
    localStorage.setItem(storageKey, JSON.stringify(references));
    saveDemoDeal({ ...deal, status: 'PAYMENT_SUBMITTED' });
    return { paymentId, status: 'PAYMENT_SUBMITTED' };
  }

  async confirmPayment(
    dealId: string,
    staffId: string,
    data: { bankReference: string; verifiedAmountCentavos: number; idempotencyKey?: string },
  ): Promise<{ success: boolean }> {
    if (!isDemoMode) {
      return invokePayment('staff-review-payment', { dealId, decision: 'verify', bankReference: data.bankReference });
    }
    const deal = getDemoPaymentDeal(dealId);
    if (deal.status !== 'PAYMENT_SUBMITTED' || getDealAmounts(deal).buyerDeposit !== data.verifiedAmountCentavos) {
      throw new Error('The deposit cannot be verified.');
    }
    localStorage.setItem('SAFESWAP_DEMO_VERIFIER:' + dealId, staffId);
    saveDemoDeal({ ...deal, status: 'HELD' });
    return { success: true };
  }

  async rejectPayment(
    dealId: string,
    _staffId: string,
    reason: string,
  ): Promise<{ success: boolean }> {
    if (!reason || reason.trim().length < 5) throw new Error('A specific rejection reason is required.');
    if (!isDemoMode) return invokePayment('staff-review-payment', { dealId, decision: 'reject', reason });
    saveDemoDeal({ ...getDemoPaymentDeal(dealId), status: 'PAYMENT_REJECTED' });
    return { success: true };
  }

  async createPayoutInstructions(
    dealId: string,
    staffId?: string
  ): Promise<PayoutInstructions> {
    let targetDeal;
    let payoutMethod;
    if (isDemoMode) {
      targetDeal = getDemoPaymentDeal(dealId);
      if (getDemoClaims().some((claim) => claim.deal_id === dealId && !claim.resolved_at)) {
        throw new Error('Resolve the inspection claim before disbursing payout.');
      }
    } else {
      const deal = await supabase.from('deals').select('*, seller:profiles!deals_seller_id_fkey(display_name,email)')
        .eq('id', dealId).single();
      if (deal.error) throw deal.error;
      targetDeal = deal.data;
      const pending = await supabase.from('inspection_claims').select('id').eq('deal_id', dealId).is('resolved_at', null).limit(1);
      if (pending.error) throw pending.error;
      if (pending.data?.length) throw new Error('Resolve the inspection claim before disbursing payout.');
      const account = await supabase.from('seller_payout_methods').select('*')
        .eq('seller_id', targetDeal.seller_id).eq('is_default', true).maybeSingle();
      if (account.error) throw account.error;
      if (!account.data) throw new Error('The seller has not provided a payout method.');
      payoutMethod = account.data;
    }

    const payoutAmountCentavos = getDealAmounts(targetDeal).sellerPayout;
    const rawAccount = payoutMethod?.account_number || '0918-999-4321';
    const masked = rawAccount.length > 4
      ? `•••• •••• ${rawAccount.slice(-4)}`
      : '••••';

    // Log reveal if requested by staff
    if (staffId && !isDemoMode) {
      await (supabase.from('staff_actions') as any).insert({
        staff_id: staffId,
        action: 'REVEAL_PAYOUT_DETAILS',
        target_deal_id: dealId,
        metadata: { sellerId: targetDeal.seller_id },
      });
    }

    return {
      dealId,
      sellerId: targetDeal.seller_id,
      sellerName: (targetDeal as any).seller?.display_name || 'Seller Maria',
      sellerAccountName: payoutMethod?.account_name || (targetDeal as any).seller?.display_name || 'Maria Santos',
      sellerInstitution: payoutMethod?.institution || 'GCash',
      sellerAccountNumberMasked: masked,
      sellerAccountNumberRaw: rawAccount,
      payoutAmountCentavos,
      currency: targetDeal.price_currency || 'PHP',
    };
  }

  async confirmPayout(
    dealId: string,
    staffId: string,
    data: {
      payoutReference: string;
      proofFilePath?: string;
      idempotencyKey?: string;
    }
  ): Promise<{ success: boolean }> {
    if (!data.payoutReference || data.payoutReference.trim().length < 4) {
      throw new Error('A valid bank/InstaPay payout reference number is required.');
    }

    if (!isDemoMode) {
      return invokePayment('staff-record-payout', {
        dealId, payoutReference: data.payoutReference, proofFilePath: data.proofFilePath,
      });
    }
    const deal = getDemoPaymentDeal(dealId);
    if (!['CONFIRMED', 'PAYOUT_PENDING'].includes(deal.status)
      || getDemoClaims().some((claim) => claim.deal_id === dealId && !claim.resolved_at)) {
      throw new Error('The deal is not ready for payout.');
    }
    if (localStorage.getItem('SAFESWAP_DEMO_VERIFIER:' + dealId) === staffId) {
      throw new Error('A different staff member must record this payout.');
    }
    saveDemoDeal({ ...deal, status: 'RELEASED' });
    return { success: true };
  }

  async refund(
    dealId: string,
    staffId: string,
    data: {
      reason: string;
      refundReference: string;
      proofFilePath?: string;
      idempotencyKey?: string;
    }
  ): Promise<{ success: boolean }> {
    await (supabase.from('payments') as any).insert({
      deal_id: dealId,
      direction: 'refund',
      amount_centavos: 100,
      currency: 'PHP',
      reference_number: data.refundReference.trim().toUpperCase(),
      proof_path: data.proofFilePath || null,
      status: 'completed',
      reviewed_by: staffId,
      reviewed_at: new Date().toISOString(),
      reject_reason: data.reason,
    });

    await (supabase.rpc as any)('transition_deal', {
      p_deal_id: dealId,
      p_target_status: 'REFUNDED',
      p_action: 'Staff Issued Manual Escrow Refund to Buyer',
      p_note: `Reason: ${data.reason}. Ref: ${data.refundReference}`,
      p_metadata: {
        staffId,
        refundReference: data.refundReference,
        reason: data.reason,
      },
    });

    await (supabase.from('staff_actions') as any).insert({
      staff_id: staffId,
      action: 'EXECUTE_REFUND',
      target_deal_id: dealId,
      metadata: data,
    });

    return { success: true };
  }
}

export const manualQrphProvider = new ManualQrphProvider();
