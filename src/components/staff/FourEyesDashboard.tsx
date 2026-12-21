import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Card, Badge, Button, Input, Select, SelectItem, EmptyState, showToast } from '@/components/ui';
import { useAuth } from '@/hooks/useAuth';
import type { DealWithParticipants } from '@/hooks/useDeals';
import {
  approveFourEyesReviewInStore,
  listDisputesFromStore,
  listFourEyesReviewsFromStore,
  proposeFourEyesReviewInStore,
  subscribeSafuStore,
  transitionDealInStore,
} from '@/lib/safu-store';
import {
  bpsToPercent,
  OUTCOME_LABEL,
  validateProposal,
  DEFAULT_FOUR_EYES_SETTINGS,
  type Outcome,
} from '@/lib/four-eyes';
import { analyzeDisputeCase } from '@/lib/ai-assistant';
import { formatMoney, truncateId } from '@/lib/format';
import {
  Scales,
  Sparkle,
  LockKey,
  CheckCircle,
  XCircle,
  WarningCircle,
} from '@phosphor-icons/react';

interface FourEyesDashboardProps {
  disputeDeals: DealWithParticipants[];
  onUpdated: () => void;
}

export const FourEyesDashboard: React.FC<FourEyesDashboardProps> = ({
  disputeDeals,
  onUpdated,
}) => {
  const { user, signInAsDemo } = useAuth();
  const currentStaffId = user?.id || '';

  const [selectedOutcome, setSelectedOutcome] = useState<Record<string, Outcome>>({});
  const [discountPctInput, setDiscountPctInput] = useState<Record<string, string>>({});
  const [notesInput, setNotesInput] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [, setStoreTick] = useState(0);

  useEffect(() => {
    return subscribeSafuStore(() => setStoreTick((t) => t + 1));
  }, []);

  const disputes = listDisputesFromStore();
  const reviews = listFourEyesReviewsFromStore();

  if (disputeDeals.length === 0) {
    return (
      <Card padding="lg">
        <EmptyState
          icon={<CheckCircle size={48} />}
          title="No Active Disputes"
          description="All escrow transactions are clear. Disputes opened by buyers or sellers will appear here for Four-Eyes review."
        />
      </Card>
    );
  }

  const handlePropose = async (deal: DealWithParticipants, disputeId: string) => {
    const outcome: Outcome = selectedOutcome[deal.id] || 'discount';
    const pctNum = Number(discountPctInput[deal.id] || '10');
    const discountBps = outcome === 'discount' ? Math.round(pctNum * 100) : null;

    const validationErr = validateProposal(
      outcome,
      discountBps,
      false,
      DEFAULT_FOUR_EYES_SETTINGS,
    );
    if (validationErr) {
      showToast.error('Invalid Proposal', validationErr);
      return;
    }

    setBusyId(deal.id);
    try {
      proposeFourEyesReviewInStore({
        disputeId,
        staffId: currentStaffId,
        outcome,
        discountBps,
        notes: notesInput[deal.id]?.trim() || 'Reviewed evidence and benchmark logs.',
      });
      showToast.success(
        'Proposal Submitted',
        'Four-Eyes active: switch to a different staff officer to approve or reject.',
      );
      onUpdated();
    } catch (err: any) {
      showToast.error('Proposal Blocked', err.message);
    } finally {
      setBusyId(null);
    }
  };

  const handleDecision = async (
    deal: DealWithParticipants,
    reviewId: string,
    approve: boolean,
    outcome: Outcome,
  ) => {
    setBusyId(deal.id);
    try {
      approveFourEyesReviewInStore({
        reviewId,
        staffId: currentStaffId,
        approve,
        notes: approve ? 'Co-approved under SAFU Four-Eyes policy.' : 'Rejected — please submit revised ruling.',
      });

      if (approve) {
        if (outcome === 'reject_claim') {
          transitionDealInStore({
            dealId: deal.id,
            targetStatus: 'PAYOUT_PENDING',
            action: 'Four-Eyes Ruling: Claim Rejected (Queued for Seller Payout)',
            actorId: currentStaffId,
            note: 'Two staff officers confirmed seller compliance.',
          });
        } else if (outcome === 'full_refund') {
          transitionDealInStore({
            dealId: deal.id,
            targetStatus: 'REFUNDED',
            action: 'Four-Eyes Ruling: Full Refund to Buyer',
            actorId: currentStaffId,
            note: 'Defect confirmed under SAFU Four-Eyes review.',
          });
        } else {
          transitionDealInStore({
            dealId: deal.id,
            targetStatus: 'PAYOUT_PENDING',
            action: `Four-Eyes Ruling Approved: ${OUTCOME_LABEL[outcome]}`,
            actorId: currentStaffId,
            note: 'Dispute resolved by two distinct staff officers.',
          });
        }
      }

      showToast.success(
        approve ? 'Four-Eyes Ruling Approved!' : 'Proposal Rejected',
        approve ? 'Escrow decision recorded.' : 'First officer may submit a new proposal.',
      );
      onUpdated();
    } catch (err: any) {
      showToast.error('Four-Eyes Check Failed', err.message);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      {disputeDeals.map((deal) => {
        const disputeRecord = disputes.find((d) => d.deal_id === deal.id);
        const disputeId = disputeRecord?.id || `dsp-virtual-${deal.id}`;
        const latestReview = reviews.find((r) => r.dispute_id === disputeId) || null;
        const openReview =
          latestReview && latestReview.approval_decision === null ? latestReview : null;
        const isSameProposer = Boolean(openReview && openReview.proposed_by === currentStaffId);
        const activeOutcome: Outcome = selectedOutcome[deal.id] || 'discount';

        const aiRec = analyzeDisputeCase({
          dealTitle: deal.title,
          agreedTerms: deal.terms,
          disputeReason: disputeRecord?.issue_type || 'undisclosed defect',
          disputeDetails: disputeRecord?.reason || deal.description || '',
          hasDeliveryProof: Boolean(deal.waybill_number || deal.delivered_at),
        });

        return (
          <Card key={deal.id} padding="md" className="bg-white space-y-4 border-2 border-blush">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-border pb-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-mono text-xs text-ink-muted font-bold">
                    {truncateId(deal.id)}
                  </span>
                  <Badge variant="danger" size="sm" dot>
                    DISPUTED
                  </Badge>
                  <Badge variant="warning" size="sm">
                    Four-Eyes Required
                  </Badge>
                </div>
                <Link
                  to={`/deals/${deal.id}`}
                  className="font-bold text-base text-ink hover:underline block"
                >
                  {deal.title}
                </Link>
                {disputeRecord && (
                  <p className="text-xs text-ink-muted">
                    Issue: <strong className="text-ink">{disputeRecord.issue_type || 'dispute'}</strong> — {disputeRecord.reason}
                  </p>
                )}
              </div>
              <div className="text-left sm:text-right shrink-0">
                <p className="text-[11px] text-ink-muted">Frozen Amount</p>
                <p className="font-mono font-bold text-base text-ink font-tabular">
                  {formatMoney(deal.price_amount, deal.price_currency)}
                </p>
              </div>
            </div>

            {/* AI Dispute Recommendation Card */}
            <div className="p-3 bg-lime/50 border border-ink/20 rounded-md text-xs space-y-1">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <p className="font-bold text-ink flex items-center gap-1.5">
                  <Sparkle size={16} weight="fill" /> AI Dispute Recommendation
                </p>
                <Badge variant="info" size="sm">
                  {aiRec.recommendedAction.replace(/_/g, ' ')} · {aiRec.confidenceScore}% conf.
                </Badge>
              </div>
              <p className="text-ink">{aiRec.rationale}</p>
              <p className="text-ink-muted italic">{aiRec.suggestedTerms}</p>
            </div>

            {/* Open Four-Eyes Proposal awaiting second officer */}
            {openReview ? (
              <div className="p-3 bg-cream border border-border rounded-md space-y-3 text-xs">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <p className="font-bold text-ink flex items-center gap-1.5">
                    <Scales size={16} /> Pending Second Staff Approval
                  </p>
                  <Badge variant="warning" size="sm">
                    Proposed by #{openReview.proposed_by.slice(0, 8)}
                  </Badge>
                </div>
                <p className="text-ink">
                  Outcome: <strong>{OUTCOME_LABEL[openReview.proposed_outcome]}</strong>
                  {openReview.proposed_discount_bps !== null && (
                    <> ({bpsToPercent(openReview.proposed_discount_bps)} discount)</>
                  )}
                </p>
                {openReview.proposed_notes && (
                  <p className="text-ink-muted">Notes: {openReview.proposed_notes}</p>
                )}

                {isSameProposer ? (
                  <div className="p-3 bg-blush border border-ink/20 rounded-md flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-start gap-2 text-ink">
                      <LockKey size={18} className="shrink-0 mt-0.5" />
                      <span>
                        <strong>Four-Eyes:</strong> You proposed this ruling. Switch to{' '}
                        <strong>Staff Officer B</strong> to approve or reject it.
                      </span>
                    </div>
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => {
                        signInAsDemo('staffB');
                        showToast.success('Switched to Staff Officer B', 'You may now review and co-approve this ruling.');
                      }}
                    >
                      Switch to Staff B
                    </Button>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="primary"
                      leftIcon={<CheckCircle size={14} />}
                      isLoading={busyId === deal.id}
                      onClick={() =>
                        handleDecision(deal, openReview.id, true, openReview.proposed_outcome)
                      }
                    >
                      Approve Ruling (Four-Eyes)
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      leftIcon={<XCircle size={14} />}
                      isLoading={busyId === deal.id}
                      onClick={() =>
                        handleDecision(deal, openReview.id, false, openReview.proposed_outcome)
                      }
                    >
                      Reject Proposal
                    </Button>
                  </div>
                )}
              </div>
            ) : (
              /* Proposal Form (Staff Officer A) */
              <div className="p-3 bg-cream border border-border rounded-md space-y-3 text-xs">
                <p className="font-bold text-ink flex items-center gap-1.5">
                  <WarningCircle size={16} /> Step 1: Propose Dispute Ruling
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Select
                    label="Proposed Outcome"
                    value={activeOutcome}
                    onValueChange={(v) =>
                      setSelectedOutcome((prev) => ({ ...prev, [deal.id]: v as Outcome }))
                    }
                  >
                    <SelectItem value="discount">Approve Partial Discount (1%–20%)</SelectItem>
                    <SelectItem value="reject_claim">Reject Claim (Release to Seller)</SelectItem>
                    <SelectItem value="return_ordered">Order Return (Undisclosed Defect)</SelectItem>
                    <SelectItem value="full_refund">Full Refund to Buyer</SelectItem>
                  </Select>

                  {activeOutcome === 'discount' && (
                    <Input
                      label="Discount % (Max 20%)"
                      type="number"
                      min={1}
                      max={20}
                      step={1}
                      value={discountPctInput[deal.id] ?? '10'}
                      onChange={(e) =>
                        setDiscountPctInput((prev) => ({ ...prev, [deal.id]: e.target.value }))
                      }
                    />
                  )}
                </div>
                <Input
                  label="Staff Arbitration Notes"
                  placeholder="Cite proof-videos, serial match, FurMark/CrystalDiskInfo logs..."
                  value={notesInput[deal.id] ?? ''}
                  onChange={(e) =>
                    setNotesInput((prev) => ({ ...prev, [deal.id]: e.target.value }))
                  }
                />
                <Button
                  size="sm"
                  variant="primary"
                  isLoading={busyId === deal.id}
                  onClick={() => handlePropose(deal, disputeId)}
                >
                  Submit Proposal for Four-Eyes Approval
                </Button>
              </div>
            )}
          </Card>
        );
      })}
    </div>
  );
};

export default FourEyesDashboard;
