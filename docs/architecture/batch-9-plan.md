# Batch 9 plan: EP-112, EP-109 and EP-111 (2026-12-07)

The owner agreed on 2026-12-07 to take three items together as one batch: one plan, one PR, committed by item, with the full web E2E run and the full Maestro suite once at the end. EP-110 stays outside: it needs the owner and outside parties, not code.

| Order | Item | What | Platforms |
|---|---|---|---|
| 1 | EP-112 (new, P1, R1) | Android: restore, reset and adopt start the screens and their read cache again, under a cover, as EP-108 did on web | Android |
| 2 | EP-109 (P2, R1) | New-record forms keep what was typed when a background change refreshes their data | Web and Android |
| 3 | EP-111 (P2, R1) | `photos.spec.ts` runs past its 30 s limit under load, mostly in Firefox | Web tests (app only if the cause is there) |

Controls for the whole batch (unchanged): stop at once on any financial integrity, data loss, synchronization or account isolation defect; no unrelated refactoring; calculations, ledger, persistence and sync rules unchanged; backward compatible; no test workaround that hides a defect, and no time limit raised to hide a slow app; catalog counts only, no PDF and no review page; no merge without the owner's approval.

No migration, no backup format change, no sync change, no new dependency.

## 1. EP-112: Android restore, reset and adopt

**What is known.** The restore is shared code (`packages/application/src/backup.ts`, `restoreBackup`): it writes the backup, closes this device's session and opens it again. On web a read begun through the closed session could land in the shared read cache after the app moved to the new one, and stay on screen as "Something went wrong" (EP-108). Android's `AppProvider` (`apps/mobile/src/app-state/AppProvider.tsx`) keeps one `QueryClient` for the app's life and only calls `queryClient.clear()` on restore, reset and adopt, exactly as web did before EP-108. The same gap is likely; it has not been reproduced on Android.

**Step 1, reproduce first.** A Maestro flow that restores over a later change several times, opening Wallets or Transactions straight after each restore, as the web regression test does. Each run's screen is checked for the restored figures and for no screen error. The stored data is checked against the backup after each restore. If an error shows, the cause is confirmed on Android; if the stored data ever differs from the backup, work stops for the owner (data loss rule).

**Fix (mirrors EP-108).**
- A `generation` counter in the Android `AppProvider`: reset, restore and adopt each start a new `QueryClient` and remount the screens (`QueryClientProvider key={generation}`) in the same update that hands them the new session. `queryClient.clear()` stays.
- A cover with the existing texts ("Restoring your data…", "Erasing your data…", "Opening your account's data…", English and Arabic, already in `packages/ui`): a full-screen view above the app that takes every touch from the start until the new screens are mounted. The content under it is hidden from TalkBack (`importantForAccessibility="no-hide-descendants"`) and the message is announced once. On adopt it covers only the switch, as on web.
- A restart for a change of direction (Arabic and English, ADR-013) keeps working as today: the cover is simply gone with the restart.

**Tests.**
- Jest (RNTL): a restore whose old session answers a read with an error after the switch never shows that error; the cover shows during the work and is gone after; a failed restore lifts the cover and shows its message as today. These fail on the old code.
- Maestro: the reproduce flow above becomes the regression flow; the existing backup, reset and S01 restore flows pass unchanged.

## 2. EP-109: new-record forms keep what was typed

**Cause (confirmed in EP-107 PR B2).** A new record's id is made inside the screen's data query. When any change refreshes that query (a sync pull, the recurring catch-up, a save in another tab), the query runs again, makes another id, and on web the form, keyed by that id, starts again empty.

**Inventory (first step of the item; any other form found is added).**

