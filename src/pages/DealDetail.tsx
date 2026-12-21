import React, { useMemo, useState } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { useDeal, useTransitionDeal, useConfirmReceipt } from '@/hooks/useDeal';
import { useAuth } from '@/hooks/useAuth';
import {
  Card,
  Badge,
  Button,
  Dialog,
  Timeline,
  Skeleton,
  ErrorState,
  showToast,
} from '@/components/ui';
import { DeliveryProofForm } from '@/components/deal/DeliveryProofForm';
import { ConfirmReceiptDialog } from '@/components/deal/ConfirmReceiptDialog';
import { InspectionSlaCard } from '@/components/deal/InspectionSlaCard';
import { LiveRecorder } from '@/components/video/LiveRecorder';
import { VideoEvidenceDialog } from '@/components/video/VideoEvidenceDialog';
import { ReportIssueDialog } from '@/components/dispute/ReportIssueDialog';
import { DisputePanel } from '@/components/dispute/DisputePanel';
import { STATUS_META } from '@/lib/state-machine';
import {
  formatMoney,
  formatDate,
  getDealAmounts,
  truncateId,
  STANDARD_SERVICE_FEE_LABEL,
} from '@/lib/format';
import { analyzeDealRisk } from '@/lib/ai-assistant';
import {
  ShieldCheck,
  Package,
  CheckCircle,
  Handshake,
  WarningCircle,
  Truck,
  XCircle,
  Sparkle,
  VideoCamera,
  FilmStrip,
  Compass,
  ArrowRight,
  LockKey,
} from '@phosphor-icons/react';

