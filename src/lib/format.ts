/**
 * Canonical Money, Fee (2.5%), Discount & String Formatting Utilities for SAFU
 * Strict adherence to integer minor units (centavos). Never floating-point fee math.
 */

export const CURRENCY_SYMBOLS: Record<string, string> = {
  PHP: '₱',
  USD: '$',
  EUR: '€',
  GBP: '£',
};

/** Locked canonical SAFU escrow service fee: 250 basis points (2.5%). */
export const STANDARD_SERVICE_FEE_BPS = 250;
export const STANDARD_SERVICE_FEE_RATE = 0.025;
export const STANDARD_SERVICE_FEE_LABEL = '2.5%';

/**
 * Format minor unit integer (centavos) into localized currency string.
 * Example: formatMoney(8500000, 'PHP') -> "₱85,000.00"
 */
export function formatMoney(
  amountInMinorUnits: number | bigint,
  currency = 'PHP',
): string {
  const numeric =
    typeof amountInMinorUnits === 'bigint'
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
 * Convert user input major unit string (e.g. "1,500.50") to minor unit integer (150050).
 */
export function toMinorUnits(majorAmount: number | string): number {
  const clean =
    typeof majorAmount === 'string'
      ? majorAmount.replace(/[^0-9.-]/g, '')
      : majorAmount;
  const parsed = typeof clean === 'string' ? parseFloat(clean) : clean;
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return Math.round(parsed * 100);
}

/**
 * Convert minor units to major units float for input fields.
 */
export function toMajorUnits(minorAmount: number): number {
  return minorAmount / 100;
}

/**
 * Convert a finite non-negative decimal number to an exact BigInt fraction.
 */
function toDecimalFraction(value: number): { numerator: bigint; denominator: bigint } {
  const [coefficient, exponentPart] = value.toString().toLowerCase().split('e');
  const exponent = exponentPart ? Number(exponentPart) : 0;
  const [integerPart, fractionalPart = ''] = coefficient.split('.');
  const scale = fractionalPart.length - exponent;
  const numerator = BigInt(`${integerPart}${fractionalPart}`);

  if (scale <= 0) {
    return {
      numerator: numerator * 10n ** BigInt(-scale),
      denominator: 1n,
    };
  }

  return {
    numerator,
    denominator: 10n ** BigInt(scale),
  };
}

/**
 * Calculate a percentage discount/fee in integer centavos using exact BigInt arithmetic.
 * `rate` is a fraction between 0 and 1 inclusive (e.g. `0.025` = 2.5%, `0.15` = 15%).
 * Rounded half-up to a whole centavo.
 */
export function calculatePercentageDiscount(
  amountInMinorUnits: number,
  discountRate: number,
): number {
  if (!Number.isSafeInteger(amountInMinorUnits) || amountInMinorUnits < 0) {
    throw new RangeError(
      'Amount must be a non-negative safe integer number of minor units (centavos).',
    );
  }
  if (!Number.isFinite(discountRate) || discountRate < 0 || discountRate > 1) {
    throw new RangeError(
      'Rate must be a finite fraction between 0 and 1 (inclusive).',
    );
  }

  const { numerator, denominator } = toDecimalFraction(discountRate);
  const scaled = BigInt(amountInMinorUnits) * numerator;
  return Number((scaled * 2n + denominator) / (denominator * 2n));
}

/**
 * Canonical locked 2.5% SAFU escrow service fee in integer centavos.
 */
export function calculateServiceFee(amountInMinorUnits: number): number {
  if (!Number.isSafeInteger(amountInMinorUnits) || amountInMinorUnits < 0) {
    throw new RangeError(
      'Price must be a non-negative safe integer number of minor units (centavos).',
    );
  }
  const scaled = BigInt(amountInMinorUnits) * BigInt(STANDARD_SERVICE_FEE_BPS);
  // Half-up rounding for division by 10,000 bps
  return Number((scaled * 2n + 10000n) / 20000n);
}

/**
 * Allocate a refund split between buyer and seller in integer centavos.
 */
export function calculateRefundSplit(
  totalInMinorUnits: number,
  buyerRefundInMinorUnits: number,
): { buyer: number; seller: number } {
  if (
    !Number.isSafeInteger(totalInMinorUnits) ||
    !Number.isSafeInteger(buyerRefundInMinorUnits) ||
    totalInMinorUnits < 0 ||
    buyerRefundInMinorUnits < 0 ||
    buyerRefundInMinorUnits > totalInMinorUnits
  ) {
    throw new RangeError(
      'Refund amounts must be whole non-negative centavos and buyer refund cannot exceed the total.',
    );
  }

  return {
    buyer: buyerRefundInMinorUnits,
    seller: totalInMinorUnits - buyerRefundInMinorUnits,
  };
}

/**
 * Canonical return shipping payer rule:
 * Seller pays return shipping ONLY for `undisclosed_defect`; otherwise buyer pays.
 */
export function determineReturnShippingPayer(
  issueOrHasUndisclosedDefect:
    | boolean
    | 'undisclosed_defect'
    | 'not_as_described'
    | 'damaged_in_transit'
    | 'physical_condition'
    | 'functional_failure'
    | 'other',
): 'buyer' | 'seller' {
  if (typeof issueOrHasUndisclosedDefect === 'boolean') {
    return issueOrHasUndisclosedDefect ? 'seller' : 'buyer';
  }
  return issueOrHasUndisclosedDefect === 'undisclosed_defect' ? 'seller' : 'buyer';
}

/**
 * Canonical deal money breakdown.
 * Buyer deposits itemPrice + 2.5% fee; Seller receives 100% of itemPrice.
 */
export function getDealAmounts(deal: {
  price_amount: number;
  service_fee_amount?: number | null;
}): {
  price: number;
  fee: number;
  buyerDeposit: number;
  sellerPayout: number;
} {
  const price = deal.price_amount;
  const fee =
    typeof deal.service_fee_amount === 'number' && Number.isSafeInteger(deal.service_fee_amount) && deal.service_fee_amount >= 0
      ? deal.service_fee_amount
      : calculateServiceFee(price);
  return {
    price,
    fee,
    buyerDeposit: price + fee,
    sellerPayout: price,
  };
}

/**
 * Shorten UUID for compact UI display.
 */
export function truncateId(id: string): string {
  if (!id) return '';
  return id.length > 8 ? `#${id.slice(0, 8)}` : `#${id}`;
}

/**
 * Format ISO date string into human readable local time.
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
