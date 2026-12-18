# Proof-video Edge Functions (Makkin)

Thin wiring around the tested modules in `_shared/`. Tests: `tests/proof-video/` (run with `npm test`).

| Function | Who may call it | Uses |
|---|---|---|
| `issue-challenge` | signed-in seller | `challenge.ts` |
| `validate-upload` | signed-in buyer or seller | `uploadService.ts`, `uploadValidation.ts` |
| `get-video` | signed-in deal participant or staff (checked by the database) | `videoAccess.ts` |
| `retention-job` | scheduler only (service key) | `retention.ts` |
| `ai-dispute-assistant` | signed-in staff | `aiDispute.ts`, `anthropicClient.ts` |

Secrets (`supabase secrets set`, never in a file): `AI_API_KEY`, `AI_MODEL`.
`ai-dispute-assistant` has not been deployed or tested live. The other four were run on a test project (see docs/proof-video/DATA_HANDLING.md).
Payloads: `docs/proof-video/API_CONTRACTS.md`.
