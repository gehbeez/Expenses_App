# EP-023 verification

Local Supabase stack only (ADR-008); no cloud project. Machine: the owner's Linux computer, Android emulator `ep-spike` (emulator only).

## PR A (server, sync refusals, S17 message), 2026-12-25

Stack: `supabase stop`, `supabase start` and `supabase db reset` from this branch, so the stack serves its functions; the edge runtime was restarted (`docker restart supabase_edge_runtime_expense-planner`) after function changes, as it otherwise serves cached code.

| Command | Result |
|---|---|
| `pnpm format:check` | pass |
| `pnpm turbo run lint typecheck test` | 36 of 36 tasks pass |
| `pnpm --filter @expense-planner/sync exec vitest run --config vitest.supabase.config.ts test/admin.supabase.test.ts` | 10 of 10 pass |
| `pnpm --filter @expense-planner/sync test:supabase` | 67 passed, 1 skipped (EP-100 integrity check, run only on request) |
| `pnpm --filter @expense-planner/data-access test:supabase` | 25 of 25 pass |
| `node scripts/admin-roles.mjs` | bad usage exits 2; an unknown email gives `NOT_FOUND`, exit 1 |
| `pnpm --filter @expense-planner/web build:local-cloud`, then `CLOUD_E2E=1 playwright test test/sync.spec.ts --project=chromium --project=firefox` | 26 passed, 2 skipped (WebKit cannot reach the local stack here, as in EP-020) |
| `maestro test apps/mobile/e2e/cloud-signin.yaml` (release build) | pass |
| `maestro test -e SERVICE_KEY=… apps/mobile/e2e/cloud-sync.yaml` (release build) | pass |
| `node scripts/build-catalog.mjs` and `--check` | 188 features, all references resolve (counts only; no PDF, no review page) |

What the admin tests cover (`packages/sync/test/admin.supabase.test.ts`):

1. Every admin function refuses with no role, a wrong role, or the right role at `aal1`, and each refusal is audited as `denied`. The TOTP helper matches the RFC 6238 test vectors.
2. The roles script grants and removes roles; `admin_my_roles` and sign-in logging.
3. `admin_private` is not reachable over the API; an admin account sees no other owner's rows, and its pull is refused.
4. The leak scan: an account is seeded with financial data in every public table with an `owner_id` column (found from the catalog at run time), and no admin response with any role holds any of its values.
5. Suspend and restore through `admin-action`: the device pauses and keeps its waiting change, pull is refused, signing in is refused as suspended, and after restore sync resumes; the audit events carry the reasons.
6. An admin account can neither link nor pull.
7. Sync health counts pushes by outcome.
8. A minimum data format of 999 pauses a device with `formatTooOld`; it is set back to 1, audited with its old and new values.
9. Audit events cannot be updated, deleted or truncated, and survive `purge_owner`.

### S17 sign-out after leaving and coming back (found and fixed in this PR)

On `main` since EP-020: after S17 was left and opened again, Sign out kept showing the signed-in panel until S17 was reopened, because the screen reused its cached resume result. Fix: sign-out drops that result, on web and Android.

| Check | Without the fix | With the fix |
|---|---|---|
| Web, `sync.spec.ts` "sign out after leaving S17 and coming back…", Chromium and Firefox | 2 failed | 2 passed |
| Android, `cloud-signin.yaml` (leaves S17 and reopens it before signing out) | failed at "cloud-email is visible" after Sign out | passed |

### Not done or not tested in PR A

- iOS: not tested (EP-086).
- The suspended-account message on Android: S17 shows pause and problem messages through the same shared keys as web, and the web test checks them; no Android flow suspends an account.
- The admin app (`apps/admin`), its screens, lint boundary and secret check: PR B.

## PR B (the admin app), 2026-12-25

Merged as PR #145 (88dad3b) after both CI checks passed (`verify` 9m18s, `e2e-web` 23m25s, run 51840454562). EP-023 Done.

The same local stack (PR A's migration and functions, which match `main`).

| Command | Result |
|---|---|
| `pnpm --filter @expense-planner/admin build` | static export of 5 screens; `check-secrets: no server-side key in out/` |
| `check-secrets.mjs` on a copy of `out/` with the local service key added to one chunk | fails, exit 1, naming the file and `service_role key` |
| `pnpm --filter @expense-planner/config exec vitest run test/boundaries.test.ts` | 19 of 19 pass, 3 of them the new admin rule |
| `pnpm --filter @expense-planner/ui exec vitest run` | 222 of 222 pass (the admin message keys in both languages) |
| `pnpm --filter @expense-planner/admin build:local-cloud`, then `playwright test --project=chromium --project=firefox` | 10 of 10 pass (5 tests in each browser) |

The admin tests (`apps/admin/test/admin.spec.ts`):

1. An account without an admin role is turned away after the email code, before any second factor; no factor is made for it.
2. `support` and `auditor`: the first sign-in sets up the authenticator; only Accounts and Audit log are offered; a lookup that matches nothing, then one by email in other letter case; suspend needs a reason and a confirmation, bans the auth user and shows Suspended; restore lifts the ban; the audit log lists both with their reasons, and the sign-in; a later sign-in asks for the authenticator code only. Axe on each screen.
3. `support` only: Configuration, Audit log and Sync health are not offered; opening each by its address shows "Not allowed", and the server records each as `denied`.
4. and 5. `operations` and `platform`, in English and in Arabic (right to left): sync health counts match the database; the minimum data format refuses 0, asks before 2, is saved, then set back to 1; no sideways scroll and axe at 320 and 1280 px.

### Not done or not tested in PR B

- WebKit: it cannot reach the local stack here (as in EP-020). CI: no local stack, so the admin tests do not run there.
- Screenshots and a look review: an internal tool, not a consumer screen.
- iOS: no admin app on mobile.
