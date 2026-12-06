# EP-107 plan: offline navigation to any local record on web

- Status: D1 to D7 approved by the owner on 2026-12-04, with clarifications and controls (DECISIONS.md). Spike S0 authorized; production code waits for the owner's approval of the S0 results and the architecture decision.
- Origin: EP-106 (AT-02 in Firefox). The owner approved the full app change in principle on 2026-12-04, subject to this assessment and plan.
- ADR: ADR-046 (web screen parameters in the address fragment), accepted 2026-12-04 with option A.

## 1. Confirmed defect and root cause

**Defect.** On web, moving offline to a screen whose address carries a parameter can fail. Spike S0 narrowed the trigger: once the screen has been shown online with one parameter, a move offline to it with another parameter fails. AT-02 failed 30 of 30 runs; a probe failed 14 of 15. A screen never shown online works from its prefetched files (docs/ep-107/spike.md, section 2). The browser then shows its own offline page instead of the screen, although the record is in the local database. The app's data and balances are unaffected; only navigation fails.

**How Next.js navigates in a static export.**
- Each screen is a static HTML page plus small route files (`index.txt`, `__next._tree.txt`, `__next.<segments>.__PAGE__.txt`). A move within the app fetches the target's route files with `?_rsc=…` and keeps them in the client router cache.
- The cache key is the full address, query string included. A move to `/wallets/detail/?id=A` asks for `/wallets/detail/index.txt?id=A&_rsc=…` and `__next._tree.txt?id=A&_rsc=…` (seen in the probe logs).
- `AppShell` prefetches every screen once, without a query (`APP_ROUTES`), and `next.config.ts` keeps them for the session (`staleTimes.static`). Links prefetch their own exact address while they are on screen and online.
- So the files for `/wallets/detail/` are in memory, but the files for `/wallets/detail/?id=A` are only there if a visible link to A was prefetched while online.

**What happens offline.** The route-file request fails, Next.js falls back to a full page load of the address, and that load fails too, so the browser shows "Offline mode" (Firefox) or its own error page.

**Why the tests mostly pass.**
- In Chromium and WebKit, Playwright's request routing keeps answering after `setOffline(true)`, so the route files arrive.
- `goOffline` waits for every `APP_ROUTES` screen, but it counts `/wallets/detail/` as done whatever the id.
- AT-02 passes in a quiet run because the Cash link was prefetched before the test went offline. Under load the prefetch had not arrived yet: 6 failures in 6 runs (Firefox, 3 workers, 2026-12-04).

**Why the real app mostly works.** The service worker (EP-031) answers route files from its cache, ignoring the query string. Without it, nothing covers the gap. Cases with no service worker:
- Firefox private windows, which run no service workers;
- the first visit, before the worker is installed and activated;
- a browser that cleared it;
- browsers or policies that turn it off.

**What does not fail.** A change of query within the same screen fetched nothing and worked offline in Firefox and Chromium (S03 search, 4 of 4 runs). Android and iOS (Expo Router) bundle their routes and fetch nothing.

## 2. Affected routes and screens (web): complete inventory

**Reconciliation (D3).**
- The "about 25" in the first report was a rounded reading of a grep for address-building code: 22 lines.
- Those lines do not map one to one onto addresses. Some addresses had several (`/recurring/edit/` three times, `/add/` three times), and addresses built with `URLSearchParams` were missing (`historyHref`, `editorHref`, `debtEditHref`, `installmentsHref`, the S20 tabs).
- Reading every builder and every screen that reads the address gives **22 addresses with 37 parameter variants**. Nothing was dropped.
- The 14 screen files that read parameters (`useSearchParams`) are all covered.
- A scan of `apps/web/src` for `?` in any `href`, `router.push`, `router.replace` or builder found no other address.

