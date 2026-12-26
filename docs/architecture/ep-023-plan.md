# EP-023 plan: protected admin portal and audit logging

**Backlog ID:** EP-023 (P2, R1)
**Catalog ID:** F-16.12, Admin portal and audit logging
**Status:** Approved by the product owner on 2026-12-25 with D1 to D10 as recommended, revision 2 (section 9): two PRs, TOTP on in the local stack, new R2 item EP-085. PR A (server, sync refusals, S17 message) merged (PR #144, f42e5a5); PR B (the admin app, section 10) merged (PR #145, 88dad3b). EP-023 Done. Local Supabase stack only. Earlier: deferred on 2026-11-15 until just before the first cloud project.
**Governing ADRs:** ADR-008 (administrators have no access to financial data; no production use before legal review), ADR-007, ADR-018, ADR-009, ADR-014.
**Depends on:** EP-019 (PR #47). Also uses EP-020 (sign-in) and EP-021 (sync-push). All merged.
**Blueprint:** §36 Admin Portal, §32 `audit_events`, §35 error envelope.

---

## 1. Goal and done-when

A separate admin web app, `apps/admin`, lets the people who run the service do the small set of jobs they need: find an account, see whether it syncs, suspend or restore it, set the minimum data format, and read who did what. It never shows a user's transactions, balances, wallets, categories, contacts, notes or receipts. The browser holds no secret: every permission is checked in the database or an Edge Function, so hiding a button is never the only safeguard.

**Done when** (backlog, plus the blueprint's §36 default rule):

1. Roles are enforced on the server. A signed-in user without an admin role, or an admin without the role an action needs, gets `FORBIDDEN` from every admin function. This is tested by calling the functions directly, not through the UI.
2. Admin actions need MFA. A session without a verified TOTP factor (`aal2`) gets `FORBIDDEN`.
3. No admin function returns financial data. A test seeds an account with wallets, transactions and notes, then calls every admin function with every role and checks that no response contains a financial table's rows, amounts, names or notes.
4. An admin cannot read or write user tables directly. RLS denies an admin account the rows of other owners, as it does for any user.
5. Every admin change writes one append-only audit event in the same transaction. Nobody can update or delete one, admins included.
6. Suspending an account stops its sync (push and pull answer `ACCOUNT_SUSPENDED`), and the app says so on S17 while local use keeps working. Restoring the account lets sync resume.
7. No service-role key reaches the admin bundle (the same build check as `apps/web`).
8. English and Arabic layouts, keyboard use and axe checks pass on the admin screens. As always, passing axe is not proof of accessibility.
9. `pnpm format:check`, `lint`, `typecheck`, `test`, `test:supabase`, the catalog check, the admin E2E, the web E2E sync specs and the Maestro cloud-sync flow pass.

Not in EP-023: any cloud project or deployment (ADR-008), exceptional support access to user data (ADR-008: out of scope for v1), and the screens deferred in D1.

---

## 2. How it works (summary)

```
apps/admin (static Next.js, anon key only)
   │  sign in: email code + TOTP  →  session at aal2
   │
   ├─► admin.* RPCs (SECURITY DEFINER, Postgres)   reads and simple changes
   │      check: auth.uid() has the role, jwt aal = aal2
   │      write: change + admin_audit_events row, one transaction
   │      return: only non-financial columns
   │
   └─► admin-action Edge Function                  suspend / restore
          checks the caller the same way, writes status + audit row,
          then bans or unbans the auth user (service role stays on the server)

sync-push and pull_changes  ──► refuse ACCOUNT_SUSPENDED for a suspended owner
```

- **Roles** live in `admin_roles (user_id, role, granted_at, granted_by)`. Clients cannot read or write it; only the admin functions read it.
- **Admin functions** live in their own `admin` schema, are granted to `authenticated` only, and each starts with one shared check, `admin.require_role(role)`, which raises `FORBIDDEN` unless the caller holds the role and the session is `aal2`.
- **Audit events** are in `admin_audit_events`, append-only by trigger (no update or delete for any role, `purge_owner` included), so the record of an action outlives the account it touched.
- **Account status** is `account_status (owner_id, status, changed_at)`, read by `sync-push` and `pull_changes`.

---

## 3. Decisions for the owner (recommendations first)

### D1. Screens in R1
**Recommend:** five screens in R1: sign-in with MFA, account lookup, sync health, configuration (minimum data format only) and audit log.
Deferred to a new R2 item, EP-085: the system category catalog, feature flags, app versions and supported currencies (the apps do not read any of them from the server today, so a screen would change nothing), and privacy requests (users can already delete their own cloud data, EP-020; export and retention workflows wait for the ADR-008 legal review).
*Alternative:* all seven blueprint screens now, which adds server-driven config that no client reads yet.

### D2. Roles
**Recommend:** four roles in R1, from blueprint §36: `support` (account lookup, suspend and restore), `operations` (sync health), `platform` (configuration) and `auditor` (audit log, read only). One person may hold several. The content and privacy roles come with EP-085.

### D3. Who grants roles
**Recommend:** a role is granted or removed only by a server-side script, `pnpm --filter @expense-planner/admin roles:grant <email> <role>`. It runs with the service role on the machine that runs the stack, and writes an audit event like any other change. There is no role screen in R1, so a stolen admin session cannot grant itself more.
*Alternative:* a role screen for `platform` admins.

### D4. MFA
**Recommend:** Supabase Auth TOTP (an authenticator app). It needs `[auth.mfa.totp] enroll_enabled` and `verify_enabled` set to true in `supabase/config.toml`. This affects the local stack only, and the consumer apps never enroll a factor. The first sign-in enrolls the factor; every later sign-in asks for a code. Tests compute TOTP codes with Node's `crypto` (RFC 6238), so no new dependency is needed. The config file's comment says MFA needs the Pro plan. I believe TOTP is free and only phone MFA is paid, but this is for the ADR-008 review to confirm before any cloud project.

### D5. Account lookup, not a browsable list
**Recommend:** support finds an account by its exact email or account id. There is no list of all users. The result shows the account id, email, created date, last sign-in, status, whether a profile is linked, the last push and pull times and the last sync error code. It does not show record counts, which would reveal how active someone's finances are. Each lookup also writes an audit event, because it reveals an email.
*Alternative:* a paged list of all accounts. Easier to use, but it exposes every email to every support admin.

### D6. Suspension
**Recommend:** suspending an account bans the auth user (sign-in and token refresh fail) and sets its status to suspended. `sync-push` and `pull_changes` refuse with `ACCOUNT_SUSPENDED`, which covers an access token that is still valid (up to 1 hour). On the device, S17 shows "Sync is turned off for this account. Your data on this device is unchanged." Local data is never touched (offline-first; ADR-008). Restoring reverses both steps. A reason is required, from a short list (security, abuse, user request, other), and is stored in the audit event. There is no free text, so personal details stay out of the log.

### D7. Sync health
**Recommend:** aggregate figures only. Accounts that synced in the last 24 hours and 7 days, push outcomes in the last 24 hours by code (accepted, replay, conflict, rejected, suspended), and the 20 latest refusals with time, code and account id, and no payload. This needs a small `sync_activity` table: one row per owner with the last push, last pull and last error code, plus a 24-hour outcome counter per code. `sync-push` and `pull_changes` update it, and it holds no record data.
*Alternative:* skip sync health in R1. EP-026 adds observability anyway.

### D8. Audit scope
**Recommend:** an event for every admin change (suspend, restore, configuration, role grant and removal), every account lookup (D5), every failed role check, and admin sign-ins. Each event holds the actor, action, target account id, time, and a small `details` object limited to the fields each action is defined with. Reading sync health or the audit log is not logged. Events are kept with no expiry in R1 (no purge, as in EP-021 D10). Retention goes to the ADR-008 review.

### D9. Admin accounts are separate
**Recommend:** an account with an admin role cannot link a profile or sync. `sync-push` refuses it, and S17 says the account is for administration only. Personal and admin use then never share an account, so an admin cannot drift into the user-data paths with raised privileges.
*Alternative:* allow it. Admin functions still return no financial data either way.

### D10. App shape and one PR
**Recommend:** `apps/admin` is a static-export Next.js app like `apps/web`, with the same Next, React and TanStack Query versions, the shared `packages/ui` tokens and message catalog (new `admin.*` keys), and `@supabase/supabase-js` 2.119.0, already approved. It adds no new dependency and runs no Next.js server. The work goes in one PR: the migration, functions, app, tests and docs. The dependency rule for `apps/admin` is that it may import `contracts` and `ui` only. It must not import `domain`, `application`, `data-access` or `sync`, so no financial calculation can find its way in. A lint rule enforces this.

---

## 4. Affected modules and files

| Area | Files |
|---|---|
| Migration | `supabase/migrations/20261115000000_admin.sql`: `admin` schema, `admin_roles`, `admin_audit_events` (append-only trigger), `account_status`, `sync_activity`, `admin.require_role`, `admin.lookup_account`, `admin.sync_health`, `admin.set_min_data_format`, `admin.audit_log`, `admin.record_sign_in`; `pull_changes` gets the suspended check and activity update |
| Edge Function | `supabase/functions/admin-action/` (suspend, restore); `sync-push` gets the suspended and admin-account checks and the activity update |
| Config | `supabase/config.toml`: TOTP enroll and verify on (local stack) |
| Contracts | `packages/contracts`: `AdminRole`, `AccountStatus`, admin request and response schemas (Zod), `ACCOUNT_SUSPENDED` and `ADMIN_ACCOUNT` sync failure codes |
| Sync and apps | `packages/sync` and `packages/application` (SyncController): treat `ACCOUNT_SUSPENDED` and `ADMIN_ACCOUNT` as stop states like an ended session; S17 messages on web and Android (en, ar) |
| Admin app | `apps/admin/` (new): sign-in and MFA, account lookup, sync health, configuration, audit log; `scripts/check-secrets.mjs`, `scripts/roles.mjs`; Playwright specs |
| Lint | `packages/config`: dependency-boundary rule for `apps/admin` |
| UI | `packages/ui` message catalog: `admin.*` keys in English and Arabic |
| Docs | `BACKLOG.md` and `backlog.csv` (EP-023; new EP-085), `CHANGELOG.md`, `DECISIONS.md`, catalog F-16.12 (and a new entry for EP-085), `docs/architecture/screen-inventory.md` and `docs/design/SCREEN-INVENTORY.md` (admin screens A01 to A05, outside the S-numbering), `docs/architecture/sync-protocol.md` (new codes), `docs/ep-023/verification.md` |

No change to `packages/domain`, the ledger, local SQLite or IndexedDB schemas, or any financial table.

---

## 5. Risks and controls

| Risk | Control |
|---|---|
| An admin function leaks financial data | Functions return explicit column lists from `auth.users`, `account_status`, `sync_activity` and `profiles.id` only. A test seeds financial data and scans every response for it (done-when 3). |
| A `SECURITY DEFINER` function is called without a role | Every admin function starts with `admin.require_role`, and a test calls each one as a plain user and as each wrong role. `search_path` is pinned on every function. |
| A service-role key in the admin bundle | The admin app never needs one. The build fails if a client file holds one. The Edge Function reads it from its environment. |
| Suspension half-applied (status set, ban failed) | The status row and audit event commit first, which is enough to stop sync. The ban is then applied and retried on the next call. Restore runs in reverse order. Both are idempotent. |
| Audit tampering | Triggers block update and delete for every role. `purge_owner` leaves the table alone, and the target account id has no foreign key. |
| Enabling TOTP changes consumer sign-in | Consumer sessions stay `aal1`, and no consumer flow checks AAL. The full cloud E2E and Maestro cloud flows are rerun. |
| The new sync checks slow every push | One primary-key read of `account_status` and one upsert on `sync_activity` per push. The `test:supabase` timings are compared before and after. |

---

## 6. Tests

- **Database (`test:supabase`, local stack):** each admin function, for no role, wrong role, right role at `aal1` (refused) and right role at `aal2` (allowed); the financial-leak scan; audit rows are written in the same transaction and cannot be updated or deleted (admins and service role included, outside the trigger's purge rule); RLS still isolates an admin account from other owners' rows; suspend, then push and pull answer `ACCOUNT_SUSPENDED`, then restore and sync works again; an admin account's push is refused; `sync_activity` counts after accepted, replay, conflict and rejected pushes; duplicate suspend and restore calls write nothing new.
- **Unit:** contracts schemas; SyncController stop states for the two new codes; the TOTP test helper against the RFC 6238 test vectors.
- **Admin E2E (Playwright, Chromium, Firefox and WebKit where the local stack is reachable; WebKit cannot reach loopback, as in EP-020):** sign-in with enrollment, then a later sign-in with a code; each screen in English and Arabic at 320 px and 1280 px; a support-only admin does not see the configuration or audit screens, and a direct URL shows "Not allowed" with the server's refusal; axe checks.
- **App:** web cloud E2E and the Maestro cloud-sync flow extended with a suspended account showing the S17 message and keeping local data.

---

## 7. Commands to run

```
pnpm supabase stop && pnpm supabase start && pnpm supabase db reset
pnpm format:check && pnpm lint && pnpm typecheck && pnpm test
pnpm --filter @expense-planner/sync test:supabase
pnpm --filter @expense-planner/data-access test:supabase
pnpm --filter @expense-planner/admin build && pnpm --filter @expense-planner/admin test:e2e
pnpm --filter @expense-planner/web build:local-cloud && CLOUD_E2E=1 pnpm --filter @expense-planner/web test:e2e
pnpm --filter @expense-planner/web build && pnpm --filter @expense-planner/web test:e2e
maestro test apps/mobile/e2e/cloud-sync.yaml -e SERVICE_KEY=...   (release build on the emulator)
node scripts/build-catalog.mjs --pdf && node scripts/build-catalog.mjs --check
```

The stack restart is needed because the new Edge Function is mounted only at `supabase start`.

---

## 8. Approval needed

1. D1 to D10, or changes to them.
2. The new R2 backlog item EP-085 (system categories, server config and privacy requests in the admin portal).
3. Turning on TOTP MFA in the local stack's `supabase/config.toml`.
4. No new dependencies are requested.

---

## 9. Revision 2 (approved 2026-12-25) and PR A as built

Changes from the draft, approved with D1 to D10:

- **Two PRs instead of one (D10).** PR A: the migration, the admin functions, `admin-action`, the sync refusals and the S17 message on web and Android. PR B: `apps/admin`, its Playwright specs, the dependency-boundary lint rule for it and the secret check on its build.
- **Migration** `supabase/migrations/20261225000000_admin.sql` (the draft's 20261115000000 would sort before migrations already applied).
- **The leak test covers every current owner table** in `public`, found from the catalog at run time, not a fixed list, so a later table is covered without editing the test.

Choices made in PR A, within that approval:

- **Schema.** The tables live in `admin_private`, which the API does not expose: `roles`, `audit_events`, `account_status`, `sync_activity` and `sync_outcomes` (pushes per hour and outcome). Every privilege on it is revoked from `PUBLIC`, `anon`, `authenticated` and `service_role`. The functions are `public.admin_*` (`SECURITY DEFINER`, `search_path` pinned), because PostgREST serves RPCs only from exposed schemas.
- **Refusals return, never raise.** A function without the role or at `aal1` returns `{error: 'FORBIDDEN'}` after writing a `denied` audit event; raising would roll the event back. `admin_my_roles` answers at any level, so the app can tell a missing factor from a missing role.
- **Suspend and restore** (`admin-action`): the caller's own session runs `admin_set_account_status`, which checks the role and `aal2`, writes the status and the audit event in one transaction, and refuses `SELF`, unknown accounts and reasons outside the list. Only then does the function ban (`876000h`) or unban the auth user with the service key, which never leaves the function. Both directions set the status first: it alone stops sync, and a ban that fails is applied on the next call, as the same status returns `changed: false` and writes no new event.
- **Sync gates.** `ep_push_gate(owner)` (service role) is read by `sync-push` before any change; a banned caller, whose token is still valid until it expires, is refused as suspended from the auth server's `user_banned`. `ep_pull_gate()` starts `pull_changes`, which is now plpgsql and returns `{minDataFormat, rows: [], refused}` when refused. A migration that replaces `pull_changes` must keep the gate. `ep_record_push` counts each push's outcome; a failure there never fails the push.
- **The device** pauses with `accountSuspended` or `adminAccount`, keeps its outbox and changes nothing; the pause is checked again on every sync, so a restore lifts it. Signing in to a suspended account says so ("This account is suspended") instead of a wrong-code message. Signing out still works.
- **Roles** are granted with `node scripts/admin-roles.mjs grant|remove <email> <role>`, against the local stack only (D3).
- **Found and fixed (S17, on `main` since EP-020):** after leaving S17 and coming back, Sign out kept showing the signed-in panel until S17 was opened again, as the screen reused its cached resume result. Sign-out now drops it, on web and Android, with a test on each that fails without the fix.

---

## 10. PR B as built (the admin app)

Choices made within the approved plan (D1, D4, D5, D10):

- **Shape.** `apps/admin`, a static Next.js export with five screens, A01 to A05 (screen inventories). It depends on `contracts`, `ui`, `@supabase/supabase-js`, Next and React, at the versions the web app uses; no new dependency. It uses no TanStack Query: each screen makes one call. A lint rule (`packages/config/eslint/boundaries.js`) refuses any other workspace package, even as types, and any path into another app or a package's source; `packages/config/test/boundaries.test.ts` covers it.
- **Answers are parsed.** The admin functions' answers have Zod schemas in `packages/contracts/src/admin.ts`; the app shows only fields those schemas name.
- **Session.** Kept in the tab (`sessionStorage`), so it ends with the tab and is never the consumer app's. Sign-in sends a code only to an account that exists (`shouldCreateUser: false`).
- **Second factor.** The first sign-in shows the TOTP key as text to type into an authenticator app (no QR code, which would need a dependency). A factor left half set up is removed before a new one is made. An account without a role is signed out before any factor is made, so non-admins never enroll.
- **Not allowed.** The app offers only the sections the caller's roles allow, and each section still calls its function; a refusal shows "Not allowed", and the server records it as `denied`.
- **Look.** The shared colour and spacing tokens, light and dark from the device; system fonts (the admin app does not copy Readex Pro). No screenshots or look review: it is an internal tool, not a consumer screen (R14 covers redesign PRs).
- **Secrets.** `build` runs the web app's `check-secrets.mjs` on `out/`; a probe with the local service key in a built file fails it.
- **Tests.** `apps/admin/test/admin.spec.ts` against the local stack (Chromium and Firefox; WebKit cannot reach the stack here), one worker as one test changes the stack-wide minimum data format and sets it back. Not run on CI, which has no stack.

