# SAFU — Automated Escrow & Hardware-Verification PWA

**CS111 Introduction to Computing — Final Examination Project**  
**Section 1D • Group 2 • SAFU Technologies Inc.**

- **Repository:** https://github.com/JRSstuff/middlemanservice
- **Preview URL:** https://cs1dsafeswap.vercel.app *(early working name: SafeSwap)*

SAFU helps Mindanao students and buyers purchase second-hand laptops from Metro Manila sellers without relying on informal Facebook middlemen. Buyer funds move via **Manual QR Ph**, are verified by human staff, stay protected in escrow (`HELD`) during insured shipping and inspection, and release to the seller via **QR Ph / InstaPay** only under the **Four-Eyes rule** (two different staff officers separate deposit verification from payout approval and dispute rulings).

> **Scope & Disclaimer:** Physical second-hand electronics only (laptops). Gaming account trading (Roblox, Steam) is excluded. This is an educational classroom prototype—no real money is held or transferred.

---

## Canonical Business & Security Rules

| Rule | Locked Implementation | Source |
| :--- | :--- | :--- |
| **Escrow Service Fee** | **2.5%** (`250 bps`, integer centavos, half-up rounding). Buyer deposits `price + fee`; seller receives `100% of price`. | `src/lib/format.ts` |
| **Monetary Arithmetic** | Strict integer minor units (`amount_centavos`) and BigInt math; zero floating-point fee or discount math. | `src/lib/format.ts` |
| **Payment Reference** | Dynamic QR Ph SVG (`SAFU-XXXXXXXX`), unique bank reference enforcement (`UNIQUE (direction, reference_number)`), idempotent retry support. | `src/lib/manual-qrph-provider.ts`, `src/lib/safu-store.ts` |
| **Unified Video Vault** | Single private bucket: **`proof-videos`**. MP4/WebM up to 50 MB, 4-char challenge code (15-min expiry), SHA-256 fingerprint replay protection. | `src/lib/evidence-upload.ts` |
| **Inspection & Warranty SLA** | **24-hour** continuous unboxing video window + **7-day** hardware warranty (`FurMark`, `CrystalDiskInfo`, `Windows Battery Report`). Auto-release eligible after 7 days with no open dispute. | `src/lib/inspection.ts` |
| **Dispute Negotiation** | **1%–20%** whole-percent partial discount cap, **1 buyer offer + 1 strictly lower seller counter**, **24-hour** response SLA. | `src/lib/dispute-rules.ts`, `src/lib/dispute-negotiation-api.ts` |
| **Return Shipping Payer** | Seller pays return shipping **only** for `undisclosed_defect`; buyer pays otherwise. | `src/lib/format.ts`, `src/lib/dispute-rules.ts` |
| **Four-Eyes Compliance** | Deposit verifier !== payout approver; dispute review proposer !== approver (enforced in store, UI, and SQL `CHECK (approved_by <> proposed_by)`). | `src/lib/four-eyes.ts`, `src/lib/safu-store.ts`, `supabase/safu_complete_schema.sql` |
| **Local Rule-Based AI Helper** | Off-platform keyword screener (Telegram, Viber, personal GCash) and dispute recommendation engine; human staff always decide. | `src/lib/ai-assistant.ts` |
| **WCAG 2.1 AA Palette** | Cream `#FFFFE8`, Ink `#1F2A14`, Green `#AACB73`, Lime `#CDE990`, Blush `#FFD4D4`. | `src/design-tokens/` |

---

## 4 Demo Personas & 5-Step Demo Day Walkthrough

Switch instantly on `/auth` (or via the header persona switcher) with zero network login required in demo mode:

| Persona | Role | What They Do |
| :--- | :--- | :--- |
| **Buyer Alex** | Buyer | Creates escrow deals, pays Manual QR Ph (`price + 2.5%`), uploads proof, confirms receipt, runs 24h/7d inspection, reports issues |
| **Seller Maria** | Seller | Lists verified laptops (`/listings/new`), records live proof video (`proof-videos`), marks items delivered with tracking, sends counter offers |
| **Staff Officer A** | Deposit Verifier & Case Preparer | Verifies incoming QR Ph deposits (`PAYMENT_SUBMITTED → HELD`) and prepares Four-Eyes dispute proposals |
| **Staff Officer B** | Payout & Dispute Approver | Approves Four-Eyes dispute proposals and disburses seller payouts (`PAYOUT_PENDING → RELEASED`) |

