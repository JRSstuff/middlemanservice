# SAFU Data Handling Notes (Tracker task #64)

**Owner:** Makkin (Algorithms and Data) | **For:** the README and Research Paper Section 2.4 | **Status:** DRAFT 2026-12-05
SAFU is a simulated startup: all data below is test data. These notes describe the design, not a legal compliance review.

## 1. What is stored, and where
Everything lives in one Supabase project (Postgres database + private Storage bucket).

| Data | Where | What exactly | Who can read it |
|---|---|---|---|
| Proof videos (files) | Storage bucket `proof-videos` (private) | MP4 or WebM, path `<dealId>/<kind>/<videoId>.<ext>` | Buyer and seller of that deal; staff only if the deal has a dispute |
| Video records | table `videos` | deal, uploader, kind, path, type, size, SHA-256 fingerprint, challenge code and issue time (seller proof), upload time, deleted time | Same as the files |
| Proof codes | table `video_challenges` | the 4-character code, deal, seller, issue time, used or replaced time | The seller of that deal (their own code); staff on disputed deals. Only server functions can write |
| Dispute record | tables `disputes`, `dispute_reviews` | issue type, description typed by the buyer (10 to 4000 characters), offer and counter, staff review | Deal parties; staff |
| Audit log | table `deal_events` | append-only list of what happened to a deal (for example "video deleted") | Deal parties; staff on disputed deals. Nobody can edit or delete entries |
| Accounts | table `profiles` | display name, role, "18+ checked" time (simulated) | The user; server functions |
| Listings and deals | `listings`, `serials`, `disclosures`, `deals` | what the seller types, device serial numbers, amounts in centavos, status, timers, waybill number | Per the deal rules |

## 2. Limits
| Item | Limit |
|---|---|
| Video size | 50 MB, MP4 or WebM only (checked by the server and by the bucket) |
| Proof code | 4 characters, valid 15 minutes, one use |
| Shipping window | 48 hours from payment; unboxing window 24 hours from delivery |
| Video link | Signed link, valid 5 minutes. No permanent public link exists |
| Same video twice | Not accepted (SHA-256 fingerprint must be new) |
| Retention | Videos are deleted **90 days after upload, and never while a dispute is open** (**OPEN: the team is deciding 7 or 90 days with the CFO and Research**) |

## 3. How access is controlled
- Rules live in the database (row-level security and a storage policy), so a bug in a screen cannot open a video to the wrong person. A person who may not see a video gets the same "not found" as for a missing video.
- Browsers cannot write videos, deals, disputes or the audit log. Only server functions with a server key can.
- The server computes the video fingerprint itself and does not trust the browser's value.
- Tested on a live Supabase test project: the storage security test (25 checks) and the live `get-video` access test (15 cases). See `TEST_RESULTS_live_video_access.csv` and `STORAGE_DESIGN.md` section 7.

## 4. Deletion
A daily job removes the file from storage, then marks the video record `deleted_at`, and writes "video deleted" to the audit log. It can be run again safely, and a dry run lists what it would delete. The record (without the file) and its fingerprint stay, so a deleted video cannot be uploaded again.

## 5. What goes to the AI provider
Only the structured evidence checklist for a dispute (yes/no checks, a defect category and whole numbers). **No names, no videos, no free text** is sent. The key is stored as a project secret, never in the repository. The AI only recommends; two staff members decide (Four-Eyes).

## 6. What is not stored by these modules
Payment card data, ID document images (the 18+ check is simulated and stores only a time), location data, and video thumbnails or transcripts. Payments are handled by the Manual QR Ph flow built by the CTO, outside these modules.

## 7. Limits and honest gaps
- The retention period (7 or 90 days) is not decided.
- The Supabase region (where the data physically sits) is **[to be confirmed by the CTO]**.
- Link expiry (5 minutes) is set in code and unit tested, but was not measured live.
- The live access test used database rows and placeholder files, not real video footage.
- This design follows the principles of the Data Privacy Act of 2012 (RA 10173): collect only what is needed, restrict access, limit retention. It is not a legal compliance review.

## 8. Short paragraph for the Research Paper
> SAFU stores proof videos in a private cloud bucket and keeps a database record for each video (deal, uploader, type, size, a SHA-256 fingerprint and timestamps). Only the buyer and seller of a deal can open a video, and staff can open it only after a dispute exists; access is enforced by database rules, not by the screens. Links expire after five minutes, files are limited to 50 MB in MP4 or WebM format, and the same file cannot be uploaded twice. Videos are deleted automatically after the retention period, unless a dispute is open, and every deletion is written to an append-only audit log. The dispute assistant receives only a structured checklist, never names, videos or free text. All data in the prototype is simulated.
