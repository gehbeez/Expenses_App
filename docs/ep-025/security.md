# EP-025 security review (D7)

Scope: the R1 apps (web and Android) and the sync path on the **local Supabase stack**. No cloud
project exists (ADR-008), so hosting, region, retention and production keys are reviewed before
production, with EP-026. This is a review with automated checks, not a penetration test.

Branch `ep-025-quality-a`. Results below come from runs in this branch; commits are named where it
matters.

## 1. Threat model

| Asset | Where it lives | Threats | Controls in place |
|---|---|---|---|
| Financial records | Android: SQLite, encrypted with a key in the Android Keystore (ADR-008). Web: IndexedDB in the browser profile, not encrypted by the app | Device theft or another app reading files; a backup copying the database off the device; another person using the same browser profile | Keystore key, `allowBackup="false"` (EP-008), Android sandbox. Web relies on the browser and OS account; S01 and S16 say data lives only in this browser (2026-11-03). App lock is EP-029 (R2) |
| Backup files (EP-028) | Wherever the user saves them | Reading a backup; changing it so a restore writes crafted data; a crafted header that hangs the app | AES-256-GCM with the header authenticated; PBKDF2-SHA256, 600,000 iterations; iteration count bounded to 10,000 to 5,000,000; an older app refuses a newer format. A wrong passphrase and a changed header fail the same way |
| CSV exports (EP-027) | Wherever the user saves them | Plain text by design | The user chooses to export; the session and cloud keys are never in it |
| Cloud session | Profile database, under device-only `cloud.` keys (EP-020, E5) | Leaking through a backup or export; another account's data | Left out of backups, CSV and restores; RLS on every user table; ownership checked on the server for linking and deletion |
| Sync path (EP-021, EP-022) | `sync-push` Edge Function, Postgres | A client writing another account's rows, or bypassing the ledger rules; replays; an unexpected error leaking row data into logs | Financial tables are read-only for clients; every write goes through `sync-push`, which replays the change with the same domain code under the account's lock; idempotency keys; the version trigger returns VERSION_CONFLICT. Server logs: see finding S-1 |
| Server keys | Edge Function environment only | A service-role or secret key shipped in a client | Web build fails on one (`apps/web/scripts/check-secrets.mjs`); the APK is scanned (`scripts/check-apk-secrets.mjs`, new) |
| Logs | Browser console, Android logcat, function logs | Amounts, notes, names or emails in logs read by other apps, support tools or log services | No logging calls in app code except the EP-037 benchmark screen, which is removed from normal bundles; see section 2 |
| Web pages | The static host | Clickjacking, content injection, mixed content | React escapes output; `dangerouslySetInnerHTML` is used only for the app's own constant theme CSS and preload script, never user data. Response headers must be set by the host (section 4) |

## 2. Checks and results

| Check | How | Result |
|---|---|---|
| No server key in the web bundle | `apps/web/scripts/check-secrets.mjs`, part of `pnpm build` | Pass (every build in this branch) |
| No server key in the Android APK | `node scripts/check-apk-secrets.mjs <apk>` with `KNOWN_SECRETS` set to the local stack's secret key, service-role key and JWT secret | Pass: 1,259 files, only the anon key, 3 exact values checked. A fake APK holding the secret key fails, as it should. First run flagged a false positive: Hermes stores string literals back to back, so supabase-js's bare `"sb_secret_"` prefix ran into the next string; the pattern now needs a key's full length |
| No logging calls with data in app code | Search for `console` in `apps/*/src`, `packages/*/src`, `supabase/functions` | Pass for the apps: only the benchmark screen (`EP037` timings, no user data; removed from normal bundles). Server: finding S-1 |
| Android logcat during the Maestro suite | `adb logcat` during 43 of the 44 flows (all but the first, `backup-restore`), including the three cloud flows; searched for emails, JWTs, access and refresh tokens, category names, notes and amounts in the app's process | Pass: the app's only JavaScript log line is React Native's `Running "main"`; the rest is framework lifecycle noise with no data. The 5 email matches are Maestro's own accessibility dump of the email field, not the app |
| Browser console during the web E2E | `CONSOLE_LOG=<file>` on full runs, then the same search | Pass (all three full runs, 1,965 messages): no emails, tokens, category names, notes or amounts. Messages are Playwright's service-worker blocking, script loads failing in offline tests, refused connections in the no-stack tests, and an IndexedDB upgrade warning that names the database by its random profile id |
| RLS isolation | `pnpm --filter @expense-planner/data-access test:supabase` (`supabase-rls.test.ts`), and `pnpm --filter @expense-planner/sync test:supabase` | Pass: 23 of 23 and 28 of 28 tests |
| Session never in backups or exports | `packages/application/test/backup.test.ts`, `dataExchange.test.ts`, `account.test.ts` (in `pnpm test`) | Pass (application: 289 of 289) |
| Backup tampering rejected | `packages/application/test/backup.test.ts` | Pass (in the same run) |
| `allowBackup` is false | `apps/mobile/app.json` and the built manifest | Pass: `android:allowBackup="false"` in the release build's manifest |
| Dependency audit | `pnpm audit --prod` (approved, D7) | 7 advisories (2 low, 5 moderate), see finding S-2 |
| Cleartext traffic on Android | Built manifest | Test builds against the local stack allow plain HTTP to 10.0.2.2 only (`plugins/withLocalStackCleartext.js`, applied only when the URL is the local stack's). A release build for a cloud project has none; to recheck at EP-026 |

## 3. Findings

| Id | Finding | Severity | Status |
|---|---|---|---|
| S-1 | `sync-push` logged the raw error of an unexpected failure. A Postgres constraint error's details quote the refused row ("Failing row contains (...)"), so amounts and notes could reach the function logs | Medium (server logs only; local stack today, a log service in production) | Fixed: it logs only the kind of error, the call, its status and the error code (`loggableError`, `packages/sync/test/pushHandler.test.ts`) |
| S-2 | `pnpm audit --prod`: `node-forge` (4 advisories), `glob`, `minimatch`, `deepmerge`. All arrive through Expo's command-line and test tooling (`@expo/cli`, `@expo/fingerprint`, jest via `expo-router`'s testing peer) and none is in the app bundle or on the server | Low for the shipped apps | Recorded. Clears with an Expo upgrade, which needs a dependency approval; to revisit at EP-026 |

## 4. Web response headers (for the web host, EP-026)

The static export cannot set response headers. The host must send at least:

- `Content-Security-Policy`: `default-src 'self'`; `connect-src 'self'` plus the Supabase project URL;
  `img-src 'self' data: blob:`; `style-src 'self' 'unsafe-inline'` (React inline styles);
  `script-src 'self'` plus the hash of the inline preload script (direction and theme, ADR-013);
  `frame-ancestors 'none'`; `base-uri 'self'`; `form-action 'self'`; `worker-src 'self'`.
- `Strict-Transport-Security: max-age=31536000; includeSubDomains`
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: no-referrer`
- `Permissions-Policy: camera=(), microphone=(), geolocation=()`
- `Cache-Control: no-cache` on `sw.js` and the HTML pages, so an update reaches users (EP-031).

## 5. Not covered

- Penetration testing, and anything that needs a cloud project (ADR-008): before production, with EP-026.
- iOS (Keychain, iOS backups): EP-086.
- The admin portal (EP-023), deferred.
