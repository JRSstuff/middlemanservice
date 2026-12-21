import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useDeal } from '@/hooks/useDeal';
import { useAuth } from '@/hooks/useAuth';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import {
  Card,
  Button,
  Input,
  Badge,
  Skeleton,
  showToast,
} from '@/components/ui';
import { manualQrphProvider } from '@/lib/manual-qrph-provider';
import type { PaymentInstructions } from '@/lib/payment-provider';
import {
  formatMoney,
  getDealAmounts,
  truncateId,
  STANDARD_SERVICE_FEE_LABEL,
} from '@/lib/format';
import {
  Copy,
  Clock,
  DownloadSimple,
  CheckCircle,
  WarningCircle,
  UploadSimple,
  ShieldCheck,
} from '@phosphor-icons/react';

function formatExpiryCountdown(expiresAt: string | null | undefined): string {
  if (!expiresAt) return '72h left';
  const remaining = Math.max(0, Date.parse(expiresAt) - Date.now());
  if (remaining === 0) return 'Expired';
  const h = Math.floor(remaining / 3_600_000);
  const m = Math.floor((remaining % 3_600_000) / 60_000);
  const s = Math.floor((remaining % 60_000) / 1000);
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const Payment: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { isOnline } = useOnlineStatus();
  const { data: deal, isLoading, refetch } = useDeal(id);

  const [instructions, setInstructions] = useState<PaymentInstructions | null>(null);
  const [referenceNumber, setReferenceNumber] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [filePreview, setFilePreview] = useState<string | null>(null);
  const [timeLeft, setTimeLeft] = useState('72:00:00');

  useEffect(() => {
    if (id) {
      manualQrphProvider.createPaymentInstructions(id).then(setInstructions);
    }
  }, [id]);

  useEffect(() => {
    if (!deal?.expires_at) return;
    setTimeLeft(formatExpiryCountdown(deal.expires_at));
    const timer = window.setInterval(() => {
      setTimeLeft(formatExpiryCountdown(deal.expires_at));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [deal?.expires_at]);

  const copyToClipboard = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    showToast.success('Copied to Clipboard', `${label} copied.`);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (file.size > 5 * 1024 * 1024) {
        showToast.error('File Too Large', 'Maximum receipt image size is 5MB.');
        return;
      }
      setSelectedFile(file);
      setFilePreview(URL.createObjectURL(file));
    }
  };

  const handleSubmitProof = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id || !deal) return;

    if (!isOnline) {
      showToast.error('Connection Required', 'Payment proof submission requires an active internet connection.');
      return;
    }

    if (!referenceNumber || referenceNumber.trim().length < 4) {
      showToast.error('Reference Required', 'Please enter your bank or e-wallet reference number.');
      return;
    }

    setIsSubmitting(true);
    try {
      const { buyerDeposit } = getDealAmounts(deal);
      await manualQrphProvider.submitPaymentProof(id, {
        referenceNumber: referenceNumber.trim(),
        amountCentavos: buyerDeposit,
        proofFilePath: selectedFile ? `receipts/${id}/${selectedFile.name}` : undefined,
        paidAt: new Date().toISOString(),
        idempotencyKey: `pay-${id}-${referenceNumber.trim().toUpperCase()}`,
      });

      showToast.success(
        'Deposit Proof Submitted!',
        'Queued in SAFU Staff Console → Verify Deposits (SLA: < 2h).',
      );
      await refetch();
    } catch (err: any) {
      showToast.error('Submission Failed', err.message || 'Please check your inputs.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading || !instructions || !deal) {
    return (
      <div className="max-w-md mx-auto space-y-4 py-8">
        <Skeleton height="36px" width="60%" />
        <Skeleton.Card />
      </div>
    );
  }

  const { price, fee, buyerDeposit } = getDealAmounts(deal);
  const isAwaitingVerification = deal.status === 'PAYMENT_SUBMITTED';
  const isRejected = deal.status === 'PAYMENT_REJECTED';
  const isHeld = ['HELD', 'DELIVERED', 'CONFIRMED', 'PAYOUT_PENDING', 'RELEASED'].includes(deal.status);
  const isSellerViewer = Boolean(user?.id && user.id === deal.seller_id);
  const latestSubmittedPayment = deal.payments?.find((p) => p.direction === 'in');

  return (
    <div className="max-w-xl mx-auto space-y-6 pb-12">
      {/* Header */}
      <div className="border-b border-border pb-4">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="text-xs font-mono text-ink-muted">DEAL {truncateId(deal.id)}</span>
          <Badge
            variant={
              isHeld ? 'success' : isAwaitingVerification ? 'warning' : isRejected ? 'danger' : 'info'
            }
            size="sm"
            dot
          >
            {isHeld
              ? 'Payment Protected'
              : isAwaitingVerification
                ? 'Awaiting Staff Verification'
                : isRejected
                  ? 'Payment Rejected'
                  : 'Awaiting Payment'}
          </Badge>
        </div>
        <h1 className="text-2xl font-bold tracking-tight text-ink mt-1">
          {deal.title}
        </h1>
      </div>

      {isSellerViewer && !isHeld ? (
        <Card padding="lg" className="bg-white border border-border space-y-4 text-center">
          <ShieldCheck size={36} className="mx-auto text-ink" weight="duotone" />
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-ink">Buyer Payment Page</h2>
            <p className="text-xs text-ink-muted max-w-sm mx-auto">
              Only the buyer submits QR Ph deposit proof for this deal. Wait for Staff Officer A to verify the deposit before shipping.
            </p>
          </div>
          <Button variant="primary" onClick={() => navigate(`/deals/${deal.id}`)}>
            Return to Deal
          </Button>
        </Card>
      ) : isHeld ? (
        <Card padding="lg" className="bg-lime/40 border-green border-2 space-y-4 text-center">
          <div className="w-14 h-14 bg-green rounded-full flex items-center justify-center mx-auto text-ink">
            <CheckCircle size={32} weight="fill" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-ink">Payment Verified &amp; Protected</h2>
            <p className="text-xs text-ink-muted mt-1 max-w-sm mx-auto">
              Your deposit of {formatMoney(buyerDeposit, deal.price_currency)} ({formatMoney(price, deal.price_currency)} + {STANDARD_SERVICE_FEE_LABEL} fee) is held safely in SAFU escrow.
            </p>
          </div>
          <Button variant="primary" onClick={() => navigate(`/deals/${deal.id}`)}>
            View Deal Timeline
          </Button>
        </Card>
      ) : isAwaitingVerification ? (
        <Card padding="lg" className="space-y-4 text-center bg-white border-2 border-border">
          <div className="w-14 h-14 bg-cream rounded-full flex items-center justify-center mx-auto text-ink border border-border">
            <Clock size={32} weight="duotone" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-ink">Payment Submitted — Queued for Verification</h2>
            <p className="text-xs text-ink-muted mt-1 max-w-md mx-auto">
              Your deposit proof is immediately queued in <strong>SAFU Staff Console → Verify Deposits</strong>. Switch to <strong>Staff Officer A</strong> in the header to verify it now.
            </p>
          </div>
          <div className="p-3 bg-cream rounded border border-border text-xs font-mono text-ink space-y-1">
            <p>Reference: <strong>{latestSubmittedPayment?.reference_number || deal.payment_ref || 'Pending'}</strong></p>
            <p>Amount: <strong>{formatMoney(buyerDeposit, deal.price_currency)}</strong></p>
          </div>
          <div className="flex justify-center gap-2 flex-wrap">
            <Button variant="secondary" onClick={() => refetch()}>
              Refresh Status
            </Button>
            <Button variant="primary" onClick={() => navigate(`/deals/${deal.id}`)}>
              Back to Deal
            </Button>
          </div>
        </Card>
      ) : (
        <div className="space-y-6">
          {isRejected && (
            <div className="p-4 bg-blush border border-ink/20 rounded-md text-xs text-ink space-y-1">
              <p className="font-bold flex items-center gap-1.5">
                <WarningCircle size={18} /> Payment Proof Rejected
              </p>
              <p>
                Staff could not verify the previous reference number or receipt. Please check your receipt and resubmit below.
              </p>
            </div>
          )}

          {/* QR Ph Card */}
          <Card padding="md" className="space-y-4 bg-white shadow-sm">
            <div className="flex items-center justify-between text-xs border-b border-border pb-2 flex-wrap gap-2">
              <span className="font-bold uppercase tracking-wider text-ink-muted">
                Scan via Philippine QR Ph
              </span>
              <span className="flex items-center gap-1 text-ink font-mono font-medium">
                <Clock size={14} /> Exp: {timeLeft}
              </span>
            </div>

            <div className="flex flex-col items-center justify-center p-4 bg-cream rounded-md border border-border">
              <img
                src={instructions.qrCodeUrl}
                alt={`SAFU QR Ph Payment Code for ${instructions.referenceCode}`}
                className="w-60 sm:w-64 h-auto rounded border border-border shadow-sm"
              />
              <a
                href={instructions.qrCodeUrl}
                download={`QRPh-${instructions.referenceCode}.svg`}
                className="mt-3 text-xs underline text-ink flex items-center gap-1 font-semibold hover:text-ink-muted"
              >
                <DownloadSimple size={16} /> Download QR Code SVG
              </a>
            </div>

            {/* Exact Deposit Breakdown */}
            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between p-2.5 bg-cream rounded border border-border gap-2">
                <div>
                  <p className="text-[11px] text-ink-muted">
                    Exact Deposit (Price {formatMoney(price, deal.price_currency)} + {STANDARD_SERVICE_FEE_LABEL} Fee {formatMoney(fee, deal.price_currency)})
                  </p>
                  <p className="font-mono font-bold text-base text-ink font-tabular">
                    {formatMoney(buyerDeposit, deal.price_currency)}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  leftIcon={<Copy size={14} />}
                  onClick={() => copyToClipboard((buyerDeposit / 100).toFixed(2), 'Amount')}
                >
                  Copy
                </Button>
              </div>

              <div className="flex items-center justify-between p-2.5 bg-cream rounded border border-border gap-2">
                <div>
                  <p className="text-[11px] text-ink-muted">SAFU Deal Reference Code</p>
                  <p className="font-mono font-bold text-sm text-ink">{instructions.referenceCode}</p>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  leftIcon={<Copy size={14} />}
                  onClick={() => copyToClipboard(instructions.referenceCode, 'Reference Code')}
                >
                  Copy
                </Button>
              </div>

              <div className="p-2.5 bg-cream rounded border border-border space-y-1 text-[11px]">
                <p><strong>Account Name:</strong> {instructions.accountName}</p>
                <p><strong>Account / Mobile:</strong> {instructions.accountNumber} ({instructions.institution})</p>
              </div>
            </div>

            <div className="p-3 bg-white border border-border rounded text-xs space-y-1.5 text-ink-muted">
              <p className="font-bold text-ink">How to Pay via QR Ph:</p>
              <ol className="list-decimal pl-4 space-y-1">
                <li>Open GCash, Maya, BDO, BPI, UnionBank, or any InstaPay app.</li>
                <li>Scan the <strong>SAFU QR Ph</strong> code above or upload the downloaded SVG.</li>
                <li>Send the exact amount <strong>{formatMoney(buyerDeposit, deal.price_currency)}</strong>.</li>
                <li>Include <strong>{instructions.referenceCode}</strong> in remarks/message.</li>
              </ol>
            </div>
          </Card>

          {/* Submission Form */}
          <Card padding="md" className="space-y-4 bg-white">
            <Card.Header>
              <h2 className="font-bold text-sm text-ink">Submit Bank Transfer Proof</h2>
            </Card.Header>

            <form onSubmit={handleSubmitProof} className="space-y-4">
              <Input
                label="Bank / InstaPay Reference Number"
                placeholder="e.g. INSTA-2026-881204"
                value={referenceNumber}
                onChange={(e) => setReferenceNumber(e.target.value)}
                hint="Must be unique — duplicate references are automatically rejected"
                required
              />

              <div className="space-y-1.5">
                <label className="text-sm font-medium text-ink">
                  Upload Receipt Screenshot (Optional, max 5MB)
                </label>
                <div className="border-2 border-dashed border-border rounded-md p-4 text-center bg-cream/50 hover:bg-cream transition-colors">
                  <input
                    type="file"
                    accept="image/*,application/pdf"
                    onChange={handleFileChange}
                    className="hidden"
                    id="receipt-file-input"
                  />
                  <label
                    htmlFor="receipt-file-input"
                    className="cursor-pointer flex flex-col items-center gap-1.5"
                  >
                    <UploadSimple size={24} className="text-ink-muted" />
                    <span className="text-xs font-semibold text-ink">
                      {selectedFile ? selectedFile.name : 'Click to select receipt screenshot'}
                    </span>
                    <span className="text-[11px] text-ink-muted">JPG, PNG, WebP or PDF</span>
                  </label>
                </div>
                {filePreview && (
                  <div className="mt-2 text-center">
                    <img
                      src={filePreview}
                      alt="Receipt Preview"
                      className="max-h-40 mx-auto rounded border border-border"
                    />
                  </div>
                )}
              </div>

              <Button
                type="submit"
                variant="primary"
                fullWidth
                size="lg"
                isLoading={isSubmitting}
                disabled={isSubmitting}
              >
                Submit Payment for Staff Verification
              </Button>
            </form>
          </Card>
        </div>
      )}
    </div>
  );
};

export default Payment;