### 5-Step Demo Day Flow
1. **List & Create Deal (`Seller Maria` → `Buyer Alex`):** Inspect seeded Manila → Mindanao laptops (or add one at `/listings/new`) and create an escrow deal at `/deals/new` showing the locked **2.5%** fee breakdown.
2. **Pay via Manual QR Ph (`Buyer Alex`):** Open `/deals/:id/pay`, copy the `SAFU-XXXXXXXX` reference and exact centavo total, and submit payment proof. Verify it queues immediately under Staff → **Verify Deposits**.
3. **Verify Deposit (`Staff Officer A`):** Switch to **Staff Officer A**, open `/staff` → **Verify Deposits**, and approve the receipt (`HELD`). Switch to **Buyer Alex** to confirm `/staff` is role-blocked.
4. **Ship, Inspect & Dispute (`Seller Maria` → `Buyer Alex`):** As **Seller Maria**, mark the laptop `DELIVERED` with courier tracking. As **Buyer Alex**, verify the 24h unboxing + 7-day hardware warranty SLA card (`FurMark`, `CrystalDiskInfo`, `Windows Battery Report`), confirm receipt (or test the 1%–20% dispute negotiation flow).
5. **Four-Eyes Payout (`Staff Officer A` blocked → `Staff Officer B` approves):** Move the deal to `PAYOUT_PENDING`. Confirm **Staff Officer A** is blocked from approving payout on the deal they verified, then switch to **Staff Officer B** to disburse payout and verify the deal locks at `RELEASED`.

*(Use **Profile → Reset Demo Data** between rehearsals for a clean seed state: MacBook Pro M3 Max ₱85,000 `HELD`, ASUS ROG Zephyrus G14 ₱52,000 `DELIVERED`, Lenovo ThinkPad X1 Carbon Gen 11 ₱38,000 `CREATED`.)*

---

## One-Click Supabase Setup

1. Create a free Supabase project at https://supabase.com.
2. Open **SQL Editor**, paste, and execute **`supabase/safu_complete_schema.sql`** (UTF-8, no BOM, idempotent). This single script sets up:
   - Tables: `profiles`, `safu_settings` (`service_fee_bps = 250`, `discount_cap_bps = 1500–2000`, `minor_credit_cap_bps = 500`), `listings`, `serials`, `disclosures`, `blacklisted_serials`, `deals`, `payments`, `payment_events`, `seller_payout_methods`, `delivery_proofs`, `videos`, `video_challenges`, `disputes`, `dispute_reviews` (with `CHECK (approved_by <> proposed_by)`), `deal_timeline`, `staff_actions`, `staff_case_queue`.
   - Private Storage bucket: **`proof-videos`**.
   - Row-Level Security policies and RPCs: `transition_deal`, `confirm_deal_receipt`, `propose_review`, `approve_review`, `auto_release_expired_deals`.
3. Edge Functions (extracted under `supabase/functions/`): `issue-challenge`, `validate-upload`, `get-video`, `retention-job`, `ai-dispute-assistant`, `submit-payment-proof`, `staff-review-payment`, `staff-record-payout`, `staff-record-refund`, `get-payment-instructions`.
4. `supabase/full_schema.sql` forwards directly to `supabase/safu_complete_schema.sql`.

---

## Local Development & Vercel Serverless Deployment

### Local Setup
```bash
git clone https://github.com/JRSstuff/middlemanservice.git
cd middlemanservice
npm install
cp .env.example .env
npm run dev
```

### Vercel Environment Variables
The repo ships with `vercel.json` SPA rewrites (`"source": "/(.*)" → "/index.html"`) and `vite.config.ts` configured with `envPrefix: ['VITE_', 'NEXT_PUBLIC_']`. Configure these publishable/anon keys in **Vercel → Project Settings → Environment Variables** (never commit `.env` or any `service_role` secret):

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY`
- `VITE_SUPABASE_ANON_KEY`
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`

When keys are missing or set to placeholder values, `src/lib/supabase.ts` cleanly enables **`isDemoMode`** so the entire SAFU workflow runs offline via the persistent `localStorage` store (`src/lib/safu-store.ts`).

### Verification Commands
```bash
npm test       # Vitest unit & integration tests (100% local, zero live network calls)
npm run build  # TypeScript check + Vite production build
npm run lint   # Oxlint
```

---

## QA Defect & Bug Resolution Log (`DEF-01..08`, `BUG-01..07`)