**Columns.**
- **Proposed** is the address under ADR-046, option A (accepted 2026-12-04).
- **Status** is what this address does today when opened offline from another screen:
  - **Confirmed:** reproduced (Firefox, 2026-12-04).
  - **Same mechanism:** the trigger found in S0 is generic (a screen shown online with one parameter, then another parameter offline), so each row is expected to fail the same way. Each is shown by its own real offline test in its PR.
  - **Within screen:** only changed on its own screen, where it works offline today.
- **Migration:** where the address moves (S0 pilot, PR A, B or C). Rows 1 and 2 are done (PR A, #97); the rest are Not started.
- **Compatibility:** every row reads its old query form indefinitely through the shared reader (D4), so this column is the same for all rows and is left out of the table.
- **Offline tests today:** these run in masked offline mode. Chromium and WebKit are still answered by Playwright, so only Firefox is real. **Planned** is the new real-offline coverage (section 6).
- **Excluded:** none. Every row is in scope.

| # | Current address and variants | Proposed | Screen, feature | Status | Migration | Offline tests today | Planned |
|---|---|---|---|---|---|---|---|
| 1 | `/wallets/detail/?id=` (1) | `/wallets/detail/#id=` | S07 wallet detail (EP-009) | Confirmed: AT-02 0/30, probe 1/15; option A 30/30 (S0) | S0 pilot, PR A | transactions (AT-02), goals | All section 6 cases |
| 2 | `/transaction/?type=transaction&id=`, `type=transfer`, `type=refund` (3) | `/transaction/#type=…&id=…` | S05 detail, refund detail (EP-010, EP-063) | Same mechanism | S0 pilot, PR A | transactions (AT-01, AT-02), refunds, split, photos | All, plus the refund-to-original move within S05 |
| 3 | `/add/`: `?type=expense\|income\|transfer`, `?wallet=`, `?template=`, `?occurrence=`, `?edit=transaction:\|transfer:id`, `?duplicate=…`, `?duplicate=…&conflict=`, `?type=refund&of=&wallet=`, `?edit=refund:id` (9) | `/add/#…` (same keys) | S04 editor and refund form (EP-010, EP-015, EP-018, EP-022, EP-063) | Same mechanism (Home's quick actions were prefetched, so they worked in a probe) | PR C | transactions, templates, refunds, split, installments | Every action offline, from the screen that offers it |
| 4 | `/debt/?id=` (1) | `/debt/#id=` | S15 detail (EP-016, EP-038) | Same mechanism | PR B | debts, installments | All |
| 5 | `/debt/edit/?id=`, `?person=&direction=` (2) | `/debt/edit/#…` | S15 debt form | Same mechanism | PR B | debts | Create and edit offline |
| 6 | `/debt/pay/?id=` (1) | `/debt/pay/#id=` | S15 payment | Same mechanism | PR B | debts (AT-08) | Offline payment of a debt made offline |
| 7 | `/debt/schedule/?id=` (1) | `/debt/schedule/#id=` | EP-038 schedule | Same mechanism | PR B | installments | Offline |
| 8 | `/debt/settle/?id=` (1) | `/debt/settle/#id=` | EP-038 early settlement | Same mechanism | PR B | installments | Offline |
| 9 | `/debt/charge/?id=` (1) | `/debt/charge/#id=` | EP-038 charge | Same mechanism | PR B | installments | Offline |
| 10 | `/debt/installments/?amount=&category=&wallet=&note=&at=` (1) | `/debt/installments/#…` | EP-038 Buy in installments, handed over from S04 | Same mechanism | PR B | installments | Handover offline |
| 11 | `/person/?id=` (1) | `/person/#id=` | S14 detail (EP-016) | Same mechanism | PR B | debts | Offline |
| 12 | `/person/edit/?id=` (1) | `/person/edit/#id=` | S14 form | Same mechanism | PR B | none | Offline |
| 13 | `/goal/?id=` (1) | `/goal/#id=` | S28 detail (EP-095) | Same mechanism | PR B | goals | Offline |
| 14 | `/goal/edit/?id=` (1) | `/goal/edit/#id=` | S28 form | Same mechanism | PR B | goals | Offline |
| 15 | `/event/?id=` (1) | `/event/#id=` | S29 detail (EP-039) | Same mechanism | PR B | events | Offline |
| 16 | `/event/edit/?id=` (1) | `/event/edit/#id=` | S29 form | Same mechanism | PR B | events | Offline |
| 17 | `/template/?id=` (1) | `/template/#id=` | S13 template (EP-015, EP-065) | Same mechanism | PR B | templates | Offline |
| 18 | `/budget/edit/?id=` (1) | `/budget/edit/#id=` | S09 budget form (EP-013) | Same mechanism | PR B | budgets | Offline |
| 19 | `/recurring/?id=` (1) | `/recurring/#id=` | S20 rule (EP-018); reminders (EP-033) | Same mechanism | PR B | reminders | Offline, and from a reminder |
| 20 | `/recurring/edit/`: `?id=`, `?template=`, `?entry=type:id`, `?draft=1` (4) | `/recurring/edit/#…` | S20 rule editor | Same mechanism | PR C | none offline | Each variant offline |
| 21 | `/more/transactions/?` with S19 filters: search, dates, amounts, types, wallets, currency, categories, people, tags, events, priority (1 family) | `/more/transactions/#…` | S03 with S19 (EP-011, EP-052); drill-downs from S02, S08, S10, S29, S30 | Opened from another screen: same mechanism. Changed within S03: works | PR C | history, statistics, dashboard, tags, events | Each drill-down offline; filters within S03 |
| 22 | `/more/recurring/?tab=upcoming\|calendar` (2) | `/more/recurring/#tab=` | S20 tabs (EP-032, EP-033) | Within screen: works (only S20 opens these) | PR C, for consistency | reminders | Tabs offline |

Other places that build these addresses:
- **Web reminders (EP-033):** `reminderUrl` builds rows 4 and 19. They are migrated in PR B with those rows (moved from PR A at the PR A plan approval, 2026-12-04). Old reminder addresses keep working.
- **Skip link:** `AppShell`'s `href="#main"` is an in-page jump, not an address. It changes in PR A (section 4).

## 3. Options evaluated

Each option was checked against the owner's requirements, R1 to R8:

| | Requirement |
|---|---|
| R1 | A local record opens offline with no record-specific prefetch |
| R2 | Works without a service worker |
| R3 | Old addresses still work |
| R4 | Back, forward and refresh behave as now |
| R5 | One shared mechanism |
| R6 | Missing or invalid records handled the same way everywhere |
| R7 | Isolation and data integrity unchanged |
| R8 | No screen-specific workarounds |

| Option | How | Verdict |
|---|---|---|
| **A. Parameters in the fragment** (`/wallets/detail/#id=…`) | Next.js leaves the fragment out of its route-file key, so every move uses the screen's prefetched files. A shared builder and reader; old query addresses are read, then rewritten. | **Recommended.** Meets R1 to R8. Needs care for a move within the same screen with only a new fragment, which Next.js treats as a scroll (the shared hook listens to history events). The skip link must stop using `#main`. |
| **B. Query kept, two-step move** | Move to the bare address, then add the query with `history.replaceState`, which Next.js reflects in `useSearchParams`. | **Fallback.** Addresses look exactly as today. It relies on Next.js's handling of manual history changes, and the screen briefly renders without its parameters, so every screen needs a "waiting for parameters" state. |
| C. Prefetch every local record's address | Prefetch the address of every wallet, debt, transaction and so on while online. | Rejected: fails R1. Records made offline, or added by sync while offline, are never covered, and thousands of records would mean thousands of requests. |
| D. Intercept Next.js's fetches | Patch `fetch` or Next.js internals to drop the query from route-file requests. | Rejected: depends on undocumented internals (R8) and breaks silently on upgrade. |
| E. Service worker only | Keep today's design and document the limit. | Rejected by the owner: fails R2. The worker stays as an extra layer for offline refresh and cold start. |
| F. One catch-all page with its own client router | Render all record screens from one page and route inside it. | Rejected: a second routing system beside Next.js (R5, R8) and a large restructure. |
| G. One path per record (`/wallets/A/`) | Path segments. | Impossible in a static export: pages must be known at build time. |
| H. A Next.js setting | Make route files ignore the query. | No such setting in Next.js 16.4.6, as far as I could find; spike S0 checks again. |
| I. Leave Next.js for a plain client router | Replace the framework's routing. | Rejected: far beyond the problem; it would reopen the web stack decision. |

**Recommendation:** option A, confirmed by spike S0 against B in all three browsers, before ADR-046 is put up for acceptance.

## 4. Proposed design (ADR-046)

**Shared mechanism** in `apps/web/src/navigation/`:
- `screens.ts`: one entry per row of section 2, with its path and a Zod schema for its parameters. Zod is already in the stack.
- `screenHref(screen, params)`: builds `/<path>/#k=v&…`. The existing `detailHref`, `debtHref`, `historyHref` and the others become thin calls to it, so call sites barely change.
- `useScreenParams(screen)`:
  - reads the fragment, or else the query string, for old addresses;
  - validates the values against the screen's schema;
  - rewrites an old address to the fragment form with `history.replaceState`, adding no history entry;
  - re-reads on `popstate`, `hashchange` and its own navigate event.
- `ScreenLink` and `useScreenNavigate`: the only way to move to a parameter screen. They wrap Next.js `Link` and `router.push`, and announce a move that stays on the same screen.
- Same-screen updates (S03 filters, S20 tabs) use the same helpers with `replace`, so all parameters live in one place.

**Record resolution.**
- The reader only parses. Screens keep loading records through their repositories, as now.
- A shared `RecordNotFound` view (title, message and a link to the parent list, in English and Arabic) replaces the per-screen variants, and handles:
  - a malformed id;
  - an id the active profile's local database does not hold;
  - a deleted (tombstoned) record.
- Archived, voided and newer-version records keep today's states.
- Phase 1 records each screen's current behaviour first, so nothing changes by accident.

**Isolation and integrity.**
- Ids are looked up only in the active profile's database, as today.
- Nothing about storage, sync, RLS, the ledger or any calculation changes.
- A fragment is never sent to a server.

**Skip link.** It moves focus with script and keeps the address as it is.

**Lint rule.** A pattern rule (`no-restricted-syntax`) in `apps/web` refuses template strings that start with one of the screens' paths followed by `?` or `#`, outside `navigation/`. No new dependency.

**Platforms.**
- Web: all of the above.
- Android: no change. Expo Router bundles its screens, and parameters pass in memory.
- iOS: same code as Android; not testable here (EP-086).
- No change in `packages/*`: the parameter parsers in `packages/application` (`historyFilterFromParams` and the like) are reused as they are.

## 5. Implementation plan

Each step is its own PR, stops for the owner's approval, and merges only with explicit approval.

| Step | Content | Exit |
|---|---|---|
| **S0. Spike** (branch only, never merged) | Option A and option B on wallet detail (row 1) and transaction detail (row 2), including a move within S05 from a refund to its original, plus the real offline fixture mode. Each option is checked against: offline moves without a service worker (T2); records never opened or prefetched (T3); back and forward; old addresses and reminder links; refresh (T4); navigation time; Chromium, Firefox and WebKit, under load; how much code each screen needs (maintainability); and that only the active profile's records resolve, with balances and ledger unchanged (isolation and integrity). Also confirms or rules out the other rows, and looks for a Next.js setting (option H). | `docs/ep-107/spike.md` with the evidence and a recommendation, and ADR-046 updated. **Stop** for the owner's decision. |
| **PR A. Mechanism and pilot** | `navigation/` module, lint rule, `RecordNotFound`, skip link, real offline fixture mode. Migrates rows 1 and 2 (the web reminder links moved to PR B). Merged: PR #97, 390e0d4. New offline navigation spec. | Pilot passes the full test list (section 6) for rows 1 and 2. **Stop.** |
| **PR B. Records** | Rows 4 to 19: debts and installments, people, goals, events, templates, budgets, recurring rules. | Each migrated screen passes its offline, compatibility and not-found tests. **Stop.** |
| **PR C. Editors and views** | Rows 3, 20, 21 and 22: S04 and the refund form (every action), the rule editor, S03 drill-downs and filters, S20 tabs. AT-02 runs unchanged. | Full web suite in three browsers. AT-02 and AT-01 pass 10 times in a row under load in real offline mode. EP-107 Done. **Stop.** |

Out of scope:
- any change to screens' content, data, storage, sync, ledger or calculations;
- the S02 keyboard test (EP-106);
- new screens.

## 6. Testing strategy

**Five conditions, kept apart (D5).** Each offline result is reported under one of these:

| | Condition | How it is produced |
|---|---|---|
| T1 | Offline with an active service worker | PWA spec (worker registered and controlling), then the network is cut |
| T2 | Offline without a service worker, once the app's resources are loaded | Worker blocked, as in every other spec; the app is loaded online, then the network is cut |
| T3 | A record opened with no record-specific prefetch | The record is created or first shown offline, or its link never appeared online; nothing waits for its address |
| T4 | Cold start and refresh | A full load offline: works only with the worker (T1). Without it the browser cannot load any page, which is a documented limit, tested to show the limit as stated and not hidden |
| T5 | Reconnection and sync | Local Supabase stack: go offline, create and open records, reconnect, check that sync pushes them once and addresses opened offline still resolve |

**Real offline mode (default for every offline web test).**
- After the network is cut, the test server's route handler aborts every request (`internetdisconnected`). Chromium and WebKit then lose the network as Firefox does; today Playwright still answers them.
- The only wait before cutting the network is for the app's own screens: `APP_ROUTES`, which the app prefetches by itself for every user, whatever the records. That is the "required application resources" condition of T2.
- Nothing waits for a record's address, and no test adds a prefetch, a reload or a retry to get past a failed move (owner, D5).
- A spec that newly fails in real offline mode is reported with its cause, not adjusted.

**New spec `offline-navigation.spec.ts`**, three browsers, English and Arabic:
- T3, for each migrated row: open a record that was never on screen online, reached through the app, not typed.
- Move between two wallets, two debts and two transactions offline, and from a refund to its original within S05.
- Offline, create a wallet, a debt, a transaction and a goal; open, edit and reopen each.
- Back and forward through five moves offline restore each screen with its record. Refresh online restores the screen from the address (T4).
- Old addresses (`?id=…`) open their record and are rewritten without a new history entry, both by a full load and from a link inside the app.
- A web reminder opens its debt or rule, in the old and new address forms.
- Not found: a malformed id, an unknown id, a deleted record, and an id from another local profile all give the standard not-found view. Archived records show as today.
- The skip link moves focus and keeps the address.

**Navigation performance.**
- The time from click to the target screen's heading, offline and online, before and after, per browser. Median and 95th percentile over 20 moves.
- Recorded, not used as a pass mark unless it gets worse by more than 100 ms.

**Under load.** The new spec, AT-01 and AT-02 run `--repeat-each=10` with 6 workers, in Chromium, Firefox and WebKit.

**Integrity and isolation.**
- The existing ledger, balance, report and sync specs run unchanged.
- The cloud RLS tests run unchanged at PR A and PR C.
- No acceptance test is weakened; AT-02 stays as written.

**Regression.**
- The affected specs run at each PR, and the full web suite in three browsers at PR C.
- `pnpm turbo run typecheck lint test` and `pnpm format:check` run at each PR.

**Android and iOS.**
- No mobile code changes. Mobile Jest runs at each PR.
- The full Maestro suite runs once at PR C, to show the shared packages are untouched.
- iOS is not testable here (EP-086).

## 7. Risks

| Risk | Mitigation |
|---|---|
| A move within the same screen with only a new fragment may not re-render in Next.js | The hook listens to history events and its own navigate event. S0 tests it in three browsers; option B is the fallback. |
| A screen briefly renders before its parameters are read | The hook reads synchronously from `window.location` on first render (the screens are client-only). |
| Old addresses in the wild | Read forever; rewritten on open. |
| Real offline mode reveals more offline failures | The cause is found. If it is this one, it is fixed here; otherwise it is reported to the owner before any change. |
| A Next.js upgrade changes route-file keys | Real offline specs fail on upgrade, by design. |
| Scope creep across 22 rows | Done in batches, a stop after each, and a lint rule so no new hand-written address appears. |
| Screen readers and focus on a move | Unchanged: the same Next.js navigation and title handling. The EP-071 focus rules are rechecked in the new spec. |

## 8. EP-106 and governance

- EP-106 stays open until all its acceptance criteria hold, AT-02 included (D1). Its AT-02 part depends on EP-107. It closes after EP-107's final acceptance, when AT-02 passes unchanged, 10 runs in a row under load, in real offline mode, in all three browsers.
- EP-106's keyboard part is independent and in its own PR, #96 (D6). It is test only.
- Stages (D7), each ending with a consolidated report and a stop:
  1. spike S0;
  2. architecture decision (ADR-046 for acceptance);
  3. PR A;
  4. PR B;
  5. PR C;
  6. EP-107 final acceptance and regression;
  7. EP-106 AT-02 validation and closure.
- Stop at once if any financial integrity, data loss, account isolation or sync risk appears.
- Catalog: generated counts only; no PDF, no review page.

## 9. Decisions (approved by the owner, 2026-12-04)

| | Decision | Status |
|---|---|---|
| D1 | EP-107, P1, R1. EP-106's AT-02 part depends on it; EP-106 closes only when all its criteria hold. | Approved |
| D2 | Spike S0 evaluates option A, with B as the fallback. The decision rests on evidence (section 5, S0). | Conditionally approved: S0 results come back for approval |
| D3 | All 22 addresses, with the complete inventory of section 2 kept up to date. | Approved, with the 25-versus-22 reconciliation |
| D4 | Old addresses are read indefinitely, through the shared reader only. | Approved |
| D5 | Real offline is the default; conditions T1 to T5 are reported apart; no accommodations that hide a defect; load runs in three browsers. | Approved, with clarification |
| D6 | The EP-106 keyboard fix goes in its own PR. | Approved (PR #96) |
| D7 | Stages 1 to 7, each with a stop and a report. | Approved |

## 10. Record identity defect and revised PR B prerequisites (2026-12-05)
While planning PR B a critical defect was found: a record screen kept a panel or confirmation opened for one record after moving to another, so a confirmed action could change a record other than the one shown (wallet delete, rename, adjustment and opening balance confirmed with stored data; S05 and refund Delete carried over). It existed before PR A (same results on `098104b`); PR A added the address-bar route. Root cause: Next.js keeps a page mounted when only its parameters change. Never deployed. Severity: critical, release blocker. Fixed in its own PR, #98 (e81b492), before PR B; full report, impact (confirmed against suspected) and test evidence in docs/ep-107/record-identity.md. ADR-047 (accepted 2026-12-05) makes it a rule for every record screen.

Revised prerequisites for PR B (and PR C):
1. Every migrated record screen's page wraps its screen in `RecordScope` (`apps/web/src/navigation/recordIdentity.tsx`).
2. Every financial or destructive action binds with `useRecordAction` and runs through `runBound`, checked against the command's own target, in particular debt and installment payments, early settlement, charges and rebates, write-off and reopen (S15), stop, delete, skip and pause (S20), transfers, balance adjustments, opening balance changes and goal set-aside amounts.
3. `record-identity.spec.ts` gains cases for each screen, checking stored records and ledger after a move by link, Back, address bar and older address, online and offline, while loading and with rapid moves; each fails without the binding.
4. The suspected screens S15 (reached from a debt reminder) and S20 (Duplicate, then Back) are covered by these rows in PR B.
5. PR B planning approved by the owner (2026-12-05); the plan comes back for approval before any code.

## 11. PR C implementation notes (2026-12-05)
Choices made within the approved plan (section 5, PR C; prerequisites in section 10); the owner reviews them with the PR.
- Rows 3, 20, 21 and 22 are on the fragment (`SCREENS`: `add`, `ruleEdit`, `history`, `recurringList`), built with `screenHref` (`editorHref`, `refundHref`, `refundEditHref`, `ruleEditorHref`, `confirmHref`, `historyHref`, the S20 tab links and Home's quick actions) and read with `useScreenParams`; the four paths are in the lint rule. Older `?` addresses keep opening and are rewritten in place.
- S04 with its refund form, and the S20 rule editor, are wrapped in `RecordScope` and bind their save with `useBoundSave` (ADR-047). A save already under way stays on its own record; what follows it (the "Saved" message, the move to S05 or the rule) happens only while the form is still shown. A second tap on Save while one runs is ignored.
- S03 and the S20 list are not record screens: a filter or a tab changes what the same screen lists, so they keep their state (the filter sheet, the typed search) and are not wrapped. S03 filters are still checked only by `historyFilterFromParams`, which drops a bad filter one at a time, as before; the registry gives them no stricter check, so no link that worked stops working.
- A malformed record reference on S04 (`edit`, `duplicate`, `occurrence`, `of`, `template`) or the rule editor (`id`, `template`, `entry`) shows not found, through a shared `useMalformedParam`, so it never opens an empty form that would save a new record. An unknown but well-formed record keeps the error it showed before.
- The cases are in `record-identity-c.spec.ts` (19 cases) and `offline-navigation-c.spec.ts`. The S04 edit, the refund form and the rule editor get the four moves; S04 edit and the rule editor an offline case; S04 a rapid-move case; an occurrence confirmation one move; S04, the refund form and the rule editor a double tap.
- The long offline test was split into one test per screen: as one test of about 15 moves it ran out of Playwright's 30 s test time in Firefox under load, with no check failing on its own.

Evidence before the fix (`main`, c63ff4e; the spec in the address form `main` reads, `?`, as the address-bar and old-address moves need the fragment):
- The rule editor fails in all three browsers (9 of 39 cases): it read its request once, so after a move from one rule's editor to another's, by Back, Forward or a link, it kept the first rule's form under the second's address. A probe confirmed the effect: with Rent's address shown and Gym's form on screen, saving an amount of 150 changed **Gym** (200 to 150); Rent was unchanged. Fixed here (the editor starts again for each address).
- S04 and the refund form already started fresh on `main` on a move (keyed on their query), so those cases pass there; with the fragment they need `RecordScope`, and they guard the rule.


Verification on the branch (2026-12-05, local; this machine also ran a system backup clean-up, load average 20 to 40):
- `pnpm typecheck`, `pnpm lint`, `pnpm test` (10 of 10 tasks) and `pnpm format:check` pass.
- New specs, three browsers, 3 runs each: 249 passed, 12 skipped (WebKit full page loads), 0 failed. `record-identity-c.spec.ts`: 57 of 57.
- Load gate (AT-01, AT-02 and every offline spec, 10 runs, 6 workers, three browsers): AT-01 and AT-02 passed 10 of 10 in Chromium and WebKit. Firefox had 71 failures at a load average near 37, every one Playwright's 30 s test time (one inside a check, also a timeout), mostly in the long PR B2 offline tests and OFFLINE-CHAOS-1; AT-01 and AT-02 failed once each, the page still loading the next screen, never Firefox's offline page. Firefox alone, 10 runs: 338 passed, 12 failed (OFFLINE-CHAOS-1 7, B2 long tests 5), all timeouts, with AT-01, AT-02 and PR C's tests passing every run. The B2 offline tests were then split by record kind, with the same checks and no time limit changed: 90 of 90 in Firefox, 10 runs, 6 workers. OFFLINE-CHAOS-1 times out under load on `main` too and is unchanged.
- Full web suite, three browsers, 4 workers: 1257 passed, 4 failed, 182 skipped (1.0 h). The four were in Firefox: S02 indicators, S16 settings (English and Arabic) and OFFLINE-CHAOS-1, each a timeout waiting for the screen. The first three pass alone, 9 of 9 on the branch and 9 of 9 on `main`.
- Full Maestro suite on a release build of the branch: 80 of 80 runnable flows passed. The emulator crashed twice (the known GPU crash, exit 139) and the flows it interrupted were run again after a restart. Not run: `cloud-signin`, `cloud-sync` and `conflict-review` (need a build pointed at the local stack) and `design-review-2a` (needs the gallery build); PR C changes no Android or shared code.

## 12. Final acceptance on `main` (2026-12-06)

Run on `main` at a639a9c (PR #102 merged), on a fresh build, with the machine otherwise idle; six workers raised the load average to about 30.

| Check | Chromium | Firefox | WebKit |
|---|---|---|---|
| `pnpm typecheck`, `pnpm lint`, `pnpm test` (10 of 10 tasks), `pnpm format:check`, web build | pass | | |
| Every offline navigation spec, 10 runs, 6 workers, real offline, no service worker | 350 of 350 | 349 of 350 | 220 passed, 130 skipped |
| AT-01 and AT-02 unchanged, 10 runs, 6 workers | 20 of 20 | 20 of 20 | 20 of 20 |
| Record identity specs and the service worker spec (T1) | 397 passed, 1 failed, 7 skipped (three browsers) | | |
| T5: records made and opened offline sync on reconnecting, local stack, 3 runs | 3 of 3 | 3 of 3 | skipped (cloud specs) |

WebKit skips the full page loads, which drop storage in Playwright's WebKit here (known); WebKit never runs the cloud specs.

The two failures:
- Firefox, "T2: after one event was opened online, another opens offline", failed once in 10, before going offline: the online click on the event did not show its heading within 5 s. Its snapshot was lost when the next run cleared the results folder. Rerun alone, 10 of 10; with 6 workers at a load average near 31, 30 of 30. Read as load, cause not proven.
- Chromium, "a new version waits for Reload" (`pwa.spec.ts`, EP-031): alone 10 of 10, with 6 workers 22 of 30 failed. Measured, the update notice appeared every time, after 1.8 to 7.5 s, as the new worker caches every file of the build before it waits; the test waited 5 s. Not an app defect, and not changed by EP-107. The test now waits up to 15 s (owner, 2026-12-06). With that, 3 of 30 still ran out of the 30 s test time: their traces show every check passed by about 20 s, and the test then waited in its own clean-up, as `server.close()` waits for a connection the browser keeps open to the test's server. The clean-up now closes those connections first. With both changes, the spec passed 120 of 120 (its 4 tests, 30 runs each, 6 workers).

Every point of EP-107's done-when holds in the three browsers: a local record never opened before opens offline; moves between records, records created offline, back, forward and refresh behave as before; older `?id=` addresses open their record; AT-01 and AT-02 pass unchanged 10 runs in a row under load. EP-106's last criterion (AT-02, three browsers) holds with it. No financial integrity, data loss, sync or account isolation problem was found.

