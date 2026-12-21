# Edge Function wiring (Makkin)

These four functions are thin wiring around the tested modules in `makkin/src/`.
Before deploying, copy `makkin/src/*.ts` to `supabase/functions/_shared/`.

**Not run in the build environment.** The logic inside `_shared` is covered by tests (49 passing).
The wiring below (Supabase client calls) must be exercised once on the real project: follow `makkin/docs/STORAGE_DESIGN.md`, section 6.

| Function | Who may call it | Uses |
|---|---|---|
| `issue-challenge` | signed-in seller | `challenge.ts` |
| `validate-upload` | signed-in buyer or seller | `uploadService.ts`, `uploadValidation.ts` |
| `retention-job` | scheduler only (service key) | `retention.ts` |
| `ai-dispute-assistant` | signed-in staff | `aiDispute.ts`, `anthropicClient.ts` |

Secrets (set with `supabase secrets set`, never in a file): `AI_API_KEY`, `AI_MODEL`.
`SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are provided to Edge Functions by Supabase.
