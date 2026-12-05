import React, { useEffect, useState } from 'react';
import { Card, Badge, Button, showToast } from '@/components/ui';
import { Handshake, Clock, Truck, ShieldCheck } from '@phosphor-icons/react';
import { useDisputeNegotiation } from '@/hooks/useDisputeNegotiation';
import {
  DISCOUNT_MIN_PCT,
  ISSUE_TYPE_LABELS,
  counterRange,
  discountAmount,
  isExpired,
  lastOffer,
  returnShippingPayer,
  timeLeftLabel,
  whoseTurn,
} from '@/lib/dispute-rules';
import { formatDate, formatMoney } from '@/lib/format';
import type { DisputeNegotiation, EscalationReason, NegotiationParty } from '@/types/dispute-negotiation';
import { DiscountSlider } from './DiscountSlider';
import { PriceBreakdown } from './PriceBreakdown';
import { ConfirmActionDialog } from './ConfirmActionDialog';

interface DisputePanelProps {
  deal: { id: string; price_amount: number; price_currency: string };
  /** The signed-in user's side in this deal, or null for staff/read-only observers. */
  role: NegotiationParty | null;
}

const STATUS_BADGE: Record<
  DisputeNegotiation['status'],
  { label: string; variant: 'warning' | 'success' | 'danger' | 'info' }
> = {
  awaiting_seller: { label: 'Waiting for seller', variant: 'warning' },
  awaiting_buyer: { label: 'Waiting for buyer', variant: 'warning' },
  agreed: { label: 'Agreement reached', variant: 'success' },
  escalated: { label: 'Sent to staff', variant: 'danger' },
};

const ESCALATION_TEXT: Record<EscalationReason, string> = {
  buyer_requested: 'The buyer asked for staff review.',
  seller_requested: 'The seller asked for staff review.',
  seller_no_counter_possible: 'The seller could not counter and asked for staff review.',
  response_timeout: 'Nobody answered within 24 hours, so the case moved to staff.',
};

/**
 * Negotiation screen: shows the offers so far and lets the side whose turn it
 * is accept, counter (seller only, once) or send the case to staff.
 * Port of the Week 2 DisputePanel.
 */