| ID | Severity | Original Issue | Resolution in Final Integration |
| :--- | :--- | :--- | :--- |
| `DEF-01` | High | Buyer account could open `/staff` and see Staff Console link | Role guard on `/staff` (`staffA`/`staffB`/`admin` only) + hidden header link for non-staff |
| `DEF-02` | High | Buyer saw seller-side `Mark as Delivered` action | Strict role gating on `DealDetail` actions for Buyer vs Seller |
| `DEF-03` | High | Action toast fired without updating deal or dashboard status | Reactive persistent `safu-store` updates deal badge, timeline, and dashboard synchronously |
| `DEF-04` | High | Disputed filter showed `No deals found` after opening a dispute | Disputes & negotiations persist in `safu-store` and immediately populate `Disputed` filter |
| `DEF-05` | Medium | Persona switch toast fired while header still showed previous user | Synchronous React context updates via `AuthProvider` (`src/hooks/useAuth.tsx`) |
| `DEF-06` | Medium | Payout button remained active after payout completion | Terminal state payout lock after `RELEASED` / `REFUNDED` / `CANCELLED` |
| `DEF-07` | Low | `Large` button overflowed its card on Component Gallery | Fixed container wrapping (`flex-wrap` / `max-w-full`) |
| `DEF-08` | Low | Cancel Deal used native `window.confirm` | Replaced with accessible Radix `Dialog` confirmation |
| `BUG-01` | Low | Agreed Price helper text confused centavos with pesos | Clear PHP peso entry helper noting internal integer-centavo storage |
| `BUG-02` | High | Payment proof submission stayed missing from Staff `Verify Deposits` | `submitPaymentProofInStore()` immediately sets `PAYMENT_SUBMITTED` & queues deposit |
| `BUG-03` | Medium | Duplicate deal appeared in Staff Console | Idempotency key + 5s duplicate guard in `createDealInStore()` + disabled submit while pending |
| `BUG-04` | High | Newly created deal missing from Dashboard `All` tab | Prepended immediately into reactive `safu-store` deal list |
| `BUG-05` | Medium | Legacy fee calculation mismatch (2% shown vs 3% label) | Canonical locked **2.5%** (`250 bps`) integer-centavo math via `calculateServiceFee(minor)` |
| `BUG-06` | High | `Confirm Receipt` did not update deal status | Persisted status/timestamp update (`received_at`, 24h/7d SLA) via `confirmReceiptInStore()` |
| `BUG-07` | High | `Mark as Delivered` did not update deal status | Persisted `DELIVERED` transition + tracking proof + SLA timers in `safu-store` |

---

## Startup Team Roster (20 Members — CS111 Section 1D, Group 2)

| Department | Members & Roles |
| :--- | :--- |
| **Executive Team (C-Suite)** | **Danlord Farell A. Soriano** (CEO), **Justine Roy P. Salvador** (CTO), **Leian Tuquib** (COO), **Genelyn Ubanan** (CFO), **Mylde Dawn Mabahin** (CMO), **Fred Lawrence N. Magalso** (CPO) |
| **Software Engineering** | **Justine Roy P. Salvador** (CTO / Lead), **Vernald Laguican**, **Kyl Hepos**, **Shawn Hitalada**, **John Kurt Montero** |
| **Algorithms & Data** | **Lanz Sarip**, **Mark Bacus**, **Makkin Ditona** |
| **UI & UX Design** | **David Padilla**, **Ferdinand Sumile** |
| **Quality Assurance & Testing** | **Aldron Gian Pilapil**, **Josephine Anne Aranas**, **Lucky Nasibog** |
| **Research & Documentation** | **Earl Josh Sadsad**, **Jan Daryll Cordova** |

---

## Product Screenshots

| Desktop Dashboard | Mobile Dashboard |
| :---: | :---: |
| ![Desktop Dashboard](docs/screenshots/desktop-dashboard.png) | <img src="docs/screenshots/mobile-dashboard.png" width="280" alt="Mobile Dashboard" /> |

| Desktop Deal Detail | Mobile QR Ph Payment |
| :---: | :---: |
| ![Desktop Deal Detail](docs/screenshots/desktop-deal-detail.png) | <img src="docs/screenshots/mobile-payment-qrph.png" width="280" alt="Mobile QR Ph Payment" /> |

| Desktop Staff Console | Desktop 1-Click Sign-In |
| :---: | :---: |
| ![Desktop Staff Console](docs/screenshots/desktop-staff-console.png) | ![Desktop Auth Personas](docs/screenshots/desktop-auth-personas.png) |

---

## Known Limitations (Honest Scope)

- Live bank/e-wallet API webhooks and courier tracking APIs are **not built**; the prototype uses Manual QR Ph receipts and manual waybill entry.
- Automated 90-day video purge cron scheduling is **deferred**; SQL retention functions exist in `supabase/functions/retention-job/`.
- Real 18+ government ID KYC verification is **simulated** via 1-click demo personas.

## Legal Note (Philippines)

Educational simulation only. Operating a real-money escrow service in the Philippines requires legal and regulatory review—including BSP Operator of Payment Systems (Circular No. 1049 / R.A. 11127), a bank Escrow Trust Agreement, AMLC reporting, KYC, BIR invoicing, and Data Privacy Act (R.A. 10173) compliance.
