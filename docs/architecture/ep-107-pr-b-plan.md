# EP-107 PR B plan: record screens on the fragment, under ADR-047

Date: 2026-12-05. Status: approved by the owner (2026-12-05) with B1 to B3 as recommended: two PRs in turn (B1 debts and installments, rows 4 to 10; B2 rows 11 to 19), with a stop after each.
Source: docs/architecture/ep-107-plan.md (sections 2, 5, 6 and 10), ADR-046, ADR-047 (accepted 2026-12-05), docs/ep-107/record-identity.md.

## 1. Scope
Rows 4 to 19 of the route inventory (plan, section 2), and the web reminder links (`reminderUrl`, rows 4 and 19). Each row:
- moves its parameters to the fragment through the shared mechanism (`SCREENS`, `screenHref`, `useScreenParams`), with its old `?` address kept for good (D4);
- wraps its screen in `RecordScope` (ADR-047, point 1);
- binds every financial or destructive action with `useRecordAction` and `runBound`, checked against the command's own target (ADR-047, points 2 to 4).

| Row | Address | Screen | Actions bound (ADR-047) |
|---|---|---|---|
| 4 | `/debt/#id=` | S15 debt detail | write-off (with reason), reopen, delete (void) debt, cancel a payment; installment section: rebate a charge, cancel a charge |
| 5 | `/debt/edit/#id=` or `#person=&direction=` | S15 debt form | save (edit binds to the debt id; a new debt binds to the person and direction) |
| 6 | `/debt/pay/#id=` | S15 payment | record payment |
| 7 | `/debt/schedule/#id=` | EP-038 schedule | save schedule version |
| 8 | `/debt/settle/#id=` | EP-038 early settlement | settle in full |
| 9 | `/debt/charge/#id=` | EP-038 charge | add charge |
| 10 | `/debt/installments/#amount=&category=&wallet=&note=&at=` | Buy in installments | save purchase (bound to the handed-over values, so a second handover cannot reuse the first form) |
| 11 | `/person/#id=` | S14 person detail | archive |
| 12 | `/person/edit/#id=` | S14 form | save |
| 13 | `/goal/#id=` | S28 goal detail | add and delete set-aside entries, complete, reopen, delete goal |
| 14 | `/goal/edit/#id=` | S28 form | save |
| 15 | `/event/#id=` | S29 event detail | archive, delete |
| 16 | `/event/edit/#id=` | S29 form | save |
| 17 | `/template/#id=` | S13 template | save |
| 18 | `/budget/edit/#id=` | S09 budget form | save |
| 19 | `/recurring/#id=` | S20 rule detail | stop, delete, skip next, pause, resume, duplicate |

Not changed: screen content, data, storage, sync, ledger, calculations, Android (ADR-047: not affected by code review). Rows 3 and 20 to 22 stay in PR C.

## 2. Approach
- Screen by screen, as in PR A: add the row to `SCREENS` with its checks (uuid, `oneOf`, amounts and dates as strings with their own checks for row 10), replace `useSearchParams` with `useScreenParams`, build every link with `screenHref`, and add the path to the lint rule. Not found uses `RecordNotFound`.
- Each page wraps its screen in `<Suspense><RecordScope screen=…>`.
- Each action takes its binding when its panel or confirmation opens, or at the tap for one-step actions, and runs through `runBound`. Follow-ups (the "Saved" message, `router.replace` back to a list) run only while the record is still shown. A mismatch shows the existing "This action was cancelled…" message.
- Forms: a save is bound to the record being edited (or, for a new record, to the form's own parameters). With `RecordScope`, a form loses what was typed when its record changes; no PR B screen has unsaved-changes protection today, so nothing is lost that was kept before (ADR-047, consequences).
- Reminders: `reminderUrl` builds the fragment form; old reminder addresses already shown keep opening their record through the legacy reader.

## 3. Tests
Real offline mode for every offline test, as in PR A (D5); no test accommodation.
- **Offline navigation** (`offline-navigation.spec.ts`), per row: open a record never shown online (T3), move between two records of the same kind offline, back and forward, old `?id=` address by full load and by in-app link, not found (malformed, unknown, deleted, other profile). Create offline and reopen a debt, a person, a goal and an event. A reminder opens its debt and its rule, in both address forms.
- **Record identity** (`record-identity.spec.ts`), checking stored records, ledger entries, debts, payments, charges, schedules, goal entries and rules after each move:
  - money and destructive actions (rows 4, 6 to 9, 13, 19): each across the four moves (link, Back, address bar, old address), plus one offline case, one rapid-move case and one double tap;
  - forms and one-step actions (rows 5, 10 to 12, 14 to 18): one move (link or Back) per screen, checking nothing was written to either record;
  - the two suspected cases from the report, exactly: a debt reminder opened while another debt's write-off panel is open; Duplicate then Back on S20 with Stop open.
- **Fail before the fix:** the new record-identity cases are run on `main` before the binding and reported (expected to fail where the defect is real, and to pass where the screen already behaved, as in #98).
- **Regression:** affected specs (debts, installments, people, goals, events, templates, budgets, reminders, recurring) in three browsers; the offline spec with AT-01 and AT-02 `--repeat-each=10`, 6 workers; the full web suite once at the end; `pnpm typecheck`, `pnpm lint`, `pnpm test`.

## 4. Decisions for the owner
- **B1. One PR or two.** Recommended: two, in turn, each with a stop: **PR B1** debts and installments (rows 4 to 10, with the debt reminder link), the financial rows and the suspected S15 case; **PR B2** people, goals, events, templates, budgets and recurring rules (rows 11 to 19, with the rule reminder link). About 3,900 lines of screens are touched in all; one PR would be hard to review and to test. Alternative: one PR B, as the plan says.
- **B2. Depth of identity tests on forms.** Recommended: one move per form (section 3), with the full four-move set on money and destructive actions. Alternative: the full set everywhere (about 120 more cases, roughly doubling the spec's time).
- **B3. Catalog and docs.** As in PR A: catalog counts only, no PDF, no review page; BACKLOG, DECISIONS and the plan updated in the same PR.

## 5. Risks
- **Financial screens:** a binding placed on the wrong id would cancel a valid payment, not write a wrong one; each binding has a positive test (the action completes on the record shown) as well as the move tests.
- **Row 10 handover:** its parameters are form values, not ids; it gets its own checks, and a malformed value opens an empty form, as today.
- **Old reminders:** notifications already shown carry `?id=` addresses; covered by the legacy reader and tested.
- Controls stay: stop at once on any financial integrity, data loss, account isolation or sync risk; no unrelated refactoring; no merge without the owner's approval.

## 6. Commands
```
pnpm --filter @expense-planner/web build
cd apps/web
npx playwright test test/offline-navigation.spec.ts test/record-identity.spec.ts --repeat-each=3 --workers=6
npx playwright test test/offline-navigation.spec.ts test/transactions.spec.ts -g "AT-0[12]|offline" --repeat-each=10 --workers=6
npx playwright test test/debts.spec.ts test/installments.spec.ts test/people.spec.ts test/goals.spec.ts test/events.spec.ts test/templates.spec.ts test/budgets.spec.ts test/reminders.spec.ts test/recurring.spec.ts
npx playwright test --workers=4
cd ../.. && pnpm typecheck && pnpm lint && pnpm test && node scripts/build-catalog.mjs --check
```
