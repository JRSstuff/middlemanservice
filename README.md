# SAFU (SafeSwap Prototype) — Automated Escrow & Device-Verification PWA

An automated escrow and device-verification Progressive Web App developed for the **CS111 Introduction to Computing Final Examination Project** (Section 1D • Group 2 • **SAFU Technologies Inc.**).

**Repository:** https://github.com/JRSstuff/middlemanservice (Public)  
**Preview URL:** https://cs1dsafeswap.vercel.app *(early working name: SafeSwap — both names refer to the same project)*

SAFU helps Mindanao students and buyers purchase second-hand laptops from Metro Manila sellers without relying on informal Facebook group middlemen. Buyer funds are sent via **Manual QR Ph**, verified by human staff, held in escrow (`HELD`) during shipping and inspection, and released to the seller via **QR Ph / InstaPay** only after verification—using the **Four-Eyes rule** so two different staff members handle deposit checks and payouts.

> **Scope:** Physical second-hand electronics only (starting with laptops). Gaming accounts (Roblox, Steam) are excluded because publishers ban account transfers. This is a classroom prototype—no real money is held or moved.

---

## Current Implementation Status (Dec 20, 2026)

Status labels reflect actual repo and QA evidence honestly: **Working**, **Partial** (bugs logged in QA), **Merged**, **Open PR** (built, waiting on merge), or **Not Built**.

| Feature | Status | Notes |
| :--- | :--- | :--- |
| Escrow state machine (13 states) | Working | `src/lib/state-machine.ts` (`CREATED` to `RELEASED` / `DISPUTED` / `REFUNDED`) |
| Deal creation & validation form | Working | `src/components/deal/NewDealForm.tsx` (Zod checks) |
| Manual QR Ph instructions & proof upload | Partial | UI works; QA `BUG-02` logged proof not appearing in Verify Deposits queue |
| Dashboard & deal detail pages | Partial | `BUG-04` (new deals missing on All tab), `BUG-06`/`BUG-07` (badge not updating after toast) |
| Dispute & negotiation UI | Merged | Vernald's PR #8 merged into `src/` |
| Core DB schema, RLS & Four-Eyes dashboard | Merged | Lanz's PRs #5, #6, #7, #11, #12 merged into `main` *(see migration note below)* |
| Staff role guard & shared auth sessions | Open PR | John Kurt's PR #9 fixes `DEF-01` (Buyer accessing `/staff`) |
| Receipt timestamp separation | Open PR | John Kurt's PR #10 |
| Whole-centavo fee & return-shipping math | Open PR | Mark's PR #4 & PR #13 (locks 2.5% fee; `main` still displays 3% and has `BUG-05`) |
| Listing page (`/listings/new`), video & 360px header | Open PR | Kyl's PR #1, #2, #3 (cleaned Dec 12) |
| Proof-video bucket, Edge Functions & retention | Open PR | Makkin's PR #14 (15/15 live video-access test pass) |
| Live courier webhooks & live bank APIs | Not Built | Deferred; prototype uses manual tracking entry and Manual QR Ph |
| Automated 90-day video purge cron trigger | Not Built | SQL functions written in PR #14; scheduled trigger deferred |
| Real 18+ KYC / government ID check | Not Built | Simulated 1-click demo personas used for class demo |

---

## Startup Team & Organization (20 Members — CS111 Section 1D, Group 2)

### Executive Team (C-Suite)

