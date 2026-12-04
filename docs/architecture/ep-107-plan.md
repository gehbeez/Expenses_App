# EP-107 plan: offline navigation to any local record on web

- Status: Draft for the owner's review (2026-12-04). No application code before approval.
- Origin: EP-106 (AT-02 in Firefox). The owner approved the full app change in principle on 2026-12-04, subject to this assessment and plan.
- Proposed ADR: ADR-046 (web screen parameters in the address fragment).

## 1. Confirmed defect and root cause

**Defect.** On web, moving offline to a screen whose address carries a parameter fails unless that exact address was fetched while online. The browser then shows its own offline page instead of the screen, although the record is in the local database. The app's data and balances are unaffected; only navigation fails.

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

## 2. Affected routes and screens (web)

Status column:
- **Confirmed:** reproduced.
- **Same mechanism:** a move from another screen to an address with a parameter, so expected to fail the same way. It is confirmed or ruled out in spike S0, with real offline (section 6).
- **Within screen:** a change on the same screen; works today.

| # | Address | Parameters | Built in | Read by | Status |
|---|---|---|---|---|---|
| 1 | `/wallets/detail/` (S07) | `id` | WalletsScreen, Home wallet cards, goal detail, NewWalletScreen (after create) | WalletDetailScreen | Confirmed (Firefox, AT-02 and probe) |
| 2 | `/transaction/` (S05, refund detail) | `type` (transaction, transfer, refund), `id` | `detailHref`: S03, Home recent, S07 history, people, events, recurring history, debts, conflict review | TransactionDetailScreen | Same mechanism |
| 3 | `/add/` (S04 and refund form) | `type`, `wallet`, `template`; `edit`, `duplicate` and the other actions as `type:id`; `conflict`; `occurrence`; `of` (refund) | `editorHref`, `refundHref`, `refundEditHref`, `confirmHref`, Home quick actions, conflict review | TransactionEditorScreen (`requestFromParams`, `refundRequestFromParams`) | Same mechanism |
| 4 | `/debt/` (S15 detail) | `id` | `debtHref`: S15 list, people, Coming up, calendar, reminders | DebtScreens | Same mechanism |
| 5 | `/debt/edit/` | `id`, `person`, `direction` | `debtEditHref` | DebtScreens | Same mechanism |
| 6 | `/debt/pay/` | `id` | `paymentHref` | DebtScreens | Same mechanism |
| 7 | `/debt/schedule/` | `id` | `scheduleHref` | InstallmentScreens | Same mechanism |
| 8 | `/debt/settle/` | `id` | `settleHref` | InstallmentScreens | Same mechanism |
| 9 | `/debt/charge/` | `id` | `chargeHref` | InstallmentScreens | Same mechanism |
| 10 | `/debt/installments/` | `amount`, `category`, `wallet`, `note`, `at` (handed over from S04) | `installmentsHref` | InstallmentScreens | Same mechanism |
| 11 | `/person/` (S14 detail) | `id` | `personHref` | PeopleScreens | Same mechanism |
| 12 | `/person/edit/` | `id` | `personEditHref` | PeopleScreens | Same mechanism |
| 13 | `/goal/` (S28 detail) | `id` | `goalHref` | GoalScreens | Same mechanism |
| 14 | `/goal/edit/` | `id` | `goalEditHref` | GoalScreens | Same mechanism |
| 15 | `/event/` (S29 detail) | `id` | `eventHref` | EventScreens | Same mechanism |
| 16 | `/event/edit/` | `id` | `eventEditHref` | EventScreens | Same mechanism |
| 17 | `/template/` (S13) | `id` | `templateEditorHref` | TemplateEditorScreen | Same mechanism |
| 18 | `/budget/edit/` (S09) | `id` | `budgetEditorHref` | BudgetEditorScreen | Same mechanism |
| 19 | `/recurring/` (S20 rule) | `id` | `ruleHref`: S20, Coming up, calendar, reminders | RuleDetailScreen | Same mechanism |
| 20 | `/recurring/edit/` | `id`, `template`, `entry`, `draft` | `ruleEditorHref` | RuleEditorScreen (`editorRequestOf`) | Same mechanism |
| 21 | `/more/transactions/` (S03 with S19 filters) | search, dates, amounts, types, wallets, currency, categories, people, tags, events, priority | `historyHref`: Home, S08, S10, S29, S30, statistics drill-downs | HistoryScreen (`historyFilterFromParams`) | From another screen: same mechanism. Within S03: works |
| 22 | `/more/recurring/` (S20 tabs) | `tab` | `UPCOMING_HREF`, `CALENDAR_HREF` | RecurringScreen | From another screen: same mechanism. Within S20: works |

Other places that build these addresses:
- **Web reminders (EP-033):** `reminderUrl` gives rows 4 and 19, opened through the service worker's `notificationclick` or in the page.
- **Skip link:** `AppShell`'s `href="#main"` is an in-page jump. It would overwrite a fragment address (section 4).