export const DealDetail: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const { data: deal, isLoading, error, refetch } = useDeal(id);
  const transitionMutation = useTransitionDeal(id || '');
  const confirmReceiptMutation = useConfirmReceipt(id || '');

  const [deliveryDrawerOpen, setDeliveryDrawerOpen] = useState(false);
  const [approvePayoutOpen, setApprovePayoutOpen] = useState(false);
  const [reportIssueOpen, setReportIssueOpen] = useState(false);
  const [liveRecorderOpen, setLiveRecorderOpen] = useState(false);
  const [unboxingUploadOpen, setUnboxingUploadOpen] = useState(false);
  const [cancelDialogOpen, setCancelDialogOpen] = useState(false);

  const riskAssessment = useMemo(() => {
    return deal ? analyzeDealRisk(deal) : null;
  }, [deal]);

  if (isLoading) {
    return (
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="flex justify-between items-center">
          <Skeleton height="32px" width="40%" />
          <Skeleton height="32px" width="20%" />
        </div>
        <Skeleton.Card />
        <Skeleton.Card />
      </div>
    );
  }

  if (error || !deal) {
    return (
      <div className="max-w-md mx-auto py-12">
        <ErrorState
          title="Deal Not Found"
          description="Unable to load transaction details. The deal may have been reset or removed."
          onRetry={() => refetch()}
          onGoHome={() => navigate('/')}
        />
      </div>
    );
  }

  const statusMeta = STATUS_META[deal.status];
  const { price, fee, buyerDeposit, sellerPayout } = getDealAmounts(deal);

  // Strict role gating (DEF-02)
  const roleFromProfile = profile?.role;
  const isStaff = roleFromProfile === 'staff' || roleFromProfile === 'admin';
  const isSeller = !isStaff && Boolean(user?.id === deal.seller_id || roleFromProfile === 'seller');
  const isBuyer = !isStaff && !isSeller;
  const negotiationRole: 'buyer' | 'seller' | null = isSeller ? 'seller' : isBuyer ? 'buyer' : null;
  const displayRole = isStaff ? 'STAFF' : isSeller ? 'SELLER' : 'BUYER';

  const handleConfirmReceipt = async () => {
    try {
      await confirmReceiptMutation.mutateAsync({
        actorId: user?.id || deal.buyer_id,
        note: 'Buyer confirmed physical receipt; 24h unboxing & 7-day hardware warranty SLA verified.',
      });
      showToast.success(
        'Physical Receipt Confirmed',
        'Run FurMark, CrystalDiskInfo, and Battery Report before approving payout.',
      );
      await refetch();
    } catch (err: any) {
      showToast.error('Could not confirm receipt', err.message);
    }
  };

  const handleSimulateAutoRelease = async () => {
    try {
      await transitionMutation.mutateAsync({
        targetStatus: 'PAYOUT_PENDING',
        action: 'Demo: 7-Day Warranty Expired — Auto-Release Queued',
        actorId: user?.id || deal.buyer_id,
        note: 'Simulated 7-day warranty auto-release with no open dispute. Queued for Four-Eyes Staff Officer B disbursement.',
      });
      showToast.success(
        'Auto-Release Triggered!',
        'Deal moved to PAYOUT_PENDING. Switch to Staff Officer B to disburse.',
      );
      await refetch();
    } catch (err: any) {
      showToast.error('Simulation failed', err.message);
    }
  };

  const handleConfirmCancel = async () => {
    try {
      await transitionMutation.mutateAsync({
        targetStatus: 'CANCELLED',
        action: 'Deal Cancelled by Participant',
        actorId: user?.id ?? null,
        note: 'Cancelled prior to escrow funding.',
      });
      setCancelDialogOpen(false);
      showToast.info('Deal Cancelled', 'The transaction has been cancelled.');
      await refetch();
    } catch (err: any) {
      showToast.error('Cancellation Failed', err.message);
    }
  };

  // Next Step Guided Banner copy
  let nextStepText = statusMeta.description;
  let nextStepCta: React.ReactNode = null;

  if (deal.status === 'CREATED') {
    if (isBuyer) {
      nextStepText = 'Next step: Scan the SAFU QR Ph code and submit your bank reference to fund escrow.';
      nextStepCta = (
        <Link to={`/deals/${deal.id}/pay`}>
          <Button size="sm" variant="primary" rightIcon={<ArrowRight size={14} />}>
            Pay via QR Ph
          </Button>
        </Link>
      );
    } else if (isSeller) {
      nextStepText = 'Waiting for Buyer Alex to deposit funds into SAFU escrow before shipping.';
    }
  } else if (deal.status === 'PAYMENT_SUBMITTED') {
    if (isStaff) {
      nextStepText = 'Action needed: Review and verify this buyer deposit in Staff Console → Verify Deposits.';
      nextStepCta = (
        <Link to="/staff">
          <Button size="sm" variant="primary" rightIcon={<ArrowRight size={14} />}>
            Open Staff Console
          </Button>
        </Link>
      );
    } else {
      nextStepText = 'Payment proof submitted. Switch to Staff Officer A in the header to verify the deposit.';
    }
  } else if (deal.status === 'PAYMENT_REJECTED') {
    nextStepText = isBuyer
      ? 'Your previous payment proof was rejected. Re-check your receipt and resubmit.'
      : 'Payment proof was rejected. Waiting for buyer to resubmit.';
    if (isBuyer) {
      nextStepCta = (
        <Link to={`/deals/${deal.id}/pay`}>
          <Button size="sm" variant="danger">
            Resubmit Proof
          </Button>
        </Link>
      );
    }
  } else if (deal.status === 'HELD') {
    if (isSeller) {
      nextStepText = 'Escrow funds are locked & protected. Record a live proof video (with 4-char challenge code), then mark as delivered with tracking.';
    } else if (isBuyer) {
      nextStepText = 'Funds are protected in SAFU escrow. Waiting for Seller Maria to record proof video and ship via insured courier.';
    } else {
      nextStepText = 'Funds verified & held. Seller may now record proof video and dispatch the unit.';
    }
  } else if (deal.status === 'DELIVERED') {
    if (isBuyer) {
      nextStepText = deal.received_at
        ? 'Receipt confirmed! Complete your 24h unboxing proof & 7-day hardware checks, then approve payout (or report an issue).'
        : 'Step 1: Click Confirm Receipt when the parcel arrives. Step 2: Upload 24h unboxing video & verify hardware before approving payout.';
    } else if (isSeller) {
      nextStepText = 'Item marked delivered. Buyer has 24h to upload unboxing proof and 7 days to inspect hardware.';
    }
  } else if (deal.status === 'PAYOUT_PENDING' || deal.status === 'CONFIRMED') {
    if (isStaff) {
      nextStepText = 'Four-Eyes Payout Ready: Staff Officer B must approve outbound transfer in Staff Console → Seller Payouts.';
      nextStepCta = (
        <Link to="/staff">
          <Button size="sm" variant="primary" rightIcon={<ArrowRight size={14} />}>
            Disburse Payout
          </Button>
        </Link>
      );
    } else {
      nextStepText = 'Queued for Four-Eyes disbursement. Switch to Staff Officer B in the header to complete the seller payout.';
    }
  } else if (deal.status === 'DISPUTED') {
    nextStepText = isStaff
      ? 'Dispute active! Review buyer/seller offers and AI recommendation in Staff Console → Four-Eyes Disputes.'
      : 'Escrow funds are frozen. Use the Dispute Negotiation panel below to agree on a 1%–20% discount or escalate to staff.';
  } else if (deal.status === 'RELEASED') {
    nextStepText = 'Deal completed & funds disbursed. Payout is permanently locked.';
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      {/* Top Breadcrumb & Status Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <Link to="/" className="text-xs text-ink-muted hover:text-ink underline">
              Dashboard
            </Link>
            <span className="text-xs text-ink-light">/</span>
            <span className="text-xs font-mono font-medium text-ink">
              {truncateId(deal.id)}
            </span>
            <Badge variant={statusMeta.badgeVariant} size="sm" dot>
              {statusMeta.label}
            </Badge>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-ink font-sans">
            {deal.title}
          </h1>
        </div>

        <div className="text-left sm:text-right shrink-0">
          <p className="text-xs text-ink-muted">Item Price</p>
          <p className="font-mono font-bold text-2xl text-ink font-tabular">
            {formatMoney(price, deal.price_currency)}
          </p>
          <p className="text-[11px] font-mono text-ink-muted">
            +{STANDARD_SERVICE_FEE_LABEL} fee ({formatMoney(fee, deal.price_currency)})
          </p>
        </div>
      </div>

      {/* Next Step Guided Banner */}
      <div className="p-4 bg-lime/70 border border-ink/20 rounded-md flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 text-xs text-ink">
          <Compass size={20} weight="duotone" className="shrink-0 mt-0.5" />
          <div>
            <p className="font-bold uppercase tracking-wide text-[10px] text-ink-muted">
              Next Step ({displayRole})
            </p>
            <p className="font-medium text-sm text-ink">{nextStepText}</p>
          </div>
        </div>
        {nextStepCta && <div className="shrink-0">{nextStepCta}</div>}
      </div>

      {/* Grid: Main Column & Action Sidebar */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="md:col-span-2 space-y-6">
          {/* Active Dispute Negotiation Panel (DEF-04 persistent) */}
          {deal.status === 'DISPUTED' && (
            <DisputePanel deal={deal} role={negotiationRole} />
          )}

          {/* 24h Unboxing + 7-Day Hardware Warranty SLA Card */}
          {deal.delivered_at && (
            <InspectionSlaCard
              deal={deal}
              userId={user?.id}
              isBuyer={isBuyer}
              onOpenUnboxingUpload={isBuyer ? () => setUnboxingUploadOpen(true) : undefined}
              onSimulateAutoRelease={isBuyer ? handleSimulateAutoRelease : undefined}
              isSimulating={transitionMutation.isPending}
            />
          )}

          {/* Recorded Video Evidence Vault */}
          <Card padding="md" className="bg-white space-y-3">
            <Card.Header>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h3 className="font-bold text-sm text-ink flex items-center gap-2">
                  <FilmStrip size={18} /> Verification Videos (<code>proof-videos</code>)
                </h3>
                <Badge variant="info" size="sm">
                  {deal.videos?.length || 0} saved
                </Badge>
              </div>
            </Card.Header>
            <Card.Body className="space-y-2 text-xs">
              {!deal.videos || deal.videos.length === 0 ? (
                <p className="text-ink-muted">
                  No verification videos uploaded yet. Seller live proof requires a 4-character challenge code; buyer unboxing proof is due within 24h of delivery.
                </p>
              ) : (
                deal.videos.map((v) => (
                  <div
                    key={v.id}
                    className="p-2.5 bg-cream border border-border rounded flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <p className="font-semibold text-ink capitalize">
                        {v.kind.replace('_', ' ').replace('-', ' ')}{' '}
                        {v.code && (
                          <span className="ml-1 font-mono bg-lime px-1.5 py-0.5 rounded text-[10px] border border-ink/15">
                            CODE: {v.code}
                          </span>
                        )}
                      </p>
                      <p className="text-[11px] font-mono text-ink-muted truncate">
                        SHA-256: {v.fingerprintSha256.slice(0, 16)}… · {(v.sizeBytes / (1024 * 1024)).toFixed(2)} MB
                      </p>
                    </div>
                    <Badge variant="success" size="sm">
                      {v.status === 'uploaded' ? 'Cloud Vault' : 'Local Vault'}
                    </Badge>
                  </div>
                ))
              )}
            </Card.Body>
          </Card>

          {/* Status Timeline */}
          <Card padding="md" className="bg-white">
            <Card.Header>
              <h3 className="font-bold text-sm text-ink">Escrow State Timeline</h3>
            </Card.Header>
            <Card.Body>
              <Timeline>
                {deal.timeline.map((step, idx) => {
                  const isLast = idx === deal.timeline.length - 1;
                  return (
                    <Timeline.Item
                      key={step.id}
                      icon={
                        step.to_status === 'HELD' ? (
                          <ShieldCheck size={16} />
                        ) : step.to_status === 'DELIVERED' ? (
                          <Package size={16} />
                        ) : step.to_status === 'CONFIRMED' || step.to_status === 'RELEASED' ? (
                          <CheckCircle size={16} />
                        ) : (
                          <Handshake size={16} />
                        )
                      }
                      title={step.action}
                      description={step.note || STATUS_META[step.to_status].description}
                      timestamp={formatDate(step.created_at)}
                      status={isLast ? 'current' : 'completed'}
                    />
                  );
                })}
                {!statusMeta.isTerminal && deal.status !== 'PAYOUT_PENDING' && (
                  <Timeline.Item
                    icon={<CheckCircle size={16} />}
                    title={
                      deal.status === 'CREATED'
                        ? 'QR Ph Deposit & Verification'
                        : deal.status === 'HELD'
                          ? 'Live Proof Video & Delivery'
                          : deal.status === 'DELIVERED'
                            ? 'Hardware Inspection & Payout Approval'
                            : 'Next Escrow Milestone'
                    }
                    description="Awaiting next authorized action"
                    timestamp="Pending"
                    status="upcoming"
                  />
                )}
              </Timeline>
            </Card.Body>
          </Card>

          {/* Delivery Proof Card */}
          {deal.deliveryProofs.length > 0 && (
            <Card padding="md" className="bg-white border border-border">
              <Card.Header>
                <div className="flex items-center gap-2">
                  <Truck size={20} className="text-ink" />
                  <h3 className="font-bold text-sm text-ink">Delivery Proof Details</h3>
                </div>
              </Card.Header>
              <Card.Body className="space-y-2 text-xs">
                <div className="flex justify-between py-1 border-b border-border/50">
                  <span className="text-ink-muted">Delivered Timestamp:</span>
                  <span className="font-mono text-ink">{formatDate(deal.delivered_at)}</span>
                </div>
                <div className="flex justify-between py-1 border-b border-border/50">
                  <span className="text-ink-muted">Courier / Tracking:</span>
                  <span className="font-mono font-bold text-ink">
                    {deal.deliveryProofs[0]?.tracking_number || deal.waybill_number || 'Pending'}
                  </span>
                </div>
                {deal.deliveryProofs[0]?.carrier && (
                  <div className="flex justify-between py-1 border-b border-border/50">
                    <span className="text-ink-muted">Carrier:</span>
                    <span className="text-ink">{deal.deliveryProofs[0].carrier}</span>
                  </div>
                )}
                {deal.deliveryProofs[0]?.notes && (
                  <p className="text-ink-muted pt-1">Notes: {deal.deliveryProofs[0].notes}</p>
                )}
              </Card.Body>
            </Card>
          )}

          {/* Transaction Terms & Description */}
          <Card padding="md" className="bg-white space-y-4">
            <Card.Header>
              <h3 className="font-bold text-sm text-ink">Agreed Escrow Terms</h3>
            </Card.Header>
            <Card.Body className="space-y-3 text-sm">
              <div>
                <p className="text-xs font-semibold text-ink-muted uppercase">Description</p>
                <p className="text-ink mt-0.5">{deal.description || 'No additional description provided.'}</p>
              </div>
              <div className="pt-2 border-t border-border">
                <p className="text-xs font-semibold text-ink-muted uppercase">Inspection &amp; Acceptance Terms</p>
                <p className="text-ink mt-0.5">{deal.terms}</p>
              </div>
            </Card.Body>
          </Card>

          {/* AI Escrow Safety & Scam Screener */}
          {riskAssessment && (
            <Card padding="md" className="space-y-3 bg-white border border-border">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2">
                  <span className="p-1.5 bg-lime rounded text-ink">
                    <Sparkle size={18} weight="fill" />
                  </span>
                  <div>
                    <h3 className="font-bold text-sm text-ink">AI Escrow Risk &amp; Safety Screener</h3>
                    <p className="text-xs text-ink-muted">Automated scam pattern &amp; warranty clause audit</p>
                  </div>
                </div>
                <Badge
                  variant={
                    riskAssessment.riskLevel === 'LOW'
                      ? 'success'
                      : riskAssessment.riskLevel === 'MODERATE'
                        ? 'warning'
                        : 'danger'
                  }
                  size="sm"
                >
                  {riskAssessment.riskLevel} RISK • {riskAssessment.trustScore}% TRUST
                </Badge>
              </div>

              <div className="text-xs space-y-1.5 pt-2 border-t border-border">
                {riskAssessment.positiveSignals.map((signal, idx) => (
                  <p key={idx} className="flex items-center gap-2 text-ink">
                    <CheckCircle size={14} className="text-ink shrink-0" weight="fill" />
                    <span>{signal}</span>
                  </p>
                ))}
                {riskAssessment.riskFactors.map((factor, idx) => (
                  <p key={idx} className="flex items-center gap-2 text-ink-muted">
                    <WarningCircle size={14} className="text-ink shrink-0" weight="fill" />
                    <span>{factor}</span>
                  </p>
                ))}
                {riskAssessment.recommendations.map((rec, idx) => (
                  <p key={idx} className="text-[11px] text-ink-muted italic pl-5">
                    Tip: {rec}
                  </p>
                ))}
              </div>
            </Card>
          )}
        </div>

        {/* Right Column: Role-Gated Participant Actions (DEF-02) */}
        <div className="space-y-4">
          <Card padding="md" className="space-y-4 bg-white">
            <h3 className="font-bold text-sm text-ink">Authorized Actions</h3>

            <div className="p-3 bg-cream border border-border rounded-md text-xs space-y-1">
              <p className="text-ink-muted">Active Persona:</p>
              <p className="font-bold text-ink flex items-center justify-between gap-2">
                <span className="truncate">{profile?.display_name || user?.email || 'Buyer Alex'}</span>
                <Badge variant="info" size="sm">
                  {displayRole}
                </Badge>
              </p>
            </div>

            <div className="space-y-2">
              {/* CREATED: Buyer ONLY pays */}
              {deal.status === 'CREATED' && isBuyer && (
                <Link to={`/deals/${deal.id}/pay`} className="block">
                  <Button variant="primary" fullWidth size="lg">
                    Deposit Escrow Funds
                  </Button>
                </Link>
              )}

              {/* PAYMENT_REJECTED: Buyer ONLY resubmits */}
              {deal.status === 'PAYMENT_REJECTED' && isBuyer && (
                <Link to={`/deals/${deal.id}/pay`} className="block">
                  <Button variant="primary" fullWidth size="lg">
                    Resubmit Payment Proof
                  </Button>
                </Link>
              )}

              {/* HELD: Seller ONLY records live proof video & marks delivered */}
              {deal.status === 'HELD' && isSeller && (
                <>
                  <Button
                    variant="secondary"
                    fullWidth
                    leftIcon={<VideoCamera size={18} />}
                    onClick={() => setLiveRecorderOpen(true)}
                  >
                    Record Proof Video
                  </Button>
                  <Button
                    variant="primary"
                    fullWidth
                    size="lg"
                    leftIcon={<Truck size={18} />}
                    onClick={() => setDeliveryDrawerOpen(true)}
                  >
                    Mark as Delivered
                  </Button>
                </>
              )}

              {/* DELIVERED: Buyer ONLY confirms receipt, uploads unboxing, approves payout, reports issue */}
              {deal.status === 'DELIVERED' && isBuyer && (
                <>
                  {!deal.received_at && (
                    <Button
                      variant="secondary"
                      fullWidth
                      leftIcon={<Package size={18} />}
                      isLoading={confirmReceiptMutation.isPending}
                      onClick={handleConfirmReceipt}
                    >
                      Confirm Receipt
                    </Button>
                  )}

                  <Button
                    variant="secondary"
                    fullWidth
                    leftIcon={<FilmStrip size={18} />}
                    onClick={() => setUnboxingUploadOpen(true)}
                  >
                    Upload Unboxing Video
                  </Button>

                  <Button
                    variant="primary"
                    fullWidth
                    size="lg"
                    leftIcon={<CheckCircle size={18} />}
                    onClick={() => setApprovePayoutOpen(true)}
                  >
                    Approve Payout
                  </Button>

                  <Button
                    variant="danger"
                    fullWidth
                    leftIcon={<WarningCircle size={18} />}
                    onClick={() => setReportIssueOpen(true)}
                  >
                    Report an Issue
                  </Button>
                </>
              )}

              {/* CREATED: Cancel via accessible Radix Dialog (DEF-08) */}
              {deal.status === 'CREATED' && (isBuyer || isSeller || isStaff) && (
                <Button
                  variant="ghost"
                  fullWidth
                  leftIcon={<XCircle size={16} />}
                  onClick={() => setCancelDialogOpen(true)}
                >
                  Cancel Deal
                </Button>
              )}

              {/* HELD: Buyer can raise dispute */}
              {deal.status === 'HELD' && isBuyer && (
                <Link to={`/deals/${deal.id}/dispute`} className="block">
                  <Button variant="danger" fullWidth leftIcon={<WarningCircle size={18} />}>
                    Raise Dispute
                  </Button>
                </Link>
              )}

              {/* STAFF quick link */}
              {isStaff && ['PAYMENT_SUBMITTED', 'PAYOUT_PENDING', 'CONFIRMED', 'DISPUTED'].includes(deal.status) && (
                <Link to="/staff" className="block">
                  <Button variant="primary" fullWidth>
                    Open in Staff Console
                  </Button>
                </Link>
              )}

              {/* RELEASED terminal lock badge */}
              {deal.status === 'RELEASED' && (
                <div className="p-3 bg-cream border border-border rounded text-xs text-ink flex items-center gap-2">
                  <LockKey size={16} className="shrink-0" />
                  <span>
                    <strong>Disbursed &amp; Locked.</strong> Ref: {deal.payout_ref || 'Completed'}
                  </span>
                </div>
              )}

              {/* Informative waiting state when no direct action for current role */}
              {((deal.status === 'CREATED' && isSeller) ||
                (deal.status === 'HELD' && isBuyer) ||
                (deal.status === 'DELIVERED' && isSeller) ||
                (deal.status === 'PAYMENT_SUBMITTED' && !isStaff) ||
                (deal.status === 'PAYOUT_PENDING' && !isStaff)) && (
                <p className="text-xs text-ink-muted bg-cream/70 p-2.5 rounded border border-border">
                  No action required from <strong>{displayRole}</strong> right now. Use the persona switcher in the header to test the next party&apos;s step.
                </p>
              )}
            </div>
          </Card>

          {/* Locked 2.5% Fee Summary */}
          <Card padding="md" className="space-y-2.5 text-xs bg-white">
            <div className="flex items-center justify-between">
              <h4 className="font-bold text-ink uppercase tracking-wider text-[11px]">
                Fee Summary
              </h4>
              <Badge variant="success" size="sm">
                {STANDARD_SERVICE_FEE_LABEL}
              </Badge>
            </div>
            <div className="flex justify-between">
              <span className="text-ink-muted">Item Price:</span>
              <span className="font-mono font-medium font-tabular">
                {formatMoney(price, deal.price_currency)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-ink-muted">SAFU Fee ({STANDARD_SERVICE_FEE_LABEL}):</span>
              <span className="font-mono font-medium font-tabular">
                {formatMoney(fee, deal.price_currency)}
              </span>
            </div>
            <div className="flex justify-between pt-2 border-t border-border font-bold text-sm">
              <span>Buyer Deposit:</span>
              <span className="font-mono text-ink font-tabular">
                {formatMoney(buyerDeposit, deal.price_currency)}
              </span>
            </div>
            <div className="flex justify-between text-ink-muted">
              <span>Seller Payout:</span>
              <span className="font-mono font-semibold text-ink font-tabular">
                {formatMoney(sellerPayout, deal.price_currency)}
              </span>
            </div>
          </Card>
        </div>
      </div>

      {/* Modals / Dialogs */}
      <DeliveryProofForm
        dealId={deal.id}
        actorId={user?.id}
        open={deliveryDrawerOpen}
        onOpenChange={setDeliveryDrawerOpen}
        onSuccess={() => refetch()}
      />

      <ConfirmReceiptDialog
        deal={deal}
        actorId={user?.id}
        open={approvePayoutOpen}
        onOpenChange={setApprovePayoutOpen}
        onSuccess={() => refetch()}
      />

      <ReportIssueDialog
        deal={deal}
        open={reportIssueOpen}
        onOpenChange={setReportIssueOpen}
      />

      <LiveRecorder
        dealId={deal.id}
        userId={user?.id}
        open={liveRecorderOpen}
        onOpenChange={setLiveRecorderOpen}
        onUploaded={() => refetch()}
      />

      <VideoEvidenceDialog
        dealId={deal.id}
        userId={user?.id}
        kind="unboxing"
        open={unboxingUploadOpen}
        onOpenChange={setUnboxingUploadOpen}
        onUploaded={() => refetch()}
      />

      {/* Accessible Cancel Deal Confirmation Dialog (replaces window.confirm — DEF-08) */}
      <Dialog open={cancelDialogOpen} onOpenChange={setCancelDialogOpen}>
        <Dialog.Content className="max-w-md">
          <Dialog.Header>
            <Dialog.Title>Cancel this escrow deal?</Dialog.Title>
          </Dialog.Header>
          <Dialog.Description>
            This will permanently cancel <strong>{deal.title}</strong> before escrow funding. This action cannot be undone.
          </Dialog.Description>
          <Dialog.Footer>
            <Dialog.Close asChild>
              <Button variant="secondary" disabled={transitionMutation.isPending}>
                Keep Deal
              </Button>
            </Dialog.Close>
            <Button
              variant="danger"
              isLoading={transitionMutation.isPending}
              onClick={handleConfirmCancel}
            >
              Yes, Cancel Deal
            </Button>
          </Dialog.Footer>
        </Dialog.Content>
      </Dialog>
    </div>
  );
};

export default DealDetail;
