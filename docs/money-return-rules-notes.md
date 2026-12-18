# Issue #52: Money and Return Rules

## Discount validation contract

`calculatePercentageDiscount(amountInMinorUnits, discountRate)` accepts non-negative safe-integer centavos and a finite fractional rate from `0` through `1` inclusive (`0.025` means 2.5%). Invalid amounts or rates throw `RangeError`: this rejects non-finite amounts, fractional or negative amounts, negative rates, and rates above 1 (above 100%). A zero rate returns zero; a 100% rate returns the original amount.

## Invariants and rounding

- Refund split amounts are whole, non-negative centavos, and `buyer + seller === total`; the seller receives the exact remainder.
- Percentage results use exact integer arithmetic over the rate's decimal representation, rounded half-up to the nearest centavo.
- The service fee is a locked 2.5% (`0.025`) of the order price, paid by the buyer on top. The seller's net payout is the full order price.

| Order | 2.5% fee | Buyer deposit (order + fee) | Seller net payout |
|---|---:|---:|---:|
| ₱1,000.00 (100,000 centavos) | ₱25.00 (2,500 centavos) | ₱1,025.00 (102,500 centavos) | ₱1,000.00 (100,000 centavos) |
| ₱5,000.00 (500,000 centavos) | ₱125.00 (12,500 centavos) | ₱5,125.00 (512,500 centavos) | ₱5,000.00 (500,000 centavos) |
