import React, { useState } from 'react';
import { Dialog, Button, Select, SelectItem, showToast } from '@/components/ui';
import { WarningCircle, Truck } from '@phosphor-icons/react';
import { useAuth } from '@/hooks/useAuth';
import { useDisputeNegotiation } from '@/hooks/useDisputeNegotiation';
import {
  DISCOUNT_MAX_PCT,
  DISCOUNT_MIN_PCT,
  ISSUE_TYPE_LABELS,
  canReportIssue,
  returnShippingPayer,
} from '@/lib/dispute-rules';
import { formatDate } from '@/lib/format';
import type { IssueType } from '@/types/dispute-negotiation';
import { DiscountSlider } from './DiscountSlider';
import { PriceBreakdown } from './PriceBreakdown';

interface ReportIssueDialogProps {
  deal: {
    id: string;
    title: string;
    status: string;
    price_amount: number;
    price_currency: string;
    delivered_at: string | null;
  };
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Buyer reports an issue and offers a discount.
 * Port of the Week 2 "Report an issue" screen.
 */
export const ReportIssueDialog: React.FC<ReportIssueDialogProps> = ({ deal, open, onOpenChange }) => {
  const { user } = useAuth();
  const { open: openCase } = useDisputeNegotiation(deal.id);

  const [issueType, setIssueType] = useState<IssueType>('not_as_described');
  const [description, setDescription] = useState('');
  const [pct, setPct] = useState(DISCOUNT_MIN_PCT);
  const [error, setError] = useState('');

  const check = canReportIssue(deal);
  const blocked = 'reason' in check ? check.reason : null;
  const closesAt = 'closesAt' in check ? check.closesAt : null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (description.trim().length < 10) {
      setError('Describe the issue in at least 10 characters.');
      return;
    }
    setError('');
    try {
      await openCase.mutateAsync({
        userId: user?.id ?? '00000000-0000-0000-0000-000000000001', // preview mode, same as DealDetail
        issueType,
        description,
        discountPct: pct,
        deal: { status: deal.status, delivered_at: deal.delivered_at },
      });
      showToast.info('Issue reported', 'Funds are frozen. The seller has 24 hours to respond.');
      onOpenChange(false);
    } catch (err: any) {
      showToast.error('Could not report the issue', err.message);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <Dialog.Content>
        <Dialog.Header>
          <Dialog.Title>Report an issue</Dialog.Title>
        </Dialog.Header>
        <Dialog.Description>
          Tell the seller what is wrong and offer a discount to keep the item. If you cannot agree, SafeSwap staff
          step in.
        </Dialog.Description>

        {blocked ? (
          <p className="mt-4 rounded-md border border-border bg-blush p-3 text-sm text-ink">
            {blocked === 'window_closed'
              ? 'The 7-day window to report an issue after delivery has closed.'
              : 'You can report an issue once the item is marked as delivered.'}
          </p>
        ) : (
          <form onSubmit={submit} className="mt-4 space-y-4" noValidate>
            <Select
              label="What went wrong?"
              value={issueType}
              onValueChange={(v) => setIssueType(v as IssueType)}
            >
              {(Object.keys(ISSUE_TYPE_LABELS) as IssueType[]).map((t) => (
                <SelectItem key={t} value={t}>{ISSUE_TYPE_LABELS[t]}</SelectItem>
              ))}
            </Select>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="issue-description" className="text-sm font-medium text-ink">
                Describe the issue
              </label>
              <textarea
                id="issue-description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                maxLength={500}
                rows={4}
                placeholder="What did you expect, and what did you receive?"
                aria-invalid={error ? true : undefined}
                className="w-full rounded-md border border-border bg-white p-3 text-base text-ink outline-none placeholder:text-ink-light focus:border-green focus-visible:focus-ring"
              />
              {error && <p className="rounded-sm bg-blush px-2 py-1 text-sm text-ink">{error}</p>}
            </div>

            <DiscountSlider
              label="Discount you are asking for"
              value={pct}
              onChange={setPct}
              min={DISCOUNT_MIN_PCT}
              max={DISCOUNT_MAX_PCT}
            />
            <PriceBreakdown priceMinor={deal.price_amount} currency={deal.price_currency} pct={pct} />

            {returnShippingPayer(issueType) === 'seller' && (
              <p className="flex items-start gap-2 rounded-md border border-border bg-lime p-3 text-xs text-ink">
                <Truck size={18} className="shrink-0" />
                If the item ends up being returned, the seller pays the return shipping because the defect was not
                disclosed.
              </p>
            )}

            <p className="flex items-start gap-2 text-xs text-ink-muted">
              <WarningCircle size={16} className="shrink-0" />
              Reporting freezes the escrow funds. You can report{closesAt ? ` until ${formatDate(closesAt.toISOString())}` : ''}.
            </p>

            <Dialog.Footer>
              <Dialog.Close asChild>
                <Button variant="secondary" type="button">Cancel</Button>
              </Dialog.Close>
              <Button type="submit" variant="danger" isLoading={openCase.isPending}>
                Send offer to seller
              </Button>
            </Dialog.Footer>
          </form>
        )}
      </Dialog.Content>
    </Dialog>
  );
};

export default ReportIssueDialog;
