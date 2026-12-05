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

## 7. PR B1 implementation notes (2026-12-05)
Choices made within the approved plan; the owner reviews them with the PR.
- Rows 4 to 10 and the debt reminder link are on the fragment (`SCREENS`, `screenHref`, `useScreenParams`), each page wrapped in `RecordScope`, the paths added to the lint rule. A malformed, unknown or missing id shows the not-found state; a debt that takes no payment, settlement, charge or schedule keeps its message as before.
- S15 detail: write-off, delete, reopen, cancel a payment, and in the installment part rebate, cancel a charge and correct the price, are bound to the debt when their dialog opens (Reopen at the tap). Cancelling a payment is checked against the payment's own debt.
- Forms (debt form, payment, early settlement, charge, schedule, Buy in installments) bind their save when the form opens, through a shared `useBoundSave`. A new record's form keeps the id it opened with: its editor is read again after any save and hands out fresh ids, which otherwise looked like another record and cancelled the follow-up (found by the existing installment tests).
- A binding now reads the address when the action starts, not from the render, so a binding made just after a full page load names the address shown.
- `ActionCancelled` moved into the shared navigation module, for every record screen.
- The record identity cases are in their own spec, `record-identity-debts.spec.ts` (45 cases), and the offline cases in `offline-navigation-debts.spec.ts`, to keep each spec readable.

Evidence before the fix (`main`, 3ed7e6f, Chromium; the spec follows the app's own address form):
- All 20 S15 dialog cases fail: the dialog stays open after the move. Address-bar and old-address moves cannot be made on `main` (no fragment), so those 10 fail for that reason only.
- Confirming after Back, by a probe: a payment cancel opened on Ali cancelled Ali's payment while Sara was shown; a write-off and a delete acted on Sara with the panel opened for Ali; a rebate was refused; a charge cancel changed nothing. The suspected S15 case is confirmed.
- The four debt forms, the debt form and Buy in installments already started fresh on a move by link or Back on `main` (they reload their editor), so those cases pass there; they guard the rule.
- Offline: on `main`, moving between debts and opening their forms offline already worked in these flows (the list and detail links are prefetched); only the fragment checks fail there.

## 8. PR B2 implementation notes (2026-12-05)
Choices made within the approved plan; the owner reviews them with the PR.
- Rows 11 to 19 and the rule reminder link are on the fragment, each page wrapped in `RecordScope`, the paths added to the lint rule. A malformed, unknown or missing id shows the not-found state, with a link to the list.
- S14: Archive is bound when its confirmation opens, Restore at the tap. S28: delete goal and delete a set-aside entry when their confirmation opens, Complete and Reopen at the tap; the set-aside form binds its save to the goal. S29: Delete when its confirmation opens, Archive and Restore at the tap. S20: Pause when its sheet opens, Stop and Delete when their confirmation opens, Skip next, Edit next, Resume and Duplicate at the tap. The person, goal, event, template and budget forms bind their save through `useBoundSave`.
- A form that creates a record when it has no id (person, goal, event, template, budget and the B1 debt form) now shows not found for a malformed id, through a shared `useMalformedId`. Reading a malformed id as no id would have opened an empty form under an edit address, where Save makes a second record; before EP-107 such an address showed not found.
- The cases are in `record-identity-b2.spec.ts` (40 cases) and `offline-navigation-b2.spec.ts`. The four moves, an offline case, a rapid-move case and a double tap cover rows 13 and 19; one move covers rows 11, 12 and 14 to 18 (B2).

Evidence before the fix (`main`, 0ed6af2, Chromium; the spec follows the app's own address form):
- 33 of the 40 cases fail. Every confirmation and the pause sheet stayed open after the move; address-bar and old-address moves cannot be made on `main`, so those fail for that reason too.
- Confirming after Back, by a probe: a set-aside entry delete opened on Trip deleted **Trip's** entry while Car was shown; a goal delete, a rule stop and delete, a person archive and an event delete acted on the record shown, with the confirmation opened for the other.
- A double tap on Duplicate made two copies of the rule; it makes one now (one run at a time).
- The forms already started fresh on `main` on a move by link (they read their record again); those cases guard the rule.

Found, not changed (on `main` too, outside B2's scope): a new-record form (person, goal, event) can remount and lose what was typed when a background change refreshes its data, because its editor hands out a fresh id when read again. Nothing stored is affected. The test setup tries once more, with a comment; a fix needs its own small item.
