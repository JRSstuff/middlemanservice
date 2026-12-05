# Week 2 port: dispute negotiation UI (Vernald's part)

Ported from the standalone React prototype into `middlemanservice` in TypeScript, using the repo's
UI components, `#FFFFE8` / `#1F2A14` tokens and `@/` imports.

## What it does
- Buyer reports an issue on a **DELIVERED** deal (within 7 days) and offers a **15-20%** discount.
- Seller can **accept**, make **one counter** (must be lower than the buyer's offer), or send to staff.
- Buyer can accept the counter or send to staff. Nobody answers within **24h** -> sent to staff.
- Issue type "defect not disclosed" shows that the **seller pays return shipping**.
- Reporting moves the deal to `DISPUTED` (existing `transition_deal`), so funds stay frozen.
- Deals still in `HELD` keep the old "Raise Dispute" page.

## Files
New: `src/lib/dispute-rules.ts` (+ test), `src/lib/dispute-negotiation-api.ts`, `src/hooks/useDisputeNegotiation.ts`,
`src/types/dispute-negotiation.ts`, `src/components/dispute/*` (5 components).
Changed: `src/pages/DealDetail.tsx` (see `DealDetail.diff`).

## Hand-offs (not my part)
- **Lanz (database):** `dispute-negotiation-api.ts` keeps data in memory. Replace its 5 function bodies
  with Supabase calls and keep inputs/outputs the same. Also enforce the rules and 24h timeout on the server.
- **Makkin (AI):** nothing added yet. His `ai-dispute-assistant` would be shown to staff in the Staff Console.
- **David / Josephine:** design review and QA.

## Assumptions to confirm (all numbers live in `src/lib/dispute-rules.ts`)
1. 15-20% is the discount the buyer asks for, as a % of the deal price.
2. 7 days = report window after delivery. 24h = time to answer an offer.
3. A seller counter must be lower than the buyer's offer.

Run `npm install && npm run build && npm test` before the PR. Written without network access, so the React
files were syntax-checked but not built.
