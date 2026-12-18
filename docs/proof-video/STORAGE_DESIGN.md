# SAFU Proof-Video Storage, Upload Validation and Retention

**Owner:** Makkin (Algorithms and Data) | **Tracker tasks #17, #18, #40, #63**
**Files:** `sql/20261121000200_safu_proof_video_storage.sql`, `sql/20261121000300_safu_video_retention.sql`,
`src/uploadValidation.ts`, `src/uploadService.ts`, `src/challenge.ts`, `src/retention.ts`,
`supabase/functions/*`, tests in `tests/proof-video/` and `supabase/tests/`.

Apply Lanz's core schema first (`lanz/sql/20261121000100_safu_core_schema.sql`), then the two migrations above.

## 1. Storage design (task #17)

| Item | Decision |
|---|---|
| Bucket | `proof-videos`, **private** (not public) |
| Access | Short-lived **signed URLs** (300 seconds). A signed URL can only be made by a party of the deal, or by staff when a dispute exists on the deal |
| Who writes | Only the `validate-upload` Edge Function (service role). Browsers have **no** insert, update or delete right on the bucket |
| Path | `<deal id>/<kind>/<video id>.<mp4 or webm>`. Kinds: `seller_proof`, `packing`, `unboxing`, `return` |
| File types | `video/mp4`, `video/webm` only. The first bytes of the file must match the declared type |
| Size limit | **50 MB** per file |
| Gallery uploads | Blocked: the app sends `source = in_app_camera`, anything else is rejected |

> **Team assumptions.** The Concept Paper gives no file size or file type limit. 50 MB was chosen so it fits
> the Supabase free plan's file size cap (check the current limit in your project's Storage settings; it can
> change). MP4 and WebM are what in-app recording produces on iPhone and Android browsers. The team can
> change the numbers: edit the bucket row in the migration and `LIMITS` in `uploadValidation.ts` together.

**Who can read a file** (`can_read_proof_object`): the buyer or seller of the deal, and staff only when the deal
has a dispute. A video that the retention job has marked deleted is no longer readable.

## 2. Upload validation (task #18)

Checks run in this order and stop at the first failure (code in brackets):

1. The uploader is the buyer or seller of the deal (`DEAL_NOT_FOUND`; a deal you are not part of looks the same as a missing deal).
2. The role may upload this kind: seller uploads `seller_proof` and `packing`; buyer uploads `unboxing` and `return` (`WRONG_ROLE`).
3. The deal is at the right stage: proof in `ESCROW_HELD`, packing in `PROOF_VERIFIED`, unboxing in `DELIVERED`, return in `RETURN_IN_TRANSIT` (`WRONG_STAGE`).
4. Inside the window: 48 hours from payment for proof and packing, 24 hours from delivery for unboxing (`SHIPPING_WINDOW_EXPIRED`, `UNBOXING_WINDOW_EXPIRED`).
5. Recorded in the app (`GALLERY_UPLOAD_BLOCKED`).
6. File: not empty, at most 50 MB, MP4 or WebM, and the bytes match the type (`EMPTY_FILE`, `FILE_TOO_LARGE`, `BAD_FILE_TYPE`, `FILE_TYPE_MISMATCH`).
7. Seller proof only, the 4-character code: present, issued for this deal, not used before, matches, **not older than 15 minutes** when the server receives the upload, and the recording started after the code was issued (`CODE_MISSING`, `NO_ACTIVE_CODE`, `CODE_ALREADY_USED`, `CODE_MISMATCH`, `CODE_EXPIRED`, `RECORDING_BEFORE_CODE`).
8. **Fingerprint:** the server computes the SHA-256 of the file. The same file can never be stored twice (`DUPLICATE_VIDEO`). The fingerprint is saved on the `videos` row, and a database unique constraint backs it up.

