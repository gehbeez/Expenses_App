# EP-107 remediation: record identity on record screens

Date: 2026-12-04. Found while planning EP-107 PR B; work stopped under the EP-107 control and resumed on the owner's approval. ADR-047 (accepted 2026-12-05) records the rule.

## 1. Defect
A record screen kept what was opened for one record when it moved to another record of the same kind. The confirmation on screen, the record it named and the record the action changed could differ. Severity: critical (data integrity), release blocker.

## 2. Deployment
Not deployed. The repository has no deploy job (`.github/workflows/ci.yml` builds and tests only), no GitHub deployments, no Pages site and no release. Nothing to roll back or contain.

## 3. Before and after EP-107 PR A
The same probe ran on two builds, each in an isolated git worktree with a fresh build and throwaway data (a new profile per test):
- `098104b` (main before PR A, query-string addresses);
- `390e0d4` (main after PR A, fragment addresses).

Environment: Playwright Chromium, Firefox and WebKit, static export served by the test fixture, service worker blocked, online. Moves between records were made by Next.js's own router (`window.next.router.push`, as a link does), by Back, and, on the fragment build, by the address bar.

| Case | Steps | Expected | Before PR A | After PR A |
|---|---|---|---|---|
| P1 | Cash: open Delete; move to Bank; confirm | Confirmation gone; nothing deleted | "Delete Bank?" shown; **Cash deleted** | Same |
| P2 | Bank: open Delete; Back to Cash; confirm | Same | "Delete Cash?" shown; **Bank deleted** | Same |
| P3 | Cash: Adjust balance, type 55; move to Bank; Confirm | Panel gone; no entry | Panel open with 55; **ADJUSTMENT +55.00 posted to Bank** | Same |
| P4 | Cash: Edit, type "Renamed"; Back to Bank; Save | Panel gone; no rename | Panel open; **Cash renamed** while Bank shown | Same |
| P5 | Transfer: open Delete; Back to its fee; confirm | Confirmation gone | Confirmation shown on the fee, which offers no Delete; confirming changed nothing (refused) | Same |
| P6 | Cash: open Delete; change the address to Bank; confirm | Confirmation gone; nothing deleted | Not applicable (a query change in the address bar reloads the page) | "Delete Bank?" shown; **Cash deleted** |

Identical in all three browsers. Conclusion: **PR A did not introduce the defect**; it existed since the screens were built (EP-009, EP-010, EP-063). PR A added one more way to reach it, editing the fragment in the address bar (P6).

## 4. Root cause
Next.js's App Router keeps a page mounted when only its parameters change: query string or fragment, by link, `router.push`, Back or Forward. The screens held their panel, typed values, idempotency key and the record a panel was opened on (`opened`) in component state, and nothing reset that state when the record changed. Two shapes followed:
- Rename and Delete acted on the record the panel was opened on (`opened`), while the screen and its confirmation showed the new record.
- Adjust balance and Change opening balance acted on the record now shown, with the amount and key typed for the earlier one.

A delete that finished after a move also ran its follow-up (`router.push('/wallets/')`) and took the user away from the next record.

## 5. Impact assessment

Screens migrated by PR A (rows 1 and 2):

| Action | Status | Evidence |
|---|---|---|
| Wallet delete | **Confirmed** | P1, P2, P6; regression tests |
| Wallet rename and classification (Edit details) | **Confirmed** | P4; regression tests |
| Wallet balance adjustment | **Confirmed**, ledger entry on the wrong wallet | P3; regression tests |
| Opening balance change | **Confirmed** (same panel and code path as adjustment; panel carried over) | Regression tests (panel open after the move, before the fix) |
| Wallet archive and restore | Not affected: no panel, acts at once on the wallet shown | Code |
| Transaction and transfer delete (S05) | **Confirmed** (confirmation carried to another expense; acts on the record shown, which the user never confirmed) | Regression tests |
| Fee and transfer | **Confirmed** on screen, no data effect: the confirmation followed Back to the fee, confirming was refused | P5; regression test |
| Refund delete and link (refund detail) | **Confirmed** (Delete carried to another refund); link panel by the same code | Regression test |
| Photo removal (S05, refund detail) | Suspected, same pattern (dialog state); now bound | Code |
| Transaction editing | Not affected here: Edit opens S04 (`/add/`, row 3), a different screen; S04 itself is covered in PR C (below) | Code |
| Conflict review choices on S05 and refund detail | Suspected before the fix (component state, not probed); covered by the restart; not separately bound | Code |

Other web screens (not yet migrated, query strings; same router behaviour):

