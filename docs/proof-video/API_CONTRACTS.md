# SAFU Edge Function API Contracts (for Kyl, Vernald and staff screens)

**Owner:** Makkin (Algorithms and Data) | **Date:** 2026-12-02 | **Source of truth:** the code in `supabase/functions/*` and `_shared/*`

## How to call any function
- URL: `https://<project-ref>.supabase.co/functions/v1/<function-name>`, method **POST**.
- Headers: `Authorization: Bearer <the signed-in user's access token>` and `apikey: <publishable key>`.
  With `supabase-js`, `supabase.functions.invoke(name, { body })` adds both for you.
- Not signed in: **401** `{ "error": "Sign in first." }`.
- Do **not** show raw errors to users. Use the `message` field, or the friendly texts in `FORM_VALIDATION.md`.
- In `supabase-js`, a 4xx/5xx comes back as `error`; read the JSON body with `await error.context.json()`.

| Function | Who may call it | Used by |
|---|---|---|
| `issue-challenge` | the seller of the deal | recorder (Kyl) |
| `validate-upload` | the buyer or seller of the deal | recorder, buyer unboxing (Kyl) |
| `get-video` | buyer or seller of the deal; staff only if the deal has a dispute | deal page, dispute screens, staff review |
| `ai-dispute-assistant` | **staff only** | staff review screen (Lanz, David wireframes), **not** the buyer/seller dispute modal |
| `retention-job` | the scheduler only (service key) | nobody in the app |

## 1. `issue-challenge`: get the 4-character code
Request (JSON): `{ "dealId": "<uuid>" }`

Success **200**:
```json
{ "ok": true, "code": "K7QM", "issuedAt": "2026-12-02T01:00:00.000Z", "expiresAt": "2026-12-02T01:15:00.000Z" }
```
Rejected **422**: `{ "ok": false, "code": "<CODE>", "message": "..." }` with CODE one of
`DEAL_NOT_FOUND`, `WRONG_STAGE` (deal must be `ESCROW_HELD`), `SHIPPING_WINDOW_EXPIRED` (48 hours from payment).

Rules for the screen:
- Show the code on screen while recording. Asking again gives a **new** code and cancels the old one.
- The recording must **start after** `issuedAt`, and the upload must reach the server **within 15 minutes of `issuedAt`**.

## 2. `validate-upload`: send a video
Request: **multipart/form-data** (a `FormData`), not JSON.

| Field | Required | Value |
|---|---|---|
| `dealId` | yes | deal uuid |
| `kind` | yes | `seller_proof`, `packing`, `unboxing` or `return` |
| `source` | yes | exactly `in_app_camera` (anything else is rejected as a gallery upload) |
| `file` | yes | the video; `file.type` must be `video/mp4` or `video/webm`; max **50 MB** |
| `challengeCode` | `seller_proof` only | the code from `issue-challenge` |
| `recordingStartedAt` | `seller_proof` only | ISO time when recording began |

Who may send which kind, and when:
| kind | uploader | deal status must be | window |
|---|---|---|---|
| `seller_proof` | seller | `ESCROW_HELD` | 48 hours from payment |
| `packing` | seller | `PROOF_VERIFIED` | 48 hours from payment |
| `unboxing` | buyer | `DELIVERED` | 24 hours from delivery |
| `return` | buyer | `RETURN_IN_TRANSIT` | none set |

Success **200**: `{ "ok": true, "videoId": "<uuid>", "storagePath": "...", "fingerprint": "<64 hex>" }`
Rejected **422**: `{ "ok": false, "code": "<CODE>", "message": "..." }`. Codes:
`DEAL_NOT_FOUND`, `NOT_A_PARTY`, `WRONG_ROLE`, `WRONG_STAGE`, `SHIPPING_WINDOW_EXPIRED`, `UNBOXING_WINDOW_EXPIRED`,
`GALLERY_UPLOAD_BLOCKED`, `EMPTY_FILE`, `FILE_TOO_LARGE`, `BAD_FILE_TYPE`, `FILE_TYPE_MISMATCH`,
`CODE_MISSING`, `NO_ACTIVE_CODE`, `CODE_MISMATCH`, `CODE_ALREADY_USED`, `CODE_EXPIRED`, `RECORDING_BEFORE_CODE`,
`DUPLICATE_VIDEO`, `UPLOAD_FAILED`. (A deal you are not part of looks the same as a missing deal.)