**Codes.** 4 characters from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` (no I, O, 0, 1), generated with the secure random generator.
One live code per deal. A code is marked used **before** the file is stored, so if anything fails the seller asks for a new code (the safe direction).
The 15 minutes are counted until the server has the whole file. The database also enforces `uploaded_at <= code_issued_at + 15 minutes`.

**Honest limits.** The server cannot prove a video came from the live camera: the app reports it. The defenses are the
random code shown in the video, the 15-minute window, the recording start time, the file fingerprint, and staff review.
A determined fraudster is not stopped by software alone; this is why staff review and the Four-Eyes rule exist.

**Open risk to check once.** Large uploads through an Edge Function may hit a request size limit. Before relying on this
path, upload a 50 MB test file. If it fails, switch to a **signed upload URL into a staging folder** and let the function
validate the stored file with the same `handleUpload` logic. Only the wiring changes.

## 3. Retention (task #40)

Rule from Concept Paper 4.2: videos are kept 90 days, or until any open dispute closes.
A video is deleted only when **both** are true: 90 days since upload, and no open dispute on the deal
(dispute row not `resolved`, or the deal is in `NEGOTIATION`, `STAFF_ARBITRATION`, `RETURN_IN_TRANSIT` or `RETURN_INSPECTION`).

* `videos_retention_candidates(now)` lists videos older than 90 days with their deal and dispute status.
* `retention.ts` decides. It removes the file first, then calls `mark_video_deleted`. Each step is safe to repeat.
* `mark_video_deleted` re-checks both rules in the database and refuses with `SF020` if either fails, and writes a `video_deleted` event to the audit log.
* One failing video never stops the others. Failures are listed in the job report and retried on the next run.
* A `dryRun` option reports what would be deleted without changing anything.

**Schedule it** (once a day) from the Supabase Dashboard cron/scheduler to call the `retention-job` function with the
service-role key stored in the project's secret vault. Do **not** paste the key into SQL or into the repository.

**Assumption (OQ-9):** the 90 days count from each video's upload time (the paper does not say from when).

## 4. Edge Functions

| Function | Caller | Purpose |
|---|---|---|
| `issue-challenge` | seller | Issues the 4-character code for the live proof video |
| `validate-upload` | buyer or seller | Validates and stores a video, writes the `videos` row |
| `retention-job` | scheduler | Runs the 90-day cleanup |
| `ai-dispute-assistant` | staff | Returns a recommendation for a structured evidence packet |

Deploy with `supabase functions deploy <name>` after copying `src/*.ts` into `supabase/functions/_shared/`.

## 5. Tests

| Where | What | Result so far |
|---|---|---|
| `tests/uploadValidation.test.ts`, `uploadService.test.ts`, `challenge.test.ts` | Bad uploads rejected (gallery, wrong role, wrong stage, expired code, duplicate, bad type, spoofed type, too large), fingerprint stored for every accepted video | **Passed** in the build environment |
| `tests/retention.test.ts` | Day 89 kept, day 90 deleted, disputed deals skipped, retry after failure, dry run | **Passed** in the build environment |
| `supabase/tests/20261121000200_storage_security_test.sql` | Cross-user file access, bucket settings, challenge-code isolation, retention functions | **Not yet run** (needs a Supabase project) |
| `supabase/tests/20261121000200_storage_cleanup_check.sql` | Orphan files, missing files, overdue deletions | **Not yet run** |

Full output of the passed tests: `TEST_RESULTS_makkin_modules.txt` (49 tests, 49 passed).

## 6. How to run the storage security test and cleanup check (task #63)

1. Apply the three migrations (core schema, storage, retention) to a fresh or throwaway Supabase project.
2. Run `supabase/tests/20261121000200_storage_security_test.sql` as the postgres role. Expect 25 `PASS` messages and `ALL SAFU STORAGE SECURITY TESTS PASSED`. It rolls back its own data.
3. Run `supabase/tests/20261121000200_storage_cleanup_check.sql` after the retention job has run. Each of the four queries must return zero rows.
4. Deploy the four Edge Functions and do one real upload with a 50 MB test file and one dry run of `retention-job`.
5. Fill in section 7.

## 7. Storage security test log

| Date | Run by | Project | Security test (PASS count) | Cleanup check (rows found) | Real upload and dry run OK | Notes |
|---|---|---|---|---|---|---|
| | | | | | | |