| Screen | Status | Way in |
|---|---|---|
| S15 debt detail: write-off, delete, cancel a payment, rebate, cancel a charge | **Confirmed** (EP-107 PR B1, 2026-12-05, on `main` 3ed7e6f, Chromium): each dialog stayed open after a move by link or Back. Confirming after Back: a payment cancel opened on Ali cancelled **Ali's** payment while Sara was shown; a write-off and a delete acted on Sara, the debt shown, with the panel opened for Ali; a rebate was refused; a charge cancel changed nothing. Fixed in PR B1 | Any move between two debts: link, Back, and a debt reminder clicked in a tab without the service worker (`router.push('/debt/?id=…')`) |
| S20 rule detail: stop, delete, pause; S28 goal detail: delete, delete a set-aside entry; S14 archive; S29 delete | **Confirmed** (EP-107 PR B2, 2026-12-05, on `main` 0ed6af2, Chromium): each confirmation or the pause sheet stayed open after a move by link or Back. Confirming after Back: a set-aside entry delete opened on Trip deleted **Trip's** entry while Car was shown; a goal delete, a rule stop and delete, a person archive and an event delete acted on the record shown, with the confirmation opened for the other. A double tap on Duplicate made two copies. Fixed in PR B2 | Any move between two records of the screen: link, Back, Duplicate then Back, a rule reminder clicked in a tab without the service worker |
| Payment, settlement, charge, schedule, goal, event, person, template, budget forms | Not reproduced: each form already started fresh on `main` on a move by link (it reads its record again); now bound, and its save checked (PR B1, PR B2) | Back or Forward across two entries of the same form |
| S20 rule editor | **Confirmed** (EP-107 PR C, 2026-12-05, on `main` c63ff4e, Chromium, Firefox and WebKit): after a move from one rule's editor to another's, by Back, Forward or a link, the editor kept the first rule's form under the second rule's address; saving there changed the first rule (Gym's amount changed while Rent's address was shown). Fixed in PR C | Back or Forward across two rules' editors |
| S04 edit, duplicate, occurrence confirmation and the refund form | Not reproduced: each started fresh on `main` on a move (keyed on its query); now in `RecordScope` with its save bound (PR C) | Back or Forward across two entries' forms |

These are covered as PR B and PR C migrate each screen (ADR-047, point 6); the owner decided on 2026-12-05 that PR B covers S15 and S20, with no separate containment PR.

Android: no defect found by code review. Each record screen is its own Expo Router stack entry with its own state; moves between records (fee to transfer included) push a new entry. Not tested on a device. iOS: same code, not testable here (EP-086).

## 6. Remediation
- `RecordScope` (`apps/web/src/navigation/recordIdentity.tsx`): wallet detail and transaction detail pages wrap their screen in it; it is keyed on the screen's validated parameters, so the screen starts again when the record changes. An older `?id=` address and its rewritten fragment are the same record.
- `useRecordAction` and `runBound`: each action is bound (`bind()`) to the record, the open profile and the address when its panel or confirmation opens, and `run` checks them, and the command's own target id, before anything is written. A mismatch cancels the action with "This action was cancelled because another record is now open. Nothing was changed." A second tap while one runs is ignored. After an action, its follow-ups run only while the screen still shows its record.
- The decision itself is a pure function, `actionTargetProblem` (`packages/ui/src/recordAction.ts`), with unit tests, for Android to reuse.
- Bound actions: wallet Edit details, Adjust balance, Change opening balance, Delete, Archive and Restore; S05 Delete (transactions and transfers, with fee refunds); refund Delete and Link; photo removal.
- Unchanged: domain, ledger, storage, sync, calculations, Android.

## 7. Tests and results
`apps/web/test/record-identity.spec.ts` (26 cases) checks the stored wallets, ledger entries, transactions and refunds after each move: by link, Back, address bar and older address; online and offline; while the next records load; for rapid moves; a double tap; and an action already started when the screen moves. Where two of the user's own moves race (a move that another overtakes leaves no history entry in Next.js), the tests check that the screen shows the record its address names, nothing is left open and nothing was written.

| Run | Result |
|---|---|
| Spec on `390e0d4` (main, unfixed), Chromium | 24 failed, 2 passed (the 2 check an action already under way and a double tap, which already behaved) |
| Spec with the fix, three browsers, 3 runs each, 6 workers | 240 passed, 3 skipped (WebKit, full page load) |
| Racing cases, Firefox, 10 runs each, 6 workers | 40 passed |
| Offline spec, AT-01 and AT-02, 10 runs each, three browsers, 6 workers | 330 passed, 0 failed, 30 skipped (WebKit, full page load); offline move median 112 to 163 ms |
| Full web suite, three browsers, 4 workers | 882 passed, 2 failed, 172 skipped (36.5 min). Failed: backup restore in Chromium (EP-108, fails on main too); WebKit "records a fee and a transfer between currencies", a tap on the Wallets list that did not move, which passed 15 runs afterwards (10 alone, 5 under load with the wallet and transaction specs, 165 passed) |
| `pnpm typecheck`, `pnpm lint`, `pnpm test` | pass; 10 of 10 test tasks |