| Form | Web | Android |
|---|---|---|
| Goal (S28) | id made in the query; form keyed by it: loses typed text | id made in the query; form not keyed: keeps text, but its id changes under it |
| Event (S29) | same as goal | same as goal |
| Person (S14) | same as goal | same as goal |
| Debt (S15, new debt) | `openDebtEditor` makes the id; form keyed by it | same id source; form not keyed |
| Transaction (S04), refund, template (S13), budget (S09), rule editor | keyed by address or by "new": not affected; checked in the inventory | checked in the inventory |

On Android the typed text stays, but the form's id changes under it, so a second tap on Save after a refresh could make a second record instead of finding the first. That is checked in the first step; if it can happen, it is fixed by the same change and has its own test.

**Fix.** The id of a new record is made once when the form opens and held by the screen, not by its data query, so a refresh keeps the same form and the same id. ADR-047 still holds: a move to another address restarts the screen (`RecordScope`) and opens a fresh form with a new id, and after a save the screen moves to the saved record as today. No change to what is saved.

**Tests.**
- Web, one test per form in three browsers: type into the new form, cause a real background refresh while it is open (Playwright's clock moves time so the recurring catch-up posts a due occurrence, which refreshes every screen's data), then check the typed values are still there and Save makes exactly one record. Each fails on the old code. Exact trigger confirmed in the first step; no test-only hook in the app.
- Android: a Jest (RNTL) test per form that emits a data change while the form holds typed values; the values and the id stay. The Maestro flows for those forms pass unchanged.
- The retry added to `record-identity-b2.spec.ts` setup in EP-107 PR B2 is removed, and that spec passes 10 runs in a row under load.

## 3. EP-111: photo tests past their time limit

**What is known.** On `main` (dba002d, 2026-12-06), 18 of 150 photo test runs under load failed, all on the 30 s limit, 17 in Firefox; passing runs took 24 to 30 s. Each failure was a step still waiting when time ran out; nothing points to wrong data.

**Step 1, find where the time goes.** Traces of slow and fast runs, per step, in Firefox and Chromium under the same load, separating: the test's own length (two full-page axe scans, many steps in one test), photo work in the browser (resizing to 2048 px and the thumbnail, encoding), IndexedDB photo writes and reads, and screen redraws after a save.

**Then, by cause.**
- In the test: split long tests into shorter ones that each check part of the same thing, or move setup that is not under test to a quicker path the other specs already use. Nothing it checks is dropped; the time limit is not raised.
- In the app (for example, photo work that blocks the screen for seconds): stop and report to the owner with the measurements before changing the app, as any app change here touches the photo path (ADR-042).

**Done when.** The cause is recorded; the photo tests pass 10 runs in a row under load (6 workers, three browsers) with the 30 s limit unchanged.

## 4. Commits, verification and documents

- Commits by item, in the order above; a stop to report if any item turns up something outside this plan.
- Per item: typecheck, lint, unit tests, the item's new and affected web specs (three browsers, 3 workers, emulator off) and Maestro flows.
- At the end: the full web E2E run in three browsers, the full Maestro suite, and one hands-on test by the owner.
- Documents: BACKLOG (EP-112 added; EP-108 Done; statuses), DECISIONS (choices made within this plan), CHANGELOG, catalog counts only. EP-112's cover gets screenshots (English and Arabic, light and dark, phone) for the owner's approval of the look, as EP-108's did.

## 5. Decisions for the owner

- **D1.** One PR for the three items, committed by item. Recommended. Alternative: one PR per item.
- **D2.** EP-112 uses the same cover and texts as web, built natively on Android. Recommended.
- **D3.** If EP-112's gap cannot be reproduced on Android in the Maestro flow, the fix still ships, proved by the Jest test that fails without it, and the PR says the Android error was not seen. Recommended, as the shared restore closes the session on both platforms. Alternative: no Android change until it is seen.
- **D4.** EP-109's background refresh in web tests comes from the recurring catch-up with Playwright's clock, not from a test-only hook in the app. Recommended.
- **D5.** EP-111: a test-side cause is fixed in this PR; an app-side cause stops for the owner first. Recommended.