```ts
const form = new FormData();
form.append('dealId', dealId);
form.append('kind', 'seller_proof');
form.append('source', 'in_app_camera');
form.append('challengeCode', code);
form.append('recordingStartedAt', startedAt.toISOString());
form.append('file', blob, 'proof.mp4');            // blob.type must be 'video/mp4' or 'video/webm'
const { data, error } = await supabase.functions.invoke('validate-upload', { body: form });
```
Buyer unboxing must also be recorded in the app (same `source`), as the Research Paper requires.

## 3. `get-video`: open a saved video
Request (JSON), **one** of:
- `{ "videoId": "<uuid>" }` returns a link that works for **5 minutes**:
  `{ "ok": true, "videoId": "...", "kind": "seller_proof", "mimeType": "video/mp4", "url": "https://...", "expiresInSeconds": 300 }`
- `{ "dealId": "<uuid>" }` returns the videos of the deal that you may see (no links, ask for each link separately):
  `{ "ok": true, "dealId": "...", "videos": [ { "id", "kind", "mimeType", "sizeBytes", "uploadedAt" } ] }`

Errors: **400** `BAD_REQUEST` (not a uuid) | **404** `VIDEO_NOT_FOUND` (missing **or** not allowed: the same answer) |
**410** `VIDEO_DELETED` (removed by the retention job) | **500** `SERVER_ERROR`.
Links expire: ask again for a fresh one when the user presses play.

## 4. `ai-dispute-assistant`: recommendation for STAFF
Staff only: **403** `{ "error": "Staff only." }` for anyone else. It **recommends**; it never changes a deal. Staff decide under Four-Eyes.

Request (JSON): `{ "packet": { ... } }`. The packet has **exactly** these keys, no free text:
```json
{
  "dealStatus": "STAFF_ARBITRATION",          // or "RETURN_INSPECTION"
  "amountCentavos": 850000,                   // whole centavos > 0
  "issueType": "functional_failure",          // or "physical_condition"
  "reportDay": 3,                             // 1 to 7
  "buyerOfferBps": 1000,                      // null or 1 to 2000 (1000 = 10%)
  "sellerCounterBps": 500,                    // null or 0 to 2000; not above the offer; needs an offer
  "defectCategory": "hardware_major",         // hardware_major | functional_minor | cosmetic_minor | none_found
  "defectDisclosedBySeller": false,
  "evidence": { "serialsMatchUnboxing": true, "sealIntact": true, "duplicateFingerprint": false,
                "proofCodeValid": true, "videoEditedSuspected": false },
  "returnedUnitResult": "not_applicable",     // not_applicable | defective | fully_functional | serial_mismatch
  "returnShippingCentavos": 0                 // whole centavos >= 0
}
```
Success **200**: `{ "ok": true, "recommendation": { "verdict", "discountBps", "minorCosmetic", "buyerRefundCentavos", "sellerReleaseCentavos", "reasons": [], "flags": [], "source": "ai" | "rules_fallback", "requiresHumanDecision": true } }`
- `verdict`: `discount`, `reject_claim`, `return_ordered`, `full_refund`, `restocking_settlement` or `needs_staff_judgment`.
- The refund and release amounts are computed on the server with whole-number math, never by the model.
- If the AI service fails, the answer still comes back with `source: "rules_fallback"`.

Bad packet **422**: `{ "ok": false, "errors": ["..."] }`.
Needs the secrets `AI_API_KEY` and `AI_MODEL` on the project (CTO).

## 5. `retention-job`: not for the app
Called once a day by the scheduler with the service key. Optional body `{ "dryRun": true }`.
Returns `{ checked, deleted: [], keptOpenDispute: [], keptNotExpired: [], errors: [], dryRun }`.

## Fixed numbers (team assumptions, change in one place each)
Max file 50 MB | MP4 and WebM only | code valid 15 minutes | shipping window 48 hours | unboxing window 24 hours |
link valid 5 minutes | retention **90 days (under discussion with CFO and Research: 7 or 90)**.

## What has been tested on a live project
Tested live: `get-video` (missing video 404, bad id 400, stranger's deal list empty); `validate-upload` accepted a 49 MB body and reached its deal check.
Logic tested only with unit tests (56 passing): successful upload, `issue-challenge`, `ai-dispute-assistant`, `retention-job`.
Not yet run end to end with a real deal and a real video: needs QA (task #39).
