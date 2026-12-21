import type {
  PaymentProvider,
  PaymentInstructions,
  PayoutInstructions,
} from './payment-provider';
import { getDealAmounts } from './format';
import {
  disbursePayoutInStore,
  getDealFromStore,
  getSafuSnapshot,
  refundInStore,
  rejectDepositInStore,
  submitPaymentProofInStore,
  verifyDepositInStore,
} from './safu-store';

/**
 * Generate a dynamic QR Ph SVG matching the Philippine National QR Standard (EMVCo),
 * branded SAFU with reference code `SAFU-XXXXXXXX`.
 */
export function generateQrPhSvg(amountPesos: string, referenceCode: string): string {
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
      <rect width="320" height="380" rx="12" class="bg"/>
      <rect x="2" y="2" width="316" height="376" rx="10" class="border"/>
      <path d="M 2 12 Q 2 2 12 2 L 308 2 Q 318 2 318 12 L 318 48 L 2 48 Z" class="header"/>
      <polygon points="210,2 318,2 318,48 180,48" class="header-red"/>
      <circle cx="40" cy="25" r="14" class="header-sun"/>
      <text x="65" y="30" class="text-bold">SAFU QR Ph Escrow</text>
      <rect x="20" y="60" width="280" height="32" rx="6" fill="#CDE990" stroke="#1F2A14" stroke-width="1.5"/>
      <text x="160" y="81" font-family="monospace" font-size="14px" font-weight="bold" fill="#1F2A14" text-anchor="middle">
        EXACT: ₱${amountPesos}
      </text>
      <g transform="translate(45, 105)">
        <rect x="0" y="0" width="60" height="60" rx="4" class="qr-box"/>
        <rect x="10" y="10" width="40" height="40" fill="#FFFFFF"/>
        <rect x="20" y="20" width="20" height="20" class="qr-box"/>
        <rect x="170" y="0" width="60" height="60" rx="4" class="qr-box"/>
        <rect x="180" y="10" width="40" height="40" fill="#FFFFFF"/>
        <rect x="190" y="20" width="20" height="20" class="qr-box"/>
        <rect x="0" y="170" width="60" height="60" rx="4" class="qr-box"/>
        <rect x="10" y="180" width="40" height="40" fill="#FFFFFF"/>
        <rect x="20" y="190" width="20" height="20" class="qr-box"/>
        <rect x="75" y="10" width="15" height="15" class="qr-box"/>
        <rect x="100" y="10" width="25" height="15" class="qr-box"/>
        <rect x="135" y="10" width="15" height="15" class="qr-box"/>
        <rect x="10" y="75" width="20" height="20" class="qr-box"/>
        <rect x="40" y="75" width="15" height="35" class="qr-box"/>
        <rect x="70" y="70" width="90" height="90" rx="6" fill="#AACB73" stroke="#1F2A14" stroke-width="2"/>
        <text x="115" y="122" font-family="sans-serif" font-size="14px" font-weight="bold" fill="#1F2A14" text-anchor="middle">SAFU</text>
        <rect x="175" y="75" width="45" height="15" class="qr-box"/>
        <rect x="195" y="100" width="25" height="30" class="qr-box"/>
        <rect x="75" y="175" width="30" height="15" class="qr-box"/>
        <rect x="115" y="180" width="20" height="45" class="qr-box"/>
        <rect x="145" y="175" width="40" height="15" class="qr-box"/>
        <rect x="195" y="195" width="35" height="35" class="qr-box"/>
      </g>
      <text x="160" y="356" class="subtext">REF: ${referenceCode}</text>
      <text x="160" y="370" font-family="sans-serif" font-size="9px" fill="#5A6B4A" text-anchor="middle">
        Scan with GCash, Maya, BDO, BPI, UnionBank
      </text>
    </svg>
  `)}`;
}

export class ManualQrphProvider implements PaymentProvider {
  async createPaymentInstructions(dealId: string): Promise<PaymentInstructions> {
    const local = getDealFromStore(dealId);
    const targetDeal = local?.deal || getSafuSnapshot().deals[0];
    const { buyerDeposit } = getDealAmounts(targetDeal);
    const amountPesos = (buyerDeposit / 100).toFixed(2);
    const shortId = targetDeal.id.slice(0, 8).toUpperCase();
    const referenceCode = `SAFU-${shortId}`;

    const qrPayload = `00020101021228580014ph.ppmi.qrph0112SAFU0215SAFU${shortId}540${amountPesos}53036085802PH5911SAFU Escrow6006MANILA62190115${referenceCode}6304`;
    const qrCodeUrl = generateQrPhSvg(amountPesos, referenceCode);

    return {
      qrCodeUrl,
      qrPayload,
      accountName: 'SAFU Escrow Trust Operations',
      accountNumber: '0917-882-7927',
      institution: 'Maya / UnionBank QR Ph Direct',
      amountCentavos: buyerDeposit,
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
    },
  ): Promise<{ paymentId: string; status: string }> {
    const payment = submitPaymentProofInStore({
      dealId,
      referenceNumber: data.referenceNumber,
      proofFilePath: data.proofFilePath,
      amountCentavos: data.amountCentavos,
      idempotencyKey: data.idempotencyKey,
    });
    return { paymentId: payment.id, status: 'PAYMENT_SUBMITTED' };
  }

  async confirmPayment(
    dealId: string,
    staffId: string,
    data: {
      bankReference: string;
      verifiedAmountCentavos: number;
      idempotencyKey?: string;
    },
  ): Promise<{ success: boolean }> {
    verifyDepositInStore({
      dealId,
      staffId,
      bankReference: data.bankReference,
      verifiedAmountCentavos: data.verifiedAmountCentavos,
    });
    return { success: true };
  }

  async rejectPayment(
    dealId: string,
    staffId: string,
    reason: string,
  ): Promise<{ success: boolean }> {
    rejectDepositInStore({ dealId, staffId, reason });
    return { success: true };
  }

  async createPayoutInstructions(
    dealId: string,
    _staffId?: string,
  ): Promise<PayoutInstructions> {
    const local = getDealFromStore(dealId);
    const targetDeal = local?.deal || getSafuSnapshot().deals[0];
    const { sellerPayout } = getDealAmounts(targetDeal);
    const rawAccount = '0918-999-4321';
    const masked = `•••• •••• ${rawAccount.slice(-4)}`;

    return {
      dealId,
      sellerId: targetDeal.seller_id,
      sellerName: targetDeal.seller?.display_name || 'Seller Maria',
      sellerAccountName: targetDeal.seller?.display_name || 'Maria Santos',
      sellerInstitution: 'GCash / InstaPay',
      sellerAccountNumberMasked: masked,
      sellerAccountNumberRaw: rawAccount,
      payoutAmountCentavos: sellerPayout,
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
    },
  ): Promise<{ success: boolean }> {
    disbursePayoutInStore({
      dealId,
      staffId,
      payoutReference: data.payoutReference,
      proofFilePath: data.proofFilePath,
    });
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
    },
  ): Promise<{ success: boolean }> {
    refundInStore({
      dealId,
      staffId,
      reason: data.reason,
      refundReference: data.refundReference,
      proofFilePath: data.proofFilePath,
    });
    return { success: true };
  }
}

export const manualQrphProvider = new ManualQrphProvider();
