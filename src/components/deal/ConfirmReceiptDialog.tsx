import React from 'react';
import { Dialog, Button, showToast } from '@/components/ui';
import { useTransitionDeal, type DealDetailData } from '@/hooks/useDeal';
import {
  formatMoney,
  getDealAmounts,
  STANDARD_SERVICE_FEE_LABEL,
} from '@/lib/format';
import { CheckCircle, ShieldCheck } from '@phosphor-icons/react';

interface ConfirmReceiptDialogProps {
  deal: DealDetailData;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess?: () => void;
  actorId?: string | null;
}

/**
 * Approves seller payout after buyer hardware inspection passes.
 * Moves deal to `PAYOUT_PENDING` so Staff Officer B executes Four-Eyes disbursement.
 */
export const ConfirmReceiptDialog: React.FC<ConfirmReceiptDialogProps> = ({
  deal,
  open,
  onOpenChange,
  onSuccess,
  actorId,
}) => {
  const transitionMutation = useTransitionDeal(deal.id);
  const { price, fee, buyerDeposit, sellerPayout } = getDealAmounts(deal);

  const handleApprovePayout = async () => {
    try {
      await transitionMutation.mutateAsync({
        targetStatus: 'PAYOUT_PENDING',
        action: 'Buyer Approved Seller Payout (Queued for Four-Eyes)',
        actorId: actorId ?? null,
        note: `Inspection passed. ${formatMoney(sellerPayout, deal.price_currency)} queued for Staff Officer B payout disbursement.`,
      });

      showToast.success(
        'Payout Approved & Queued!',
        'Switch to Staff Officer B → Seller Payouts to disburse via Four-Eyes.',
      );
      onOpenChange(false);
      onSuccess?.();
    } catch (err: any) {
      showToast.error('Approval Failed', err.message || 'Could not approve payout.');
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <Dialog.Content>
        <Dialog.Header>
          <div className="flex items-center gap-2">
            <span className="p-1.5 bg-green rounded text-ink">
              <CheckCircle size={20} weight="fill" />
            </span>
            <Dialog.Title>Approve Seller Payout</Dialog.Title>
          </div>
        </Dialog.Header>

        <Dialog.Description>
          Confirm that the laptop passed your inspection checks. This queues the payout for SAFU Four-Eyes disbursement to the seller.
        </Dialog.Description>

        <div className="my-4 p-4 bg-cream border border-border rounded-md space-y-2 text-sm">
          <div className="flex justify-between text-xs">
            <span className="text-ink-muted">Buyer Escrow Deposit (incl. {STANDARD_SERVICE_FEE_LABEL} fee):</span>
            <span className="font-mono font-medium font-tabular">
              {formatMoney(buyerDeposit, deal.price_currency)}
            </span>
          </div>
          <div className="flex justify-between text-xs">
            <span className="text-ink-muted">SAFU Service Fee ({STANDARD_SERVICE_FEE_LABEL}, paid by buyer):</span>
            <span className="font-mono font-medium text-ink-muted font-tabular">
              {formatMoney(fee, deal.price_currency)}
            </span>
          </div>
          <div className="flex justify-between text-xs">
            <span className="text-ink-muted">Item Price:</span>
            <span className="font-mono font-medium font-tabular">
              {formatMoney(price, deal.price_currency)}
            </span>
          </div>
          <div className="flex justify-between pt-2 border-t border-border font-bold text-base">
            <span className="text-ink">Seller Payout (100% of Price):</span>
            <span className="font-mono text-ink font-tabular">
              {formatMoney(sellerPayout, deal.price_currency)}
            </span>
          </div>
        </div>

        <div className="p-2.5 bg-lime rounded border border-ink/20 text-xs text-ink flex items-center gap-2 mb-4">
          <ShieldCheck size={20} className="shrink-0" />
          <span>
            Funds move to <strong>PAYOUT_PENDING</strong>. A different staff officer (Staff Officer B) must approve the outbound bank transfer.
          </span>
        </div>

        <Dialog.Footer>
          <Dialog.Close asChild>
            <Button variant="secondary">Cancel</Button>
          </Dialog.Close>
          <Button
            variant="primary"
            isLoading={transitionMutation.isPending}
            onClick={handleApprovePayout}
          >
            Approve &amp; Queue Payout
          </Button>
        </Dialog.Footer>
      </Dialog.Content>
    </Dialog>
  );
};
