import React from 'react';
import { formatMoney } from '@/lib/format';
import { discountAmount } from '@/lib/dispute-rules';

interface PriceBreakdownProps {
  priceMinor: number;
  currency: string;
  /** Discount in whole percent. */
  pct: number;
}

/**
 * Shows what a discount means in pesos. Replaces the old SplitBar: now the
 * buyer keeps the item and gets part of the price back.
 */
export const PriceBreakdown: React.FC<PriceBreakdownProps> = ({ priceMinor, currency, pct }) => {
  const discount = discountAmount(priceMinor, pct);
  const buyerPays = priceMinor - discount;

  return (
    <div className="rounded-md border border-border bg-white p-3 space-y-2" aria-live="polite">
      <div
        className="flex h-2 overflow-hidden rounded-full bg-border"
        role="img"
        aria-label={`Buyer keeps the item and pays ${100 - pct} percent of the price`}
      >
        <div className="bg-green" style={{ width: `${100 - pct}%` }} />
        <div className="bg-blush" style={{ width: `${pct}%` }} />
      </div>
      <dl className="space-y-1 text-xs">
        <div className="flex justify-between">
          <dt className="text-ink-muted">Original price</dt>
          <dd className="font-mono text-ink">{formatMoney(priceMinor, currency)}</dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-ink-muted">Discount ({pct}%)</dt>
          <dd className="font-mono text-ink">− {formatMoney(discount, currency)}</dd>
        </div>
        <div className="flex justify-between border-t border-border pt-1 font-semibold">
          <dt className="text-ink">Buyer pays, seller receives</dt>
          <dd className="font-mono text-ink">{formatMoney(buyerPays, currency)}</dd>
        </div>
      </dl>
      <p className="text-[11px] text-ink-light">Before the SafeSwap service fee.</p>
    </div>
  );
};

export default PriceBreakdown;
