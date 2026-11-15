# EP-025 plan: cross-platform E2E, security and accessibility suite

**Backlog ID:** EP-025 (P0, R1)
**Status:** Approved by the product owner on 2026-11-15 (D1 to D10 as recommended). PR A open on branch `ep-025-quality-a`; then the owner's manual passes and the phone run, then PR B.
**Governing ADRs:** ADR-008, ADR-010 (browser matrix), ADR-011, ADR-013, ADR-035; DECISIONS.md 2026-11-03 (OFFLINE-CHAOS-1: full scenario on all supported platforms in EP-025).
**Depends on:** EP-012, EP-013, EP-018, EP-021, EP-024, EP-027, EP-028, EP-030 to EP-032, EP-051, EP-052, EP-063, EP-064, EP-069, EP-071 and EP-072. All merged.
**Blueprint:** §25 acceptance scenarios AT-01 to AT-10, §24 quality gates (security, recovery, privacy).

---

## 1. Goal and done-when

Give the release a single body of evidence. Each acceptance scenario runs on each supported platform. A security review checks the app against the threat model, and an accessibility audit says exactly what was tested and what was not. This item tests and fixes. It adds no features.

**Done when:**

1. A matrix, `docs/ep-025/acceptance-matrix.md`, lists AT-01 to AT-10 and OFFLINE-CHAOS-1 against Chromium, Firefox, WebKit and Android, with the test that covers each cell, its result in this item's run and the commit. A cell that cannot be tested says why (see D1 and D2).
2. Every in-scope cell passes. The full web E2E passes three runs in a row on a fresh build, so the known Firefox flake (`refunds.spec.ts:157`) is fixed or explained. All Maestro flows pass on a release build.
3. Cross-platform sync: a web profile and an Android profile on one account converge (AT-04), and a concurrent edit on the two is detected and resolved (AT-03), against the local stack.
4. Security review in `docs/ep-025/security.md`: a threat model, the checks in D7 with their results, and every finding either fixed or recorded as a backlog item.
5. Accessibility audit in `docs/ep-025/accessibility.md`, against WCAG 2.2 AA. It covers automated checks on every screen, a keyboard-only pass, 200% text, and the manual screen-reader passes in D5, with each finding fixed or recorded. `UI-UX-GUIDELINES.md` is updated to match the evidence. Any claim names its platforms and exceptions, and no claim is made beyond what was tested.
6. `pnpm format:check`, `lint`, `typecheck`, `test`, both `test:supabase` suites and the catalog check pass.

Not in EP-025: penetration testing, and anything that needs a cloud project (ADR-008; these come before production, with EP-026). No new features.

---

## 2. Coverage today

| Scenario | Web (Playwright) | Android (Maestro) | Gap |
|---|---|---|---|
| AT-01 offline expense | transactions.spec | transactions-at01 | none |
| AT-02 offline transfer | transactions.spec | transactions-at02 | none |
| AT-03 concurrent edit | sync.spec (web + web) | conflict-review (host plays device 2) | not tagged; no web + Android run |
| AT-04 opt-in sync | sync.spec | cloud-sync (host plays device 2) | no web + Android run |
| AT-05 category budget | budgets.spec | budgets-at05 | none |
| AT-06 balance exclusion | unit only | none | no E2E on either platform |
| AT-07 currency exchange | settings.spec | settings | none |
| AT-08 debt partial settlement | none | none | debts are EP-016 (R2), see D2 |
| AT-09 language switch | settings, shell | onboarding-arabic, settings | the "records unchanged" check is not explicit |
| AT-10 cloud disabled | sync, onboarding | none | no Android network check |
| OFFLINE-CHAOS-1 | transactions.spec (offline part) | transactions-chaos | web reopen offline needs the service worker build (EP-031); sync part on Android |

iOS has never been run (no Mac). Real Safari has never been run. WebKit on Linux stands in for it.

---

## 3. Decisions for the owner (recommendations first)