export const DisputePanel: React.FC<DisputePanelProps> = ({ deal, role }) => {
  const { negotiation: n, accept, counter, escalate } = useDisputeNegotiation(deal.id);
  const [confirm, setConfirm] = useState<'accept' | 'staff' | null>(null);
  const [counterPct, setCounterPct] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    if (!n?.respondBy || (n.status !== 'awaiting_seller' && n.status !== 'awaiting_buyer')) return;
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, [n?.id, n?.respondBy, n?.status]);

  if (!n) return null;

  const price = deal.price_amount;
  const cur = deal.price_currency;
  const turn = whoseTurn(n);
  const myTurn = role !== null && turn === role;
  const expired = isExpired(n, now);
  const offer = lastOffer(n);
  const badge = STATUS_BADGE[n.status];
  const range = n.status === 'awaiting_seller' && offer ? counterRange(offer.discountPct) : null;
  const sliderValue = counterPct ?? range?.max ?? DISCOUNT_MIN_PCT;
  const reasonForMe: EscalationReason =
    role === 'buyer'
      ? 'buyer_requested'
      : n.status === 'awaiting_seller' && !range
        ? 'seller_no_counter_possible'
        : 'seller_requested';

  const run = async (fn: () => Promise<unknown>, success: string) => {
    try {
      await fn();
      showToast.success(success);
    } catch (err: any) {
      showToast.error('Something went wrong', err.message);
    } finally {
      setConfirm(null);
    }
  };

  return (
    <Card padding="md" className="space-y-4">
      <Card.Header>
        <div className="flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-sm font-bold text-ink">
            <Handshake size={18} /> Dispute negotiation
          </h3>
          <Badge variant={badge.variant} size="sm" dot>{badge.label}</Badge>
        </div>
      </Card.Header>

      <div className="space-y-1 rounded-md border border-border bg-cream p-3 text-xs">
        <p className="font-semibold text-ink">{ISSUE_TYPE_LABELS[n.issueType]}</p>
        <p className="text-ink-muted">{n.description}</p>
        {returnShippingPayer(n.issueType) === 'seller' && (
          <p className="flex items-center gap-1 pt-1 text-ink">
            <Truck size={14} /> If the item is returned, the seller pays return shipping.
          </p>
        )}
      </div>

      <ol className="space-y-2" aria-label="Offers so far">
        {n.offers.map((o, i) => (
          <li
            key={o.id}
            className={`rounded-md border p-3 text-sm ${i === n.offers.length - 1 ? 'border-green border-2' : 'border-border'}`}
          >
            <p className="font-semibold text-ink">
              {o.by === 'buyer' ? 'Buyer' : 'Seller'} {i === 0 ? 'asked for' : 'countered with'} {o.discountPct}% off
            </p>
            <p className="font-mono text-xs text-ink-muted">
              {formatMoney(discountAmount(price, o.discountPct), cur)} off · {formatDate(o.createdAt)}
            </p>
            {o.note && <p className="pt-1 text-xs text-ink-muted">“{o.note}”</p>}
          </li>
        ))}
      </ol>

      {/* Waiting / deadline */}
      {turn && n.respondBy && (
        <p className="flex items-center gap-2 text-xs text-ink-muted">
          <Clock size={16} />
          {expired
            ? 'The 24-hour window has ended. Moving this case to staff.'
            : `${turn === 'seller' ? 'Seller' : 'Buyer'} must reply within ${timeLeftLabel(n.respondBy, now)}.`}
        </p>
      )}

      {/* My turn */}
      {myTurn && !expired && offer && (
        <div className="space-y-3">
          <PriceBreakdown priceMinor={price} currency={cur} pct={offer.discountPct} />

          <div className="flex flex-wrap gap-2">
            <Button variant="primary" onClick={() => setConfirm('accept')}>
              Accept {offer.discountPct}% discount
            </Button>
          </div>

          {role === 'seller' && range && (
            <div className="space-y-3 rounded-md border border-border p-3">
              <p className="text-sm font-semibold text-ink">Or make one counter offer</p>
              <DiscountSlider
                label="Your counter"
                value={sliderValue}
                onChange={setCounterPct}
                min={range.min}
                max={range.max}
              />
              <PriceBreakdown priceMinor={price} currency={cur} pct={sliderValue} />
              <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
                Message to buyer (optional)
                <textarea
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  maxLength={200}
                  rows={2}
                  className="w-full rounded-md border border-border bg-white p-3 text-base outline-none focus:border-green"
                />
              </label>
              <Button
                variant="secondary"
                isLoading={counter.isPending}
                onClick={() =>
                  run(
                    () => counter.mutateAsync({ negotiation: n, discountPct: sliderValue, note }),
                    'Counter offer sent',
                  )
                }
              >
                Send counter offer
              </Button>
            </div>
          )}

          {role === 'seller' && !range && (
            <p className="text-xs text-ink-muted">
              The buyer asked for the lowest allowed discount ({DISCOUNT_MIN_PCT}%), so you cannot counter lower.
              Accept it or send the case to staff.
            </p>
          )}
          {role === 'buyer' && (
            <p className="text-xs text-ink-muted">
              This is the seller&apos;s only counter. Accept it, or send the case to staff.
            </p>
          )}
        </div>
      )}

      {/* Not my turn */}
      {turn && !myTurn && !expired && (
        <p className="rounded-md bg-cream p-3 text-xs text-ink-muted">
          Waiting for the {turn}. You will see their answer here.
        </p>
      )}

      {/* Result */}
      {n.status === 'agreed' && n.agreedPct !== null && (
        <div className="space-y-2">
          <p className="flex items-center gap-2 text-sm font-semibold text-ink">
            <ShieldCheck size={18} /> Both sides agreed on {n.agreedPct}% off.
          </p>
          <PriceBreakdown priceMinor={price} currency={cur} pct={n.agreedPct} />
          <p className="text-xs text-ink-muted">
            SafeSwap staff will refund the buyer and pay out the seller. Funds stay frozen until then.
          </p>
        </div>
      )}
      {n.status === 'escalated' && (
        <p className="rounded-md border-2 border-border bg-blush p-3 text-xs text-ink">
          <strong>Sent to staff.</strong> {n.escalationReason ? ESCALATION_TEXT[n.escalationReason] : ''} Staff will
          review the case and decide. Funds stay frozen until then.
        </p>
      )}

      {/* Either side can always go to staff while the case is open */}
      {role !== null && turn && !expired && (
        <Button variant="ghost" size="sm" onClick={() => setConfirm('staff')}>
          Send to staff instead
        </Button>
      )}

      {role !== null && (
        <>
          <ConfirmActionDialog
            open={confirm === 'accept'}
            onOpenChange={(o) => !o && setConfirm(null)}
            title="Accept this discount?"
            description={`You agree to a ${offer?.discountPct ?? ''}% discount. This cannot be undone.`}
            confirmLabel="Accept"
            isLoading={accept.isPending}
            onConfirm={() => run(() => accept.mutateAsync({ negotiation: n, role }), 'Agreement recorded')}
          />
          <ConfirmActionDialog
            open={confirm === 'staff'}
            onOpenChange={(o) => !o && setConfirm(null)}
            title="Send this case to staff?"
            description="SafeSwap staff will review the case and make the final decision. Negotiation stops."
            confirmLabel="Send to staff"
            variant="danger"
            isLoading={escalate.isPending}
            onConfirm={() =>
              run(() => escalate.mutateAsync({ negotiation: n, reason: reasonForMe }), 'Case sent to staff')
            }
          />
        </>
      )}
    </Card>
  );
};

export default DisputePanel;
