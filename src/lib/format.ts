/**
 * Money and String Formatting Utilities for SafeSwap
 * Strict adherence to minor unit integers (centavos / cents)
 */

export const CURRENCY_SYMBOLS: Record<string, string> = {
  PHP: '₱',
  USD: '$',
  EUR: '€',
  GBP: '£',
};

/**
 * Format minor unit integer into localized currency string.
 * Example: formatMoney(17500000, 'PHP') -> "₱175,000.00"
 */
export function formatMoney(
  amountInMinorUnits: number | bigint,
  currency = 'PHP'
): string {
  const numeric = typeof amountInMinorUnits === 'bigint'
    ? Number(amountInMinorUnits)
    : amountInMinorUnits;
  const major = numeric / 100;
  const symbol = CURRENCY_SYMBOLS[currency.toUpperCase()] || currency;

  return `${symbol}${major.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/**
 * Convert user input major unit string (e.g. "1,500.50") to minor unit integer (150050)
 */
export function toMinorUnits(majorAmount: number | string): number {
  const clean = typeof majorAmount === 'string'
    ? majorAmount.replace(/[^0-9.]/g, '')
    : majorAmount;
  const parsed = typeof clean === 'string' ? parseFloat(clean) : clean;
  if (isNaN(parsed) || parsed < 0) return 0;
  return Math.round(parsed * 100);
}

/**
 * Convert minor units to major units float for input fields
 */
export function toMajorUnits(minorAmount: number): number {
  return minorAmount / 100;
}

export const STANDARD_SERVICE_FEE_BPS = 300;
export const STANDARD_SERVICE_FEE_LABEL = `${STANDARD_SERVICE_FEE_BPS / 100}%`;

/** Round once to the nearest centavo. Existing deals use their stored fee. */
export function calculateServiceFee(
  amountInMinorUnits: number,
  feeRate = STANDARD_SERVICE_FEE_BPS / 10_000
): number {
  return Math.round((amountInMinorUnits * Math.round(feeRate * 10_000)) / 10_000);
}

export function getDealAmounts(deal: { price_amount: number; service_fee_amount: number }) {
  return {
    buyerDeposit: deal.price_amount + deal.service_fee_amount,
    sellerPayout: deal.price_amount,
  };
}

/** Calculate a discount using a fractional rate between 0 and 1. */
export function calculatePercentageDiscount(amountInMinorUnits: number, discountRate: number): number {
  if (!Number.isSafeInteger(amountInMinorUnits) || amountInMinorUnits < 0) {
    throw new RangeError('The discount amount must be based on non-negative whole centavos.');
  }
  if (!Number.isFinite(discountRate) || discountRate < 0 || discountRate > 1) {
    throw new RangeError('The discount rate must be between 0 and 1.');
  }

  // Round the decimal rate exactly so a half-centavo always rounds up.
  const [mantissa, exponent = '0'] = discountRate.toString().split('e');
  const [whole, fraction = ''] = mantissa.split('.');
  const denominator = 10n ** BigInt(fraction.length - Number(exponent));
  const numerator = BigInt(whole + fraction) * BigInt(amountInMinorUnits);
  return Number((2n * numerator + denominator) / (2n * denominator));
}

/** Allocate a refund in centavos, with the remainder going to the seller. */
export function calculateRefundSplit(total: number, buyerRefund: number): { buyer: number; seller: number } {
  if (!Number.isSafeInteger(total) || !Number.isSafeInteger(buyerRefund)
      || total < 0 || buyerRefund < 0 || buyerRefund > total) {
    throw new RangeError('Refunds must use non-negative whole centavos and cannot exceed the total.');
  }
  return { buyer: buyerRefund, seller: total - buyerRefund };
}

export function determineReturnShippingPayer(hasUndisclosedDefect: boolean): 'buyer' | 'seller' {
  return hasUndisclosedDefect ? 'seller' : 'buyer';
}

/**
 * Shorten UUID for compact UI display
 */
export function truncateId(id: string): string {
  if (!id) return '';
  return id.length > 8 ? `#${id.slice(0, 8)}` : `#${id}`;
}

/**
 * Format ISO date string into human readable local time
 */
export function formatDate(isoString: string | null | undefined): string {
  if (!isoString) return 'Pending';
  try {
    const d = new Date(isoString);
    return d.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return isoString;
  }
}