Fourteen screen files read the query today (`useSearchParams`); they are listed in the table's "Read by" column.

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
| **S0. Spike** (branch only, never merged) | Option A, then option B, on wallet detail (row 1) and transaction detail (row 2, including a move within S05 from a refund to its original). Real offline mode in the fixture (section 6). Confirm or rule out each "Same mechanism" row, in Chromium, Firefox and WebKit. Look for a Next.js setting (option H). | `docs/ep-107/spike.md` with results per browser. ADR-046 updated with the chosen option, then put up for acceptance. **Stop.** |
| **PR A. Mechanism and pilot** | `navigation/` module, lint rule, `RecordNotFound`, skip link, real offline fixture mode. Migrates rows 1 and 2 and the web reminder links. New offline navigation spec. | Pilot passes the full test list (section 6) for rows 1 and 2. **Stop.** |
| **PR B. Records** | Rows 4 to 19: debts and installments, people, goals, events, templates, budgets, recurring rules. | Each migrated screen passes its offline, compatibility and not-found tests. **Stop.** |
| **PR C. Editors and views** | Rows 3, 20, 21 and 22: S04 and the refund form (every action), the rule editor, S03 drill-downs and filters, S20 tabs. AT-02 runs unchanged. | Full web suite in three browsers. AT-02 and AT-01 pass 10 times in a row under load in real offline mode. EP-107 Done. **Stop.** |

Out of scope:
- any change to screens' content, data, storage, sync, ledger or calculations;
- the S02 keyboard test (EP-106);
- new screens.

## 6. Testing strategy

**Real offline mode** (fixture, PR A).
- After `goOffline`, the test server's route handler aborts every request (`internetdisconnected`), so Chromium and WebKit see the same loss of network as Firefox. Today they hide it.
- Every offline spec runs this way.
- A spec that newly fails for another reason is reported, not hidden.

**Without and with a service worker.**
- Specs keep blocking the worker, which covers "without".
- The PWA spec, which registers the worker, gains the same record moves, which covers "with".

**New spec `offline-navigation.spec.ts`**, three browsers, English and Arabic:
- Offline with no prefetch of that record, open a record that was never on screen, for each migrated row. The link is reached in the app, not typed.
- Move between two wallets, two debts and two transactions offline, and from a refund to its original within S05.
- Offline, create a wallet, a debt, a transaction and a goal; open each; edit it; reopen it.
- Back and forward through five moves offline restore each screen with its record. Refresh online restores the screen from the fragment.
- Old addresses (`?id=…`) open their record and are rewritten without a new history entry, both by a full load online and from a link inside the app.
- A web reminder opens its debt or rule. A reminder address of the old form still opens it.
- Not found: a malformed id, an unknown id, a deleted record, and an id from another local profile all give the standard not-found view. Archived records show as today.
- The skip link moves focus and keeps the address.

**Under load.** The new spec, AT-01 and AT-02 run `--repeat-each=10` with 3 workers while a second Playwright run loads the machine, in all three browsers.

**Reconnection and sync.** On the local Supabase stack, through the existing cloud E2E suite:
- go offline;
- create and open records;
- reconnect;
- check that sync pushes them once and that addresses opened offline still resolve.

The sync code itself does not change.

**Integrity and isolation.**
- The existing ledger, balance and report specs run unchanged.
- The cloud RLS tests run unchanged.
- No test may be weakened to pass, and AT-02 stays as written.

**Regression.**
- The full web suite runs in three browsers at PR C, and the affected specs run at each PR.
- `pnpm turbo run typecheck lint test` and `pnpm format:check` run at each PR.

**Android and iOS.**
- Android code does not change. Mobile Jest runs at each PR.
- The full Maestro suite runs once at PR C, to show shared packages are untouched.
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

- EP-106 stays open. Its AT-02 part depends on EP-107 and closes when AT-02 passes unchanged, 10 runs in a row under load, in real offline mode, in all three browsers.
- EP-106's keyboard test part (S02, test only) is independent. It could go ahead now in its own small PR, or wait (D6).
- EP-107 is proposed as P1, R1, after EP-106's keyboard part and before release readiness. Offline use is an R1 acceptance gate (AGENTS.md).

## 9. Decisions for the owner

| | Decision |
|---|---|
| D1 | Add EP-107 (P1, R1) as described. EP-106's AT-02 part depends on it. |
| D2 | ADR-046 proposed with option A, and B as the fallback. The final choice comes from spike S0 and goes back to you for acceptance. |
| D3 | Scope is all 22 addresses, including filters, tabs and form handovers, not only record ids. They share one cause and one mechanism. |
| D4 | Old addresses are read indefinitely and rewritten to the new form on open, with no new history entry. |
| D5 | Real offline mode becomes the default for every offline web spec. |
| D6 | The EP-106 keyboard test fix goes ahead now, in its own small PR, independent of EP-107. |
| D7 | The order is S0, then PR A, PR B and PR C, with a stop after each. |