### D1. iOS and real Safari
iOS is a supported platform, but there is no Mac, so iOS and VoiceOver cannot be tested.
**Recommend:** EP-025 is done for web and Android. iOS gets its own gate, EP-086 (P0 before any iOS release): build, the full Maestro suite, VoiceOver and real Safari, on a borrowed or rented Mac. R1 can then ship on Android and web first, with iOS after EP-086. This changes what "supported platforms" means for R1, so it is your call.
*Alternatives:* a cloud Mac or EAS Build, which are paid services needing your approval and an account; or hold R1 until a Mac is available.

### D2. AT-08 (debt partial settlement)
Debts are EP-016, in R2. R1 has the ledger types (EP-035) but no debt screens.
**Recommend:** AT-08 moves to EP-016's done-when. In R1 it is covered at the domain level only: a test that a partial repayment movement changes the wallet and never counts as income (ADR-004, ADR-019). The matrix shows it as "R2, EP-016".

### D3. Cross-platform sync run
**Recommend:** one new scripted run in which the web app (Chromium) and the Android emulator share an account on the local stack. It covers AT-04: records made on Android appear once on web with the same balances. It also covers AT-03: both edit one expense offline and reconnect, the conflict shows on each, and after it is resolved one posting remains. A host script (`scripts/e2e-cross-platform.mjs`) runs Maestro and Playwright in turn. Nothing new is installed.

### D4. Fill the gaps
**Recommend:** add E2E tests for AT-06 on web and Android. Add an explicit AT-09 check that records and balances are the same before and after switching language twice. Add AT-10 on Android: the emulator is started with `-tcpdump`, a Maestro flow uses the app without signing in, and the capture must show no connection to the Supabase host. Tag every acceptance test with its AT id, so the matrix can be checked by `grep`.

### D5. Accessibility audit method
**Recommend:**
- **Automated, by me:** axe on every web screen, in both languages and both themes; a keyboard-only Playwright pass on every screen (reach every control, visible focus, no trap, logical order); 200% text: web at 200% zoom and at 320 CSS px reflow (WCAG 1.4.4, 1.4.10), Android at font scale 2.0 via `adb`, with Maestro screenshots of every screen checked for clipped text and unreachable controls.
- **Manual, by you, with a checklist I write (about 1 to 2 hours):** TalkBack on the emulator or your phone, and Orca with Firefox on Linux, through the core paths (onboarding, add expense, transfer, history, budgets, settings) in English and Arabic. You also open the web app in Safari on your iPhone, served from this machine over your home network, for real Safari and VoiceOver on the web app (added 2026-11-15).

Results go in the audit document. Passing axe is not proof of accessibility, and VoiceOver waits for EP-086.

### D6. What gets fixed here
**Recommend:** small defects found by EP-025 are fixed in EP-025: accessibility labels, focus, layout at 200%, flaky tests, and security findings in app code. Each fix gets a regression test. A defect that touches the ledger, the schema or a stored format, or needs a redesign, becomes its own backlog item with a plan. Defects that block the release are flagged to you as soon as they are found.

### D7. Security review
**Recommend:**
- A short threat model covering local data, backup files, the sync path, the session and the web bundle.
- Checks:
  - No service-role key or secret in the web bundle (exists) or in the Android APK (new: scan the built APK).
  - No amounts, notes, names or emails in logs (scan the code for logging calls; Android `logcat` during a full Maestro run; the browser console during the web E2E).
  - RLS isolation rerun (existing tests).
  - The session never appears in backups or exports (existing tests, rerun).
  - Backup tampering is rejected (existing).
  - `allowBackup` is false.
  - The web pages' security headers. The static export cannot set response headers, so this records what the web host must set at deployment, with EP-026.
  - A dependency audit with `pnpm audit --prod`.
- **Network approval needed:** `pnpm audit` sends the lockfile's package names and versions to the npm registry. Nothing about you or your data is sent.

### D8. Web E2E in CI
Today the web E2E runs only on this machine.
**Recommend:** add a Chromium-only web E2E job to CI on pull requests. CI downloads Playwright's Chromium, which is GitHub's network, not this machine's. Firefox, WebKit and Android stay local, as the emulator does not fit CI. This adds a few minutes per PR.
*Alternative:* keep it local only.

