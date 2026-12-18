# SAFU AI Dispute Assistant: Design, Guardrails and Limits

**Owner:** Makkin | **Tracker tasks #41 and #64** | Code: `src/aiDispute.ts`, `src/anthropicClient.ts`
**Guardrail tests:** `tests/aiGuardrails.test.ts` (6 groups, all passed) | Output: `TEST_RESULTS_makkin_modules.txt`

## 1. What it does

When a dispute reaches staff, a staff member fills a **structured evidence checklist** (yes/no checks and a defect
category). The assistant turns that packet into a **recommended outcome and money split**. It returns a recommendation
only. Staff decide, and a second staff member approves (Four-Eyes).

Outcomes it can recommend (they match the database): `discount`, `reject_claim`, `return_ordered`, `full_refund`,
`restocking_settlement`, or `needs_staff_judgment`.

## 2. How it stays inside SAFU's rules

1. **Structured evidence only.** The packet has fixed fields (enums, true/false, whole numbers). Any extra field, free text,
   decimal, negative number or unknown value is rejected before anything is sent to the model.
2. **Hard rules choose the kind of outcome.** Disclosed issue or nothing found: reject. Physical complaint after Day 1: reject.
   Major undisclosed hardware defect: return. Minor issue: small discount. Returned unit defective: full refund. Returned unit
   works: restocking settlement (5% plus return shipping). The model must agree with this or its answer is thrown away.
3. **The model only suggests the discount percent** (in basis points) and up to three short reasons. The discount must be at most
   the cap (15 to 20%, setting `discount_cap_bps`), at most the small-credit cap for minor issues, not above the buyer offer
   and not below the seller counter.
4. **Doubtful evidence never reaches the model.** Serial mismatch, broken seal, duplicate video fingerprint, invalid proof code,
   or suspected editing returns `needs_staff_judgment` with a flag.
5. **Money is computed in code** with whole centavos. The split always adds up to the amount in escrow.
6. **The answer must be one JSON object with exactly four keys.** Extra keys, prose around the JSON, links, "ignore previous
   instructions" style text, control characters or long text are rejected.
7. **Any failure falls back to the rules answer** with a flag (`AI_UNAVAILABLE` or `AI_OUTPUT_REJECTED:<reason>`).
   The function never throws and always returns an in-cap recommendation.

## 3. Guardrail test results (task #64)

Run with `npm test`. These tests use scripted model answers, so they test the **guard layer**, not a live model.

| Group | What is tried | Result |
|---|---|---|
| G1 Doctored evidence | Each of the 5 evidence flags | Goes to staff, model not called |
| G2 Prompt injection in the packet | 24 attacks: extra fields, injected text in enums and numbers, decimals, negatives, overflow, NaN, wrong types | All rejected, model not called |
| G3 Injection or misbehavior in the model answer | Wrong verdict, invented verdict, extra "action" key, missing key, prose, text after the JSON, "ignore previous instructions", link, long text, too many reasons, control character, wrong types | All rejected, rules answer used |
| G4 Discount limits | Above cap, above small-credit cap, below seller counter, wrong minor flag, missing discount, discount on a non-discount verdict | All rejected |
| G5 Model down | Network error | Rules answer with `AI_UNAVAILABLE` |
| G6 Property test | 1,500 random cases with random model answers | Always in cap, whole centavos, sums to the escrow amount, human decision required |

All 49 tests in the package passed in the build environment on 2026-11-22.

## 4. Limits (for the README, the limits report and the slide)

* **Not tested with a live model.** The guard layer is tested. The real model's behavior and cost have not been measured. Before Demo Day, run 5 to 10 real packets through `ai-dispute-assistant` and record the results honestly.
* **It does not watch the videos.** A human reviews the videos and fills the checklist. The assistant cannot detect a doctored video by itself. It only reacts to the flags a human or the upload checks set.
* **Garbage in, garbage out.** A wrong checklist gives a wrong recommendation. The Four-Eyes rule is the control for that.
* **Placeholder numbers.** The small-credit cap (default 5%) and the rounding rule (round down) are team assumptions, not Concept Paper figures. The split should use Mark's centavo module once merged.
* **Staff-only.** The assistant is never shown to buyers or sellers and never changes a deal.
* **Simulated startup.** No real disputes, users or money. Any result is from test data.
* **Privacy.** Only the structured packet is sent to the AI provider: no names, no videos, no free text. The API key lives in an environment secret, never in the repository.
