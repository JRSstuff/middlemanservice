import React from 'react';
import { Dialog, Button, showToast } from '@/components/ui';
import { useTransitionDeal, type DealDetailData } from '@/hooks/useDeal';
import { formatMoney, getDealAmounts } from '@/lib/format';
import { CheckCircle, ShieldCheck } from '@phosphor-icons/react';

interface ConfirmReceiptDialogProps {
  deal: DealDetailData;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess?: () => void;
}

export const ConfirmReceiptDialog: React.FC<ConfirmReceiptDialogProps> = ({
  deal,
  open,
  onOpenChange,
  onSuccess,
}) => {
  const transitionMutation = useTransitionDeal(deal.id);
  const { buyerDeposit, sellerPayout } = getDealAmounts(deal);

  const handleConfirm = async () => {
    try {
      await transitionMutation.mutateAsync({
        targetStatus: 'CONFIRMED',
        action: 'Buyer approved seller payout',
        note: 'Staff will record the disbursement after sending payment.',
      });

      showToast.success('Payout approved', 'Staff can process the seller payout.');
      onOpenChange(false);
      onSuccess?.();
    } catch (err: any) {
      showToast.error('Payout approval failed', err.message || 'Could not approve payout.');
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
          Approve the seller payout after checking your order. You can still report issues before the applicable deadlines.
        </Dialog.Description>

        <div className="my-4 p-4 bg-cream border border-border rounded-md space-y-2 text-sm">
          <div className="flex justify-between">
            <span className="text-ink-muted">Item price:</span>
            <span className="font-mono font-medium">{formatMoney(deal.price_amount, deal.price_currency)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-ink-muted">Service fee:</span>
            <span className="font-mono font-medium text-ink-muted">
              {formatMoney(deal.service_fee_amount, deal.price_currency)}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-ink-muted">Buyer deposit:</span>
            <span className="font-mono font-medium">{formatMoney(buyerDeposit, deal.price_currency)}</span>
          </div>
          <div className="flex justify-between pt-2 border-t border-border font-bold text-base">
            <span className="text-ink">Seller payout:</span>
            <span className="font-mono text-ink">
              {formatMoney(sellerPayout, deal.price_currency)}
            </span>
          </div>
        </div>

        <div className="p-2.5 bg-lime rounded border border-ink/20 text-xs text-ink flex items-center gap-2 mb-4">
          <ShieldCheck size={20} className="shrink-0" />
          <span>
            Staff handle disbursement. An open inspection claim pauses payout.
          </span>
        </div>

        <Dialog.Footer>
          <Dialog.Close asChild>
            <Button variant="secondary">Cancel</Button>
          </Dialog.Close>
          <Button
            variant="primary"
            isLoading={transitionMutation.isPending}
            onClick={handleConfirm}
          >
            Approve payout
          </Button>
        </Dialog.Footer>
      </Dialog.Content>
    </Dialog>
  );
};
