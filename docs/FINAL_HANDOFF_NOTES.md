# SAFU — Final Demo Day Handoff Notes

**Course:** CS111 Introduction to Computing (Section 1D • Group 2)  
**Company:** SAFU Technologies Inc.  
**Prototype:** Vite 8 + React 19 PWA (`https://cs1dsafeswap.vercel.app`)  
**Repository:** `https://github.com/JRSstuff/middlemanservice`

This document maps finalized engineering, data, design, QA, business, and research deliverables across all **20 members** and **Danlord's 70-task startup tracker** for Demo Day defense.

---

## 1. Canonical Decisions Locked for Demo Day

1. **Brand:** **SAFU** everywhere (UI, QR Ph SVG, PWA manifest, `index.html`, tests, docs).
2. **Fee Math:** Locked **2.5%** (`STANDARD_SERVICE_FEE_BPS = 250`) in integer centavos via `calculateServiceFee(amountInMinorUnits)`. Buyer deposits `price + fee`; seller receives `price`.
3. **Seed Data:** Three realistic Manila → Mindanao laptop deals (replacing legacy non-laptop seed values):
   - `11111111-1111-1111-1111-111111111111` — MacBook Pro M3 Max 16-inch (`HELD`, ₱85,000.00, fee ₱2,125.00)
   - `22222222-2222-2222-2222-222222222222` — ASUS ROG Zephyrus G14 (`DELIVERED`, ₱52,000.00, fee ₱1,300.00)
   - `33333333-3333-3333-3333-333333333333` — Lenovo ThinkPad X1 Carbon Gen 11 (`CREATED`, ₱38,000.00, fee ₱950.00)
4. **Unified Storage Bucket:** **`proof-videos`** (private, 50 MB max, MP4/WebM, 4-char challenge code with 15-min TTL, SHA-256 fingerprint replay protection).
5. **Inspection & Dispute Rules:** 24h continuous unboxing window + 7-day hardware warranty (`FurMark`, `CrystalDiskInfo`, `Windows Battery Report`). Dispute negotiation: `1%–20%` whole-percent discount cap, 1 buyer offer + 1 strictly lower seller counter, 24h response SLA. Seller pays return shipping **only** for `undisclosed_defect`; buyer pays otherwise.
6. **Four-Eyes Separation of Duties:** Enforced in `src/lib/four-eyes.ts`, `src/lib/safu-store.ts`, Staff Console UI, and SQL `CHECK (approved_by <> proposed_by)`.
7. **Deployment:** Vercel SPA rewrite (`vercel.json`) with Vite `envPrefix: ['VITE_', 'NEXT_PUBLIC_']`, zero committed `.env` secrets, and offline-capable `isDemoMode` fallback.

---

## 2. Deliverable Mapping — All 20 Members (70-Task Tracker Alignment)

| # | Member | Dept / Role | Key Contributions & Finalized Repo Mapping | Tracker Group (T1–T70) |
| :- | :--- | :--- | :--- | :--- |
| 1 | **Danlord Farell A. Soriano** | CEO | Overall coordination, 70-task workload tracker, scope lock, Demo Day defense lead | Executive / Coordination (3 tasks, 1/wk) |
| 2 | **Justine Roy P. Salvador** | CTO / SWE Lead | Architecture, repo oversight, integration, 13-state machine, Vercel/Supabase deployment | Executive / Core PWA (3 tasks, 1/wk) |
| 3 | **Leian Tuquib** | COO | Task tracking, schedules, reminders, meeting minutes & operational archive | Operations / Archive |
| 4 | **Genelyn Ubanan** | CFO | Hypothetical ₱500,000 budget allocation, unit economics, 3-year financial model | Finance / Revenue Model |
| 5 | **Mylde Dawn Mabahin** | CMO | Target user interviews, Mindanao student value proposition, demand survey evidence | Marketing / Survey |
| 6 | **Fred Lawrence N. Magalso** | CPO | MVP feature blueprint, scope lock, defect triage (`DEF-01`..`04` priority), UI/QA review | Product Blueprint (1 task, balanced after Act 1) |
| 7 | **Vernald Laguican** | Software Eng. | Dispute & negotiation rules (`1%–20%`, 1+1 offers, 24h SLA), UI panels (`src/lib/dispute-rules.ts`, `src/lib/dispute-negotiation-api.ts`, `src/components/dispute/*`) | Prototype — Disputes |
| 8 | **Kyl Hepos** | Software Eng. | Listing creation schema & form (`/listings/new`, `createListingSchema`), live proof-video recorder, 360px responsive header | Prototype — Listings & Video |
| 9 | **Shawn Hitalada** | Software Eng. | Inspection window & 7-day auto-release flow (`src/lib/inspection.ts`, `src/hooks/useInspection.ts`, auto-release demo simulation) | Prototype — Inspection / Auto-Release (3 tasks, 1/wk) |
| 10 | **John Kurt Montero** | Software Eng. | Staff role guard (`DEF-01`), shared auth sessions (`DEF-05`), receipt timestamp separation (`received_at`, `hardware_warranty_eligible`) | Prototype — Auth & Timestamps (3 tasks, 1/wk) |
| 11 | **Lanz Sarip** | Algo & Data | Core Postgres schema/RLS, Four-Eyes review rules & dashboard (`src/lib/four-eyes.ts`, `src/lib/four-eyes.test.ts`, `supabase/safu_complete_schema.sql`) | Database & Four-Eyes |
| 12 | **Mark Bacus** | Algo & Data | Locked 2.5% integer-centavo fee math, exact BigInt discount helper, refund split, return-shipping rule (`src/lib/format.ts`, `src/lib/deal-flow.test.ts`) | Core Math & Rules (3 tasks, 1/wk) |
| 13 | **Makkin Ditona** | Algo & Data | `proof-videos` bucket, challenge code/SHA-256 validation, Edge Functions (`supabase/functions/*`, `src/lib/evidence-upload.ts`, `src/lib/evidence-upload.test.ts`) | Storage & Edge Functions (6 tasks, 2/wk) |
| 14 | **David Padilla** | UI/UX Design | User flows, wireframes, responsive design tokens, WCAG 2.1 AA contrast compliance | Design System & Flows (6 tasks, 2/wk) |
| 15 | **Ferdinand Sumile** | UI/UX Design | Visual layouts, Demo Day slide assets, mobile/desktop consistency review | Visual UI & Demo Assets (6 tasks, 2/wk) |
| 16 | **Aldron Gian Pilapil** | QA & Testing | Test matrix execution, UI defect reports (`BUG-01..07`, `DEF-01..08`), regression checklist | QA Testing & Defect Logs |
| 17 | **Josephine Anne Aranas** | QA & Testing | Role/access test verification, final regression QA pass (T70) & console-error checks | QA Regression (incl. T70) |
| 18 | **Lucky Nasibog** | QA & Testing | Test execution recordings, defect reproduction evidence, Medium Art 3 QA documentation | QA Evidence & Docs (6 tasks, 2/wk) |
| 19 | **Earl Josh Sadsad** | Research & Docs | Literature review, methodology, Philippine regulatory/legal context, references | Research Paper & Docs |
| 20 | **Jan Daryll Cordova** | Research & Docs | Technical write-up, README support, citation consistency, final documentation polish | Documentation & Paper |