| Position | Member | Responsibility | GitHub |
| :--- | :--- | :--- | :---: |
| **CEO** | **Danlord Farell A. Soriano** | Overall coordination, scope lock, milestones, team evaluation, Demo Day lead | [@Daffy-Ducky](https://github.com/Daffy-Ducky) |
| **CTO** | **Justine Roy P. Salvador** | Technical direction, system integration, repo & README oversight | [@JRSstuff](https://github.com/JRSstuff) |
| **COO** | **Leian Tuquib** | Task tracker, schedules, reminders, meeting minutes & archive | [@adriannaleian18](https://github.com/adriannaleian18) |
| **CFO** | **Genelyn Ubanan** | Hypothetical ₱500,000 budget allocation, expenses & 3-year model | — |
| **CMO** | **Mylde Dawn Mabahin** | Target users, value proposition, survey & demand evidence | — |
| **CPO** | **Fred Lawrence N. Magalso** | MVP feature blueprint, priorities, scope & UI/UX/QA reviews | — |

### Functional Departments

| Department | Members | Focus |
| :--- | :--- | :--- |
| **Software Engineering** | **Justine** (CTO), **Vernald Laguican**, **Kyl Hepos**, **Shawn Hitalada**, **John Kurt Montero** | PWA core, state machine, auth/role guards, listings, video upload, dispute UI |
| **Algorithms & Data** | **Lanz Sarip**, **Mark Bacus**, **Makkin Ditona** | Postgres schema/RLS, Four-Eyes logic, integer-centavo math, proof-video storage |
| **UI & UX Design** | **David Padilla**, **Ferdinand Sumile** | User flows, wireframes, SAFU design system & Demo Day visuals |
| **Quality Assurance & Testing** | **Aldron Gian Pilapil**, **Josephine Anne Aranas**, **Lucky Nasibog** | Test matrices, recorded UI runs, role/access tests, defect logs, Medium Art 3 |
| **Research & Documentation** | **Earl Josh Sadsad**, **Jan Daryll Cordova** | Research paper, literature review, methodology, README & references |

---

## Product Tour & Prototype Screenshots

### 1. Escrow Dashboard
| Desktop View | Mobile View |
| :---: | :---: |
| ![Desktop Dashboard](docs/screenshots/desktop-dashboard.png) | <img src="docs/screenshots/mobile-dashboard.png" width="280" alt="Mobile Dashboard" /> |

### 2. Manual QR Ph Payment (Mobile) & Deal Detail (Desktop)
*(Note: `docs/screenshots/desktop-payment-qrph.png` captured a loading skeleton; mobile view below shows the rendered QR Ph screen.)*

| Desktop Deal Detail | Mobile QR Ph Payment |
| :---: | :---: |
| ![Desktop Deal Detail](docs/screenshots/desktop-deal-detail.png) | <img src="docs/screenshots/mobile-payment-qrph.png" width="280" alt="Mobile QR Ph Payment" /> |

### 3. Staff Verification Console & 1-Click Demo Personas
| Desktop Staff Console | Desktop 1-Click Sign-In |
| :---: | :---: |
| ![Desktop Staff Console](docs/screenshots/desktop-staff-console.png) | ![Desktop Auth Personas](docs/screenshots/desktop-auth-personas.png) |

---

## Key Security, AI Helper & Design Rules

- **Whole Centavos Only:** Monetary amounts are stored as integers (`amount_centavos`), avoiding floating-point rounding bugs.
- **Four-Eyes Rule:** The staff member who verifies an incoming deposit cannot also authorize the outbound seller payout.
- **Duplicate Reference Blocking:** Bank / InstaPay reference numbers use `UNIQUE (direction, reference_number)`.
- **Local Rule-Based Risk Helper (`src/lib/ai-assistant.ts`):** Flags off-platform bypass keywords (Telegram, Viber, personal GCash), checks reference formats, and suggests dispute splits—human staff always make the final decision. No external paid LLM API key is required.
- **SAFU Palette:** Cream `#FFFFE8`, Ink `#1F2A14`, Green `#AACB73`, Lime `#CDE990`, Blush `#FFD4D4`.

---

## Known Bugs & Maintenance Notes (Honest QA Log)

From the Dec 6–18 QA runs (Aldron, Josephine, Lucky, and automated Vitest):
- `BUG-01` (Low): Price field help text mentions centavos while users enter whole pesos.
- `BUG-02` (High): Uploading payment proof triggers a toast, but Staff `Verify Deposits` stayed at `0`.
- `BUG-03` (Medium): Duplicate deal entry appeared in Staff `All Deals`.
- `BUG-04` (High): Newly created deals did not appear under the Dashboard `All` tab.
- `BUG-05` (Medium): On a ₱720,000 test deal, the 3% fee row showed ₱14,400 (2%) instead of ₱21,600 (3%). Mark's PR #13 locks the fee math in whole centavos.
- `BUG-06` / `BUG-07` (High): Action toasts (`Confirm Receipt`, `Mark as Delivered`) fired without updating status badges or dashboards.
- `DEF-01` (High): Buyer account could open `/staff` on the preview app (fix open in Kurt's PR #9).
- **Repo cleanup still pending:**
  1. `supabase/migrations/` on `main` currently contains two files sharing the timestamp `20261121000100` (`safu_core_schema.sql` and `safu_schema_part1_types_tables.sql`) alongside the earlier `20261029*` migrations. Use `supabase/full_schema.sql` for a clean one-click SQL setup until the migrations are deduplicated.
  2. PR #6 left a nested duplicate directory under `src/staff-review/src/staff-review/`; it should be cleaned up in a follow-up PR.
  3. 4 of 71 automated Vitest tests hit live Supabase without mocking and time out offline.

---

## Tech Stack

- **Front End:** React 19, TypeScript, Vite 8, Tailwind CSS v4, Radix UI, React Router, React Hook Form, Zod, Zustand
- **Offline / PWA:** `vite-plugin-pwa` (Workbox), TanStack Query cache, Dexie.js (IndexedDB queue)
- **Back End:** Supabase (PostgreSQL, Row-Level Security, Storage, Realtime, Edge Functions)
- **Tests & Lint:** Vitest, React Testing Library, SQL RLS tests (`supabase/tests/rls_test.sql`), Playwright (`tests/e2e/main-flow.spec.ts`), Oxlint

---

## Setup & Run Locally

**Prerequisites:** Node.js 18+, npm, Git, and a free Supabase project.

1. **Clone and install:**
   ```bash
   git clone https://github.com/JRSstuff/middlemanservice.git
   cd middlemanservice
   npm install
   ```
2. **Initialize Supabase (use `full_schema.sql` for clean setup):**
   - Create a throwaway project at https://supabase.com.
   - Open **SQL Editor** and run `supabase/full_schema.sql` (avoid running the duplicate `20261121000100_*` migration files blindly together via `supabase db push` until the migration cleanup PR is merged).
   - Optionally run `supabase/seed.sql` for sample deals.
   - Confirm every table in **Table Editor** shows **RLS enabled**. For testing the Four-Eyes rule, create **two separate demo staff accounts** with placeholder passwords only.
3. **Configure environment variables:**
   ```bash
   cp .env.example .env
   ```
   Fill in `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, and `VITE_SUPABASE_ANON_KEY`. **Never commit `.env` or real keys.**
4. **Start the app:**
   ```bash
   npm run dev
   ```
   Open `http://localhost:5173`. If an older service worker is cached, press `Ctrl + Shift + R`.

### Demo Accounts
On `/signin`, use the **1-click Demo Persona** buttons (`Buyer Alex`, `Seller Maria`, `Staff Escrow Specialist`) or placeholder login (`buyer@safeswap.dev` / `password123`).

### Tests & Build
```bash
npm test       # Vitest unit & integration tests
npm run build  # TypeScript check + production bundle
npm run lint   # Oxlint
```

---

## Legal Note (Philippines)

This is an educational simulation. Operating a real-money escrow service in the Philippines requires legal and accounting review before launch—including BSP Operator of Payment Systems (Circular No. 1049 / R.A. 11127), a bank Escrow Trust Agreement, AMLC reporting, KYC, BIR tax invoicing, and Data Privacy Act (R.A. 10173) compliance.