### D9. Real phone run (your earlier request)
You asked to be reminded before release: EP-037's performance numbers come from the emulator only.
**Recommend:** as part of EP-025, run the EP-037 benchmark and the core Maestro flows on your Xiaomi. I need:
- the exact model, from Settings, About phone. A Redmi Note 11 Pro is mid-range and a real check of the targets. A Mi 11 Pro is a flagship, so a pass on it would not prove them.
- USB debugging turned on.
- your agreement that the benchmark build replaces any Expense Planner install on that phone.

### D10. Two PRs, in turn
**Recommend:**
- **PR A:** the matrix, the gap tests (D3, D4), the flake fix, the automated accessibility and security checks, the CI job, and fixes for what they find. Then stop so you can do the manual passes (D5) and the phone run (D9).
- **PR B:** fixes from your findings, and the final audit and security documents.

---

## 4. Affected modules and files

| Area | Files |
|---|---|
| Docs | `docs/ep-025/acceptance-matrix.md`, `security.md`, `accessibility.md`, `manual-checklist.md`; `docs/design/UI-UX-GUIDELINES.md` (status column); BACKLOG, backlog.csv, CHANGELOG, DECISIONS, the catalog (features tested and AT evidence), and the new EP-086 if D1 is approved |
| Web tests | `apps/web/test/*.spec.ts`: AT tags, AT-06, AT-09 records check, a keyboard pass, 200% and reflow checks, axe on any screen not covered yet, the flake fix |
| Android tests | `apps/mobile/e2e/`: AT-06, AT-10 network check, font-scale 2.0 screenshot flow, AT tags |
| Scripts | `scripts/e2e-cross-platform.mjs` (D3), `scripts/check-apk-secrets.mjs` (D7), `scripts/at-matrix-check.mjs` (every AT id is tagged where the matrix says) |
| CI | `.github/workflows/ci.yml`: Chromium web E2E job (D8) |
| App code | Only fixes found by the audit (D6), each with a test. No ledger, schema or stored format change |

No migration and no new dependency.

---

## 5. Risks and controls

| Risk | Control |
|---|---|
| The audit finds more than can be fixed here | D6 threshold: big items become backlog items. Blocking defects are raised at once, not at the end. |
| Flaky tests weaken the evidence | Three green full runs in a row on a fresh build. A flake is fixed at its cause, not retried away. |
| Testing an old build (as happened in PR #52) | Every run starts from `pnpm build` or `build:local-cloud`, and the matrix records the commit each result came from. |
| A compliance claim is overstated | The audit states its platforms, tools and exceptions. VoiceOver and real Safari are listed as not tested until EP-086. |
| A cross-platform run depends on the emulator, which crashes at times | The script checks `adb devices` first and restarts the emulator when it is missing. A failure is rerun once and reported as such. |
| A CI job slows PRs | Chromium only. The job can be removed if it costs too much. |

---

## 6. Commands to run

```
pnpm format:check && pnpm lint && pnpm typecheck && pnpm test
pnpm supabase stop && pnpm supabase start && pnpm supabase db reset
pnpm --filter @expense-planner/data-access test:supabase && pnpm --filter @expense-planner/sync test:supabase
pnpm --filter @expense-planner/web build && pnpm --filter @expense-planner/web test:e2e        (3 runs)
pnpm --filter @expense-planner/web build:local-cloud && CLOUD_E2E=1 pnpm --filter @expense-planner/web test:e2e
Android release build, then every Maestro flow in apps/mobile/e2e (cloud flows with -e SERVICE_KEY=...)
node scripts/e2e-cross-platform.mjs
node scripts/check-apk-secrets.mjs <apk>
pnpm audit --prod                                                    (needs approval, D7)
node scripts/at-matrix-check.mjs
node scripts/build-catalog.mjs --pdf && node scripts/build-catalog.mjs --check
```

---

## 7. Approval needed

1. D1 to D10, or changes to them. D1 (R1 on Android and web first, with iOS behind a new gate, EP-086) and D2 (AT-08 to R2) change the release's scope.
2. The new item EP-086 (iOS and real Safari verification), if D1 is approved.
3. Running `pnpm audit --prod`, which contacts the npm registry (D7).
4. The Chromium E2E job in CI (D8).
5. For the phone run (D9): the exact model, USB debugging, and your agreement that the build replaces the installed app.
6. No new dependencies are requested.
