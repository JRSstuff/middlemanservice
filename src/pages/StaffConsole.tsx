import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { useDeals, type DealWithParticipants } from '@/hooks/useDeals';
import { getSafuSnapshot, SEED_USER_IDS, subscribeSafuStore } from '@/lib/safu-store';
import { FourEyesDashboard } from '@/components/staff/FourEyesDashboard';
import {
  Card,
  Badge,
  Button,
  Input,
  Dialog,
  Skeleton,
  EmptyState,
  showToast,
} from '@/components/ui';
import {
  formatMoney,
  getDealAmounts,
  truncateId,
  STANDARD_SERVICE_FEE_LABEL,
} from '@/lib/format';
import { manualQrphProvider } from '@/lib/manual-qrph-provider';
import {
  ShieldCheck,
  CheckCircle,
  Eye,
  CurrencyCircleDollar,
  Clock,
  WarningCircle,
  UserCheck,
  LockKey,
} from '@phosphor-icons/react';

type QueueTab = 'verify' | 'disputes' | 'payouts' | 'all';

export const StaffConsole: React.FC = () => {
  const { user, profile, signInAsDemo } = useAuth();
  const [activeTab, setActiveTab] = useState<QueueTab>('verify');

  // Dialog states
  const [selectedDeal, setSelectedDeal] = useState<DealWithParticipants | null>(null);
  const [reviewMode, setReviewMode] = useState<'verify' | 'payout' | null>(null);
  const [bankRef, setBankRef] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  const [payoutRef, setPayoutRef] = useState('');
  const [revealedAccount, setRevealedAccount] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [amountMismatch, setAmountMismatch] = useState(false);

  const { data: deals = [], isLoading, refetch } = useDeals();
  const [, setStoreTick] = useState(0);

  useEffect(() => {
    return subscribeSafuStore(() => setStoreTick((t) => t + 1));
  }, []);

  const snapshot = getSafuSnapshot();

  const verifyQueue = deals.filter((d) => d.status === 'PAYMENT_SUBMITTED');
  const disputeQueue = deals.filter((d) => d.status === 'DISPUTED');
  const payoutQueue = deals.filter((d) => ['CONFIRMED', 'PAYOUT_PENDING'].includes(d.status));

  const currentList =
    activeTab === 'verify'
      ? verifyQueue
      : activeTab === 'payouts'
        ? payoutQueue
        : activeTab === 'all'
          ? deals
          : [];

  const getVerifierForDeal = (dealId: string): string | null => {
    const verified = snapshot.payments.find(
      (p) => p.deal_id === dealId && p.direction === 'in' && p.status === 'verified',
    );
    return verified?.reviewed_by ?? null;
  };

  const getSubmittedPaymentForDeal = (dealId: string) =>
    snapshot.payments.find(
      (p) => p.deal_id === dealId && p.direction === 'in' && p.status === 'submitted',
    );

  const handleOpenVerify = (deal: DealWithParticipants) => {
    const submitted = getSubmittedPaymentForDeal(deal.id);
    setSelectedDeal(deal);
    setReviewMode('verify');
    setBankRef(
      submitted?.reference_number || `BDO-VERIF-${Math.floor(100000 + Math.random() * 900000)}`,
    );
    setRejectReason('');
    setAmountMismatch(false);
  };

  const handleOpenPayout = (deal: DealWithParticipants) => {
    setSelectedDeal(deal);
    setReviewMode('payout');
    setPayoutRef(`INSTAPAY-${Math.floor(100000 + Math.random() * 900000)}`);
    setRevealedAccount(null);
  };

  const handleRevealSellerAccount = async () => {
    if (!selectedDeal) return;
    try {
      const instructions = await manualQrphProvider.createPayoutInstructions(
        selectedDeal.id,
        user?.id || SEED_USER_IDS.staffB,
      );
      setRevealedAccount(instructions.sellerAccountNumberRaw || '0918-999-4321');
      showToast.info('Account Revealed', 'Logged to SAFU staff audit trail.');
    } catch (err: any) {
      showToast.error('Could not reveal account', err.message);
    }
  };

  const handleConfirmVerify = async () => {
    if (!selectedDeal) return;
    if (amountMismatch) {
      showToast.error('Verification Blocked', 'Cannot verify deposit with unresolved amount discrepancy.');
      return;
    }
    setIsProcessing(true);
    try {
      const { buyerDeposit } = getDealAmounts(selectedDeal);
      await manualQrphProvider.confirmPayment(
        selectedDeal.id,
        user?.id || SEED_USER_IDS.staffA,
        {
          bankReference: bankRef,
          verifiedAmountCentavos: buyerDeposit,
        },
      );
      showToast.success('Deposit Verified', 'Deal moved to HELD. Seller may now record proof video & ship.');
      setReviewMode(null);
      await refetch();
    } catch (err: any) {
      showToast.error('Verification failed', err.message);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleRejectPayment = async () => {
    if (!selectedDeal || !rejectReason || rejectReason.trim().length < 5) {
      showToast.error('Reason Required', 'Please enter a clear explanation (min 5 chars).');
      return;
    }
    setIsProcessing(true);
    try {
      await manualQrphProvider.rejectPayment(
        selectedDeal.id,
        user?.id || SEED_USER_IDS.staffA,
        rejectReason,
      );
      showToast.info('Payment Rejected', 'Buyer has been notified to resubmit valid proof.');
      setReviewMode(null);
      await refetch();
    } catch (err: any) {
      showToast.error('Rejection failed', err.message);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleConfirmPayout = async () => {
    if (!selectedDeal || !payoutRef) return;
    setIsProcessing(true);
    try {
      await manualQrphProvider.confirmPayout(
        selectedDeal.id,
        user?.id || SEED_USER_IDS.staffB,
        {
          payoutReference: payoutRef,
        },
      );
      showToast.success('Payout Disbursed!', 'Seller payout completed and permanently locked.');
      setReviewMode(null);
      await refetch();
    } catch (err: any) {
      showToast.error('Four-Eyes Payout Blocked', err.message);
    } finally {
      setIsProcessing(false);
    }
  };

  const verifierIdForSelected = selectedDeal ? getVerifierForDeal(selectedDeal.id) : null;
  const isSameVerifierForSelected = Boolean(
    verifierIdForSelected && user?.id && verifierIdForSelected === user.id,
  );

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      {/* Top Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-4">
        <div className="flex items-center gap-3">
          <span className="p-2 bg-ink text-cream rounded-md">
            <UserCheck size={26} weight="duotone" />
          </span>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-2xl font-bold tracking-tight text-ink">
                SAFU Staff Console
              </h1>
              <Badge variant="warning" size="sm">
                {profile?.display_name || 'Staff Officer'}
              </Badge>
            </div>
            <p className="text-xs text-ink-muted">
              QR Ph deposit verification, Four-Eyes dispute arbitration, and seller payout disbursements.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs bg-white p-2.5 rounded border border-border shrink-0">
          <Clock size={16} className="text-ink-muted shrink-0" />
          <span>SLA: <strong>&lt; 2h</strong> verify · <strong>&lt; 24h</strong> payout</span>
        </div>
      </div>

      {/* 4 Crisp Queue Tabs */}
      <div className="flex gap-2 border-b border-border pb-2 overflow-x-auto" role="tablist">
        <button
          role="tab"
          aria-selected={activeTab === 'verify'}
          onClick={() => setActiveTab('verify')}
          className={`px-3 py-1.5 text-xs font-bold rounded-md flex items-center gap-2 transition-colors whitespace-nowrap focus-ring ${
            activeTab === 'verify' ? 'bg-ink text-cream' : 'text-ink-muted hover:text-ink hover:bg-hover'
          }`}
        >
          <span>Verify Deposits</span>
          <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-blush text-ink font-mono">
            {verifyQueue.length}
          </span>
        </button>

        <button
          role="tab"
          aria-selected={activeTab === 'disputes'}
          onClick={() => setActiveTab('disputes')}
          className={`px-3 py-1.5 text-xs font-bold rounded-md flex items-center gap-2 transition-colors whitespace-nowrap focus-ring ${
            activeTab === 'disputes' ? 'bg-ink text-cream' : 'text-ink-muted hover:text-ink hover:bg-hover'
          }`}
        >
          <span>Four-Eyes Disputes</span>
          <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-white border border-border text-ink font-mono">
            {disputeQueue.length}
          </span>
        </button>

        <button
          role="tab"
          aria-selected={activeTab === 'payouts'}
          onClick={() => setActiveTab('payouts')}
          className={`px-3 py-1.5 text-xs font-bold rounded-md flex items-center gap-2 transition-colors whitespace-nowrap focus-ring ${
            activeTab === 'payouts' ? 'bg-ink text-cream' : 'text-ink-muted hover:text-ink hover:bg-hover'
          }`}
        >
          <span>Seller Payouts</span>
          <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-lime text-ink font-mono">
            {payoutQueue.length}
          </span>
        </button>

        <button
          role="tab"
          aria-selected={activeTab === 'all'}
          onClick={() => setActiveTab('all')}
          className={`px-3 py-1.5 text-xs font-bold rounded-md transition-colors whitespace-nowrap focus-ring ${
            activeTab === 'all' ? 'bg-ink text-cream' : 'text-ink-muted hover:text-ink hover:bg-hover'
          }`}
        >
          All Deals ({deals.length})
        </button>
      </div>

      {/* Queue Content */}
      {isLoading ? (
        <div className="space-y-3">
          <Skeleton.Card />
          <Skeleton.Card />
        </div>
      ) : activeTab === 'disputes' ? (
        <FourEyesDashboard disputeDeals={disputeQueue} onUpdated={() => refetch()} />
      ) : currentList.length === 0 ? (
        <Card padding="lg">
          <EmptyState
            icon={<CheckCircle size={48} />}
            title="Queue Empty"
            description="No transactions currently awaiting action in this queue."
          />
        </Card>
      ) : (
        <div className="space-y-3">
          {currentList.map((deal) => {
            const { buyerDeposit, sellerPayout } = getDealAmounts(deal);
            const verifierId = getVerifierForDeal(deal.id);
            const isSameOfficer = Boolean(verifierId && user?.id && verifierId === user.id);

            return (
              <Card key={deal.id} padding="md" className="bg-white space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-xs text-ink-muted font-bold">
                        {truncateId(deal.id)}
                      </span>
                      <span className="text-xs text-ink-muted">
                        {deal.buyer?.display_name || 'Buyer'} → {deal.seller?.display_name || 'Seller'}
                      </span>
                      <Badge
                        variant={
                          deal.status === 'PAYMENT_SUBMITTED' || deal.status === 'PAYOUT_PENDING'
                            ? 'warning'
                            : deal.status === 'HELD'
                              ? 'success'
                              : deal.status === 'DISPUTED'
                                ? 'danger'
                                : 'info'
                        }
                        size="sm"
                        dot
                      >
                        {deal.status}
                      </Badge>
                    </div>
                    <Link
                      to={`/deals/${deal.id}`}
                      className="font-bold text-base text-ink hover:underline block line-clamp-1"
                    >
                      {deal.title}
                    </Link>
                    <p className="text-xs text-ink-muted line-clamp-1">
                      Terms: {deal.terms}
                    </p>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0 border-t sm:border-t-0 pt-2 sm:pt-0 border-border">
                    <div className="text-left sm:text-right">
                      <p className="text-[11px] text-ink-muted">
                        {activeTab === 'payouts' ? 'Seller Payout' : 'Total Deposit'}
                      </p>
                      <p className="font-mono font-bold text-base text-ink font-tabular">
                        {formatMoney(
                          activeTab === 'payouts' ? sellerPayout : buyerDeposit,
                          deal.price_currency,
                        )}
                      </p>
                    </div>

                    {deal.status === 'PAYMENT_SUBMITTED' && (
                      <Button size="sm" variant="primary" onClick={() => handleOpenVerify(deal)}>
                        Verify Deposit
                      </Button>
                    )}

                    {['CONFIRMED', 'PAYOUT_PENDING'].includes(deal.status) && !isSameOfficer && (
                      <Button size="sm" variant="primary" onClick={() => handleOpenPayout(deal)}>
                        Disburse Payout
                      </Button>
                    )}

                    {['CONFIRMED', 'PAYOUT_PENDING'].includes(deal.status) && isSameOfficer && (
                      <Badge variant="warning" size="sm">
                        Four-Eyes Locked
                      </Badge>
                    )}

                    {deal.status === 'RELEASED' && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-cream border border-border text-xs font-bold text-ink">
                        <LockKey size={14} /> Disbursed
                      </span>
                    )}

                    {deal.status === 'HELD' && (
                      <Badge variant="success" size="sm">
                        Funds Locked
                      </Badge>
                    )}
                  </div>
                </div>

                {/* Four-Eyes amber callout when Staff A tries to view payout they verified */}
                {['CONFIRMED', 'PAYOUT_PENDING'].includes(deal.status) && isSameOfficer && (
                  <div className="p-2.5 bg-blush border border-ink/20 rounded text-xs text-ink flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5">
                      <LockKey size={16} className="shrink-0" />
                      <span>
                        <strong>Four-Eyes:</strong> switch to <strong>Staff Officer B</strong> to approve payout (you verified this deposit).
                      </span>
                    </span>
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => {
                        signInAsDemo('staffB');
                        showToast.success('Switched to Staff Officer B', 'Four-Eyes payout approval unlocked.');
                      }}
                    >
                      Switch to Staff B
                    </Button>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      {/* VERIFY DEPOSIT DIALOG */}
      {selectedDeal && reviewMode === 'verify' && (
        <Dialog open={true} onOpenChange={() => setReviewMode(null)}>
          <Dialog.Content className="max-w-lg">
            <Dialog.Header>
              <div className="flex items-center gap-2">
                <span className="p-1.5 bg-green rounded text-ink">
                  <ShieldCheck size={20} />
                </span>
                <Dialog.Title>Verify Buyer QR Ph Deposit</Dialog.Title>
              </div>
            </Dialog.Header>

            <Dialog.Description>
              Reconcile the buyer&apos;s submitted receipt against the SAFU trust bank statement.
            </Dialog.Description>

            {(() => {
              const { price, fee, buyerDeposit } = getDealAmounts(selectedDeal);
              return (
                <div className="my-4 space-y-4">
                  <div className="p-3 bg-cream border border-border rounded-md text-xs space-y-1.5">
                    <div className="flex justify-between">
                      <span className="text-ink-muted">Deal Reference:</span>
                      <span className="font-mono font-bold">
                        SAFU-{selectedDeal.id.slice(0, 8).toUpperCase()}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-ink-muted">Item Price:</span>
                      <span className="font-mono font-tabular">
                        {formatMoney(price, selectedDeal.price_currency)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-ink-muted">SAFU Service Fee ({STANDARD_SERVICE_FEE_LABEL}):</span>
                      <span className="font-mono font-tabular">
                        {formatMoney(fee, selectedDeal.price_currency)}
                      </span>
                    </div>
                    <div className="flex justify-between pt-1 border-t border-border font-bold text-sm">
                      <span>Required Deposit:</span>
                      <span className="font-mono text-ink font-tabular">
                        {formatMoney(buyerDeposit, selectedDeal.price_currency)}
                      </span>
                    </div>
                  </div>

                  <div className="p-2 bg-white border border-border rounded text-xs flex items-center justify-between">
                    <span className="text-ink-muted">Simulate Amount Mismatch:</span>
                    <button
                      type="button"
                      onClick={() => setAmountMismatch(!amountMismatch)}
                      className={`px-2 py-0.5 rounded text-xs font-semibold ${
                        amountMismatch ? 'bg-blush text-ink border border-ink' : 'bg-cream text-ink'
                      }`}
                    >
                      {amountMismatch ? 'Mismatch Active' : 'Exact Amount'}
                    </button>
                  </div>

                  {amountMismatch && (
                    <div className="p-3 bg-blush rounded border border-ink/20 text-xs text-ink space-y-1">
                      <p className="font-bold flex items-center gap-1">
                        <WarningCircle size={16} /> Amount Discrepancy Detected
                      </p>
                      <p>Verification is blocked until the buyer matches the exact centavo total.</p>
                    </div>
                  )}

                  <Input
                    label="Confirmed Bank / InstaPay Reference"
                    value={bankRef}
                    onChange={(e) => setBankRef(e.target.value)}
                    hint="Duplicate references across deals are automatically rejected"
                  />

                  <div className="pt-2 border-t border-border">
                    <Input
                      label="Rejection Reason (if rejecting)"
                      placeholder="e.g. Reference not found in bank ledger"
                      value={rejectReason}
                      onChange={(e) => setRejectReason(e.target.value)}
                    />
                  </div>
                </div>
              );
            })()}

            <Dialog.Footer className="flex-col sm:flex-row gap-2">
              <Button variant="danger" onClick={handleRejectPayment} disabled={isProcessing}>
                Reject Receipt
              </Button>
              <div className="flex gap-2">
                <Dialog.Close asChild>
                  <Button variant="secondary">Cancel</Button>
                </Dialog.Close>
                <Button
                  variant="primary"
                  onClick={handleConfirmVerify}
                  disabled={amountMismatch || isProcessing}
                  isLoading={isProcessing}
                >
                  Confirm &amp; Hold Funds
                </Button>
              </div>
            </Dialog.Footer>
          </Dialog.Content>
        </Dialog>
      )}

      {/* DISBURSE PAYOUT DIALOG */}
      {selectedDeal && reviewMode === 'payout' && (
        <Dialog open={true} onOpenChange={() => setReviewMode(null)}>
          <Dialog.Content className="max-w-lg">
            <Dialog.Header>
              <div className="flex items-center gap-2">
                <span className="p-1.5 bg-green rounded text-ink">
                  <CurrencyCircleDollar size={20} />
                </span>
                <Dialog.Title>Disburse Seller Payout</Dialog.Title>
              </div>
            </Dialog.Header>

            <Dialog.Description>
              Transfer 100% of the item price to the seller&apos;s verified QR Ph / InstaPay account.
            </Dialog.Description>

            <div className="my-4 space-y-4">
              {isSameVerifierForSelected && (
                <div className="p-3 bg-blush border border-ink/20 rounded text-xs text-ink space-y-2">
                  <p className="font-bold flex items-center gap-1.5">
                    <LockKey size={16} /> Four-Eyes Compliance Block
                  </p>
                  <p>
                    You verified the buyer&apos;s deposit for this deal. Switch to Staff Officer B to approve payout.
                  </p>
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => signInAsDemo('staffB')}
                  >
                    Switch to Staff Officer B
                  </Button>
                </div>
              )}

              <div className="p-3 bg-cream border border-border rounded-md text-xs space-y-2">
                <div className="flex justify-between items-center">
                  <span className="text-ink-muted">Seller Name:</span>
                  <span className="font-bold">{selectedDeal.seller?.display_name || 'Seller Maria'}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-ink-muted">Destination:</span>
                  <span className="font-semibold">GCash / InstaPay</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-ink-muted">Account Number:</span>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold">
                      {revealedAccount || '•••• •••• 4321'}
                    </span>
                    {!revealedAccount && (
                      <button
                        type="button"
                        onClick={handleRevealSellerAccount}
                        className="text-[11px] underline text-ink flex items-center gap-1 font-semibold hover:text-ink-muted"
                      >
                        <Eye size={14} /> Reveal
                      </button>
                    )}
                  </div>
                </div>
                <div className="flex justify-between pt-2 border-t border-border font-bold text-sm">
                  <span>Seller Payout (100% of Price):</span>
                  <span className="font-mono text-ink font-tabular">
                    {formatMoney(selectedDeal.price_amount, selectedDeal.price_currency)}
                  </span>
                </div>
              </div>

              <Input
                label="Outbound InstaPay / Bank Reference"
                placeholder="e.g. INSTAPAY-2026-993812"
                value={payoutRef}
                onChange={(e) => setPayoutRef(e.target.value)}
                hint="Recorded permanently; payout locks once confirmed"
              />
            </div>

            <Dialog.Footer>
              <Dialog.Close asChild>
                <Button variant="secondary">Cancel</Button>
              </Dialog.Close>
              <Button
                variant="primary"
                onClick={handleConfirmPayout}
                disabled={isSameVerifierForSelected || isProcessing}
                isLoading={isProcessing}
              >
                Confirm Payout Disbursed
              </Button>
            </Dialog.Footer>
          </Dialog.Content>
        </Dialog>
      )}
    </div>
  );
};

export default StaffConsole;