*Note on workload balance (per Danlord's 70-task tracker):* Major contributor Fred was reduced to 1 task (Week 1 blueprint); previously exempted members (Danlord, Justine, Shawn, John Kurt, Mark) were set to 3 tasks (1/week); minor contributors carried 3 tasks (1/week); and previously zero-contribution members (Ferdinand, David, Makkin, Lucky) were assigned 6 tasks (2/week) to equalize overall sprint contribution.

---

## 3. Automated Test Suite Summary (100% Local, Zero Network Timeouts)

All Vitest tests mock `@/lib/supabase` (`isDemoMode: true`) and reset `safu-store` before each case so `npm test` completes deterministically offline:

- `src/lib/format` / `src/lib/deal-flow.test.ts` — Canonical 2.5% fee, BigInt percentage discount bounds, integer refund split, return-shipping payer, `getDealAmounts`, Zod form schemas
- `src/lib/manual-qrph.test.ts` — `SAFU-XXXXXXXX` QR Ph SVG, laptop seed payouts (`5200000` Zephyrus G14, `8712500` MacBook Pro deposit, `3895000` ThinkPad deposit), state machine
- `src/lib/security-and-checks.test.ts` — Role restrictions, idempotency retry vs duplicate bank reference rejection with different idempotency keys, Four-Eyes payout blocking
- `src/lib/dispute-rules.test.ts` — `1%–20%` discount cap, 1+1 offer flow, 24h SLA, return shipping, persisted negotiation API
- `src/lib/four-eyes.test.ts` — Case stage derivation, outcome rules, self-approval block, proposal bounds, store persistence
- `src/lib/listing-validation.test.ts` — `createListingSchema` valid/whitespace/serial/condition/price/"None" disclosure
- `src/lib/evidence-upload.test.ts` — `proof-videos` bucket, 50 MB MP4/WebM validation, 4-char challenge code, 15-min expiry, deterministic path
- `src/lib/inspection.test.ts` — 24h unboxing & 7-day hardware warranty windows, benchmark tools, `shouldAutoRelease`, countdown formatting
- `src/lib/safu-store.test.ts` — Full lifecycle (idempotent deal create → deposit queue → verify → deliver → confirm receipt → Four-Eyes payout → terminal lock → persisted dispute filter)
- `src/lib/ai-assistant.test.ts` — Risk screening, scam keyword detection, dispute recommendations
- `src/lib/state-machine.test.ts` — All role transitions, terminal state enforcement, `isAutoReleaseEligible`
- `src/lib/offline-queue.test.ts` — IndexedDB mutation queue, sync, retry count
- `src/components/ui/components.test.tsx` — WCAG contrast table checks + UI primitive tests
- `src/pages/DealDetail.test.tsx` — Renders MacBook Pro M3 Max seed deal cleanly inside `AuthProvider` + `QueryClientProvider` + `MemoryRouter`

---

## 4. Demo Day Defense Quick-Check Checklist

- [ ] Run `npm test` — all 14 suites pass offline with zero timeouts.
- [ ] Run `npm run build` — zero TypeScript or bundler errors.
- [ ] Run `npm run lint` — zero lint errors.
- [ ] Open app → **Profile → Reset Demo Data** before presenting.
- [ ] Confirm **Buyer Alex** cannot open `/staff` (`DEF-01`).
- [ ] Confirm **Seller Maria** & **Buyer Alex** only see role-authorized buttons (`DEF-02`).
- [ ] Confirm **Staff Officer A** sees Four-Eyes block on payout after verifying deposit, and **Staff Officer B** successfully disburses and locks at `RELEASED` (`DEF-06`).
- [ ] Confirm `git status` has no staged `.env`, `.patch`, or `members things/` files.
