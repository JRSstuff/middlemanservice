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

export const PLATFORM_FEE_RATE = 0.025;

/**
 * SafeSwap's locked 2.5% escrow service fee, rounded to the nearest centavo.
 */
export function calculateServiceFee(amountInMinorUnits: number): number {
  return calculatePercentageDiscount(amountInMinorUnits, PLATFORM_FEE_RATE);
}

/**
 * Convert a finite non-negative decimal number to an exact fraction.
 */
function toDecimalFraction(value: number): { numerator: bigint; denominator: bigint } {
  const [coefficient, exponentPart] = value.toString().toLowerCase().split('e');
  const exponent = exponentPart ? Number(exponentPart) : 0;
  const [integerPart, fractionalPart = ''] = coefficient.split('.');
  const scale = fractionalPart.length - exponent;
  const numerator = BigInt(`${integerPart}${fractionalPart}`);

  if (scale <= 0) {
    return {
      numerator: numerator * (10n ** BigInt(-scale)),
      denominator: 1n,
    };
  }

  return {
    numerator,
    denominator: 10n ** BigInt(scale),
  };
}

/**
 * Calculate a percentage discount in minor units. The rate is a fraction
 * (`0.15` means 15%) and results are rounded half-up to a whole centavo.
 */
export function calculatePercentageDiscount(
  amountInMinorUnits: number,
  discountRate: number
): number {
  if (!Number.isSafeInteger(amountInMinorUnits) || amountInMinorUnits < 0) {
    throw new RangeError('Discount amount must be a non-negative safe integer number of minor units.');
  }

  if (!Number.isFinite(discountRate) || discountRate < 0 || discountRate > 1) {
    throw new RangeError('Discount rate must be a finite fraction between 0 and 1 (inclusive).');
  }

  const { numerator, denominator } = toDecimalFraction(discountRate);
  const discountedAmount = BigInt(amountInMinorUnits) * numerator;
  return Number((discountedAmount * 2n + denominator) / (denominator * 2n));
}

/**
 * Allocate a refund between buyer and seller; the seller receives the remainder.
 */
export function calculateRefundSplit(
  totalInMinorUnits: number,
  buyerRefundInMinorUnits: number
): { buyer: number; seller: number } {
  if (
    !Number.isInteger(totalInMinorUnits) ||
    !Number.isInteger(buyerRefundInMinorUnits) ||
    totalInMinorUnits < 0 ||
    buyerRefundInMinorUnits < 0 ||
    buyerRefundInMinorUnits > totalInMinorUnits
  ) {
    throw new RangeError('Refund amounts must be whole, non-negative minor units and the buyer share cannot exceed the total.');
  }

  return {
    buyer: buyerRefundInMinorUnits,
    seller: totalInMinorUnits - buyerRefundInMinorUnits,
  };
}

/**
 * Seller pays return shipping only when the item has an undisclosed defect.
 */
export function determineReturnShippingPayer(
  hasUndisclosedDefect: boolean
): 'buyer' | 'seller' {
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
