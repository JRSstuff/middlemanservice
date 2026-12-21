import React, { useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Card, Input, Button, showToast } from '@/components/ui';
import { useTransitionDeal, useDeal } from '@/hooks/useDeal';
import { useAuth } from '@/hooks/useAuth';
import { saveNegotiationInStore } from '@/lib/safu-store';
import { responseDeadline } from '@/lib/dispute-rules';
import { WarningCircle } from '@phosphor-icons/react';

export const Dispute: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const dealId = id || '22222222-2222-2222-2222-222222222222';
  const navigate = useNavigate();
  const { user } = useAuth();
  const { data: deal } = useDeal(dealId);
  const transitionMutation = useTransitionDeal(dealId);

  const [reason, setReason] = useState('');
  const [details, setDetails] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason || reason.trim().length < 5) {
      showToast.error('Reason Required', 'Please enter a clear explanation (minimum 5 characters).');
      return;
    }

    setIsSubmitting(true);
    try {
      const nowIso = new Date().toISOString();
      const actorId = user?.id || '00000000-0000-0000-0000-000000000001';
      await transitionMutation.mutateAsync({
        targetStatus: 'DISPUTED',
        action: 'Participant Lodged Dispute',
        actorId,
        note: `${reason.trim()}${details.trim() ? `: ${details.trim()}` : ''}`,
        metadata: { reason: reason.trim(), details: details.trim() },
      });

      saveNegotiationInStore({
        id: `neg-${dealId}-${Date.now()}`,
        disputeId: `dsp-${dealId}-${Date.now()}`,
        dealId,
        issueType: 'undisclosed_defect',
        description: `${reason.trim()}${details.trim() ? ` — ${details.trim()}` : ''}`,
        raisedBy: actorId,
        createdAt: nowIso,
        status: 'escalated',
        offers: [],
        respondBy: responseDeadline(new Date(nowIso)),
        agreedPct: null,
        escalationReason: 'buyer_requested',
      });

      showToast.error('Dispute Lodged', 'Escrow funds are now frozen pending SAFU Four-Eyes staff review.');
      navigate(`/deals/${dealId}`);
    } catch (err: any) {
      showToast.error('Dispute Failed', err.message || 'Could not register dispute.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="max-w-xl mx-auto space-y-6">
      <div className="border-b border-border pb-4">
        <h1 className="text-2xl font-bold tracking-tight text-ink">Report a Problem / Dispute</h1>
        <p className="text-sm text-ink-muted">
          Lodging a dispute freezes all payouts until negotiation or SAFU Four-Eyes staff review completes.
        </p>
      </div>

      <Card padding="lg" className="space-y-4 bg-white">
        <div className="p-3 bg-blush rounded-md border border-ink/20 flex items-center gap-3">
          <WarningCircle size={28} className="text-ink shrink-0" />
          <div className="text-xs">
            <p className="font-semibold text-ink">Escrow Freeze Active</p>
            <p className="text-ink-muted">
              Neither buyer nor seller can withdraw or disburse funds until SAFU resolves the case.
            </p>
          </div>
        </div>

        {deal && (
          <div className="p-3 bg-cream rounded border border-border text-xs space-y-1">
            <p><strong>Deal:</strong> {deal.title}</p>
            <p><strong>Current State:</strong> {deal.status}</p>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <Input
            label="Reason for Problem"
            placeholder="e.g. Undisclosed GPU defect / Damaged in transit"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            required
          />
          <div className="space-y-1.5">
            <label htmlFor="dispute-details" className="text-sm font-medium text-ink">
              Detailed Explanation
            </label>
            <textarea
              id="dispute-details"
              rows={4}
              placeholder="Provide specific notes, FurMark/CrystalDiskInfo results, or unboxing video timestamps for SAFU staff..."
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              className="w-full rounded-md border border-border bg-white p-3 text-sm text-ink placeholder:text-ink-light focus:border-green focus-ring outline-none"
            />
          </div>
          <div className="flex gap-2 justify-end pt-2">
            <Button type="button" variant="secondary" onClick={() => navigate(-1)}>
              Back
            </Button>
            <Button type="submit" variant="danger" isLoading={isSubmitting}>
              Report Problem &amp; Freeze Escrow
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
};

export default Dispute;
