# EP-038 plan: installment purchases, repayment schedules and corrections

- Backlog: EP-038 (P1, R2). Follows ADR-021 (accepted) and ADR-030 (proposed; accepted with this plan, D1).
- Dependencies: EP-016 (debts, payments with interest), EP-018 (derived ids, ADR-027) and EP-033 (local reminders, calendar, ADR-043), all done.
- Order: R2 after EP-039 (docs/architecture/ep-039-plan.md, section 0). EP-017 follows.
- Unblocks: EP-057 (Debt & Installment dashboard, S21), and the "upcoming installments" rows of Home's Coming up card (EP-056).
- Status: revision 3 (2026-12-03). The owner approved revision 1 with amendments on 2026-12-03 (D1 to D26), then Q1 to Q6 as recommended with clarifications, and the deferral of EP-104 and EP-105. PR A merged as PR #91 (2026-12-03); PR B (approved 2026-12-03) is PR #92; PR C needs the owner's approval. Section 15 holds PR A's data model and commands.

## 1. What already exists (EP-016 and EP-033, on `main`)

- `debts`: direction, person or typed name, principal, currency, optional opening wallet and movement (`DEBT_LEND` / `DEBT_BORROW`), one due date, reminder days (0, 1, 2, 3 or 7 before), note, one write-off (amount and date), status.
- `debt_settlements`: one payment = a `DEBT_REPAYMENT_IN/OUT` movement for principal and an optional interest transaction (`settlementId`), posted and voided together with one idempotency key (`debt.settle`, `debt.voidSettlement`).
- Overpayment refused, or recorded as a new opposite debt in the same command. Write-off and reopen (`debt.writeOff`, `debt.reopen`); reopen today clears the write-off.
- A bank or personal loan received in cash is a payable debt with cash (`DEBT_BORROW`, never income).
- A debt's payments use a wallet in its currency; no conversion (Batch 6 D7).
- `sync-push` replays every debt command against the account, so two devices cannot overpay; a refused one is set aside for review (EP-022).
- `movement.record`, `revise` and `void` refuse a debt's movements; a recurring rule cannot post to a debt.
- The reporting rule lives in one function, `countsInReports` (`packages/domain/src/history.ts`), used by every report, budget, statistic, event and dashboard loader (12 call sites).
- Reminders are worked out by a pure function (`packages/domain/src/reminders.ts`) and scheduled per device; a notification never shows an amount (ADR-043).
- A person has a group: Family, Relatives, Friends or a custom name (Batch 6 D4).

## 2. Scope

### What the user can do
1. **Buy in installments** (everyday purchase), from a dedicated form (D8). One save posts, in one command with one idempotency key (D24):
   - the purchase: an expense for the original price, `affectsBalance: false`, `inReports: true` and fixed, holding `financedByDebtId`; it counts in reports and budgets in the purchase month even when balance-excluded entries are turned off (ADR-021);
   - a payable debt for the original price with no cash movement, holding `sourceTransactionId`; the counterparty is a person (a bank, merchant, BNPL provider such as Tabby or Tamara, or an individual, D26) or a typed name;
   - the down payment, if any, as the debt's first payment on the purchase date: the wallet goes down, no expense (it is part of the price already recognized);
   - financing charges and fees, if any, each paid now from a wallet or added to what is owed (D6, Q1, Q2);
   - schedule version 1.
2. **A schedule on any debt**: due dates with expected principal and expected interest per item; weekly, every two weeks, monthly, quarterly, or custom dates edited by hand (D15). Zero-interest and fixed-charge arrangements; no variable rates (D16).
3. **Pay an installment**: S15's existing payment form, prefilled with the next unpaid item's remaining principal and expected interest, both editable. Several payments may go toward one item (D19). Interest is what the user types; the app calculates none (ADR-030).
4. **Early payment** (D4), with the effect shown before confirming:
   - **Keep the schedule and finish earlier** (default): no new version; payments fill items oldest first.
   - **Reduce future installments, same final date**: a new version spreads what is owed over the remaining items.
   - **Settle in full now**: one payment for everything owed, plus any settlement interest or fee the user types; a discount or a rebate of charges goes through Q1 or Q5. The app never assumes that future charges disappear: expected interest of later items is only a commitment, never recognized, so nothing has to be undone for it; charges already recognized stay unless the user records a rebate (Q1).
5. **Adjust a schedule** by hand at any time; each change is a new dated version and past items and versions never change (D22).
6. **Add a charge to a debt later**, such as a late payment fee (D6, Q2).
7. **Status**: each item is Paid, Partly paid, Due, Overdue or Upcoming, worked out from the payments (D5), never stored. The debt is Overdue while an item is.
8. **Reminders** (D7, Q3): before the due date, on the due date, and optionally after it when unpaid.
9. **Correct a financed purchase's price** (ADR-021): one confirmed, atomic command.
10. **Write off** what is owed, with a reason (D11, Q4).
11. **Where it shows**: section 6.

### What never happens
- A schedule never posts and never changes a balance, budget, report or what is owed; only payments, charges, corrections and write-offs change what is owed (D3).
- The price, a down payment, a charge or a payment is never recognized twice; principal is never an expense; expenses, cash payments, debt and future commitments are never added together (D23).
- No interest, rebate or exchange rate is calculated (ADR-030, D21).

### Out of scope, and deferrals (approved, section 10)
- Financed capital assets: EP-042 (D2, approved).
- Refunds of a financed purchase: EP-104 (D10).
- Partial forgiveness while repayment continues: EP-105 (Q4).
- Charges the user earns on money lent (a late fee charged to someone who owes the user): EP-105 (Q2).
- Variable-rate financing (D16) and the Debt & Installment dashboard (EP-057) stay where they are.

## 3. Financial model

Each event touches the records below and nothing else. Amounts use ADR-021's example: a phone at 1,200 SAR, 200 down, a 60 SAR admin fee, ten monthly payments of 100 principal plus 10 interest.

| Figure | How it is worked out | Example after purchase | After all payments |
|---|---|---|---|
| Original price | the purchase's amount (after corrections) | 1,200 | 1,200 |
| Down payment | the payment dated on the purchase and made with it | 200 | 200 |
| Financed principal | price minus down payment | 1,000 | 1,000 |
| Charges recognized | charge expenses linked to the debt, paid now or added (D6) | 60 | 60 |
| Interest paid | interest transactions of active payments | 0 | 100 |
| Total amount paid | down payment + payments' principal and interest + charges paid now | 200 (+60 if paid now) | 1,300 (+60) |
| Amount owed | price + charges added + corrections − active payments' principal − write-off | 1,000 (+60 if added) | 0 |
| Remaining expected interest | expected interest of the unpaid items in the version in force | 100 | 0 |
| Total remaining payable | amount owed + remaining expected interest | 1,100 (+60) | 0 |
| Total contractual cost | price + charges + interest paid + remaining expected interest | 1,360 | 1,360 |

**Invariant (tests check it after every command, D24):** for each financed purchase, price + charges recognized (after rebates) + interest paid = cash paid (down payment, payments' principal and interest, charges paid now) + amount owed + amount written off. For ADR-021's example without the fee: 1,200 + 100 = 1,300 + 0. A rebate lowers the left side and the amount owed by the same amount, so it needs no term of its own.

## 4. Financial event and reporting impact matrix

"Expense" means expense reports, income and expense summaries and S02 figures; "Budget" the month's budget consumption (ADR-006); "Cash flow" the EP-049 classes; "Commitments" Home's Coming up, the S20 calendar and S15's upcoming items.

| Event | Wallet | Expense and budget | Cash flow class | Amount owed | Commitments | History (S03) | Audit |
|---|---|---|---|---|---|---|---|
| Purchase created | none | +price in its category, purchase month (always counts) | none | +price | items appear | purchase row, "Financed" mark | purchase, debt, version 1 |
| Down payment | −down | none | debt repayment | −down | none | payment row (movement) | payment |
| Charge paid now | −charge | +charge, "Fees & charges" by default, month paid | operating expense | none | none | expense row | charge transaction, linked |
| Charge added to what is owed | none | +charge, date added (always counts) | none | +charge | items unchanged until a new version | expense row, "Financed" mark | charge transaction, debt charge entry |
| Installment payment | −(principal + interest) | +interest only, month paid | debt repayment + operating expense | −principal | item Paid or Partly paid | payment rows | payment |
| Partial payment | −paid | +interest typed, if any | as above | −principal | item Partly paid | payment rows | payment |
| Early payment, keep schedule | −paid | +interest typed | as above | −principal | later items shown paid early | payment rows | payment |
| Early payment, reduce installments | −paid | +interest typed | as above | −principal | new item amounts | payment rows | payment + new version |
| Full early settlement | −(owed + settlement interest or fee) | +settlement interest or fee | as above | to 0 | none left | payment rows | payment (+ Q1 or Q5 record) |
| Price correction | none | ±difference in the purchase month (reversal and replacement) | none | ±difference (`principalCorrection`) | asks for a new version | purchase shows Edited | reversal, replacement, correction entry |
| Payment reversal (void) | +amount back | −its interest | reversed | +principal | items re-derived | payment shown voided | reversal entries |
| Rescheduling | none | none | none | none | new items | none | new version |
| Charge rebate (Q1) | none | −rebate, in the charge's own month (reversal and replacement of the charge) | none | −rebate, from the rebate's date | items unchanged until a new version | charge shows Edited | rebate entry on the charge; reversal and replacement |
| Settlement discount (Q5) | none | none (purchase stays an expense) | none | −discount, to 0 with the final payment | none left | none | write-off of kind "settlement discount" |
| Write-off | none | none (purchase stays an expense) | none | remainder to 0 | none left | none | write-off with reason (Q4) |
| Reopen after a write-off | none | none | none | +written-off amount | items return | none | earlier write-off kept with its reopening time |

Never: a down payment, principal payment or write-off in expense or budget; a purchase or added charge in cash flow; a schedule item in any figure except commitments.

## 5. Rules for the financed purchase

| Action on the purchase | No active payment | Active payments exist |
|---|---|---|
| Category, note, priority, person, tags, event, photos | Allowed, posts nothing (ADR-020) | Allowed, posts nothing |
| Amount | Through the correction (what is owed follows) | Through the correction, not below principal repaid |
| Date | Allowed | Allowed only up to the first payment's date |
| Wallet, exclude from balance, in reports | Not offered | Not offered |
| Void (Delete) | Voids the purchase, debt, charges and schedule together, after confirmation | Refused; the user cancels the payments first |
| Split (EP-048), Refund (EP-063), Make recurring, Save as template | Not offered (D9, D10) | Not offered |

- `debt.void` is refused on a debt with a source purchase; voiding the purchase voids it. `debt.revise` cannot change such a debt's principal; the correction does.
- **Correction (`financedPurchase.correct`)**: one command, one idempotency key: REVERSAL and replacement entries for the purchase (ADR-002) and a dated, no-cash entry in the debt's `principalCorrections`. Not below principal already repaid. The latest version's unpaid items no longer add up afterwards, so the screen asks for a new version at once, prefilled by spreading the difference. The effect on expenses, the purchase month's budget, wallets (none) and the debt is shown and confirmed first.
- A correction is not a refund (D10): it says the recorded price was wrong, and moves the expense in the purchase month. A refund (goods returned, money back) is EP-104.

## 6. Schedules

- **Records.** `debt_schedule_versions` (debt id, version number, effective date, reason: `created`, `adjusted`, `afterPayment`, `afterCorrection`, `afterCharge`) and `debt_schedule_items` (version id, sequence, due date, expected principal, expected interest or null). Ids derived from (debt id, version number) and (version id, sequence) with UUID v5 (ADR-027 pattern, as ADR-021 names them). They post nothing, never change once saved (D22), and sync (D13).
- **Version in force for a date:** the latest version effective on or before it. A new version keeps the earlier version's items before its effective date and replaces those from it on.
- **Generating items** (`packages/domain`): equal principal per item, the last item taking the rounding difference in the currency's minor units (D17); weekly, every two weeks, monthly or quarterly; a missing month day falls on the month's last day (ADR-016); custom dates by editing items. Every item stays editable before saving.
- **Allocation (D5, D19, D20):** worked out on read, never stored. Active payments' principal fills items in due-date order; a payment can cover part of one item or several. Voiding a payment simply re-derives.
- **Overdue (ADR-030):** an item whose due date has passed in the profile's time zone and whose expected principal is not fully covered. Never stored; changes no figure.
- **A new version must** add up to the amount owed on its effective date; otherwise Save is refused (D3).

## 7. Where it shows

- **S15 debt detail** for a financed purchase (section 5 of the owner's amendments): description and category, counterparty, then the figures of section 3 in one card (original price, down payment, charges, total contractual cost, total paid, amount owed, total remaining payable, progress bar, paid and remaining installments, next installment and date); the schedule with each item's status; payment history; version history; actions Pay, Pay early or settle, Adjust schedule, Add a charge, Correct price, Write off. Other debts with a schedule show the same card without the purchase lines.
- **S15 list**: a progress bar and the next date on debts with a schedule.
- **S05** on the purchase: "Financed" badge, link to the debt, Correct price instead of the amount edit and Delete.
- **S03**: "Financed" mark on the purchase and added charges.
- **Home**: Coming up lists installments due within 7 days or overdue (EP-056); the Debts widget unchanged.
- **S20 calendar**: installment due dates with what is still due on each.
- **S02, S08, S10, events**: the purchase and charges as ordinary expenses (always counted); nothing else changes.
- Premium Fintech components only (ADR-040); English and Arabic, light and dark, phone and desktop.

## 8. Decisions

### Approved as recommended (owner, 2026-12-03)
- **D1** ADR-030 accepted, its Open section filled by D3 and D7. **D2** capital assets wait for EP-042. **D3** a schedule never changes what is owed. **D5** payments fill items oldest first, derived. **D8** dedicated workflow: S15 Add choice and an S04 secondary action. **D9** no split. **D12** new optional fields and higher schema versions so older apps read financed records as newer (read-only, incomplete-report notice). **D13** schedule tables sync; correction against a payment goes to review. **D14** three PRs with a stop after each.

### Approved as amended (owner, 2026-12-03), reconciled
- **D4** three early-payment choices (section 2, item 4). Reconciled: settlement interest or fees are typed (ADR-030); a discount is Q5; a rebate of charges already recognized is Q1.
- **D6** the figures of section 3 are shown apart. Charges (financing, administrative, late payment) are each paid now or added to what is owed, each recognized once as an expense. Reconciled: a charge added to what is owed is an expense with `affectsBalance: false` and `financedByDebtId`, so ADR-021's "always counts" rule applies to it as written, with no change to the reporting rule. Open: Q1, Q2.
- **D7** one reminder setting per debt: before, on the day, and an optional overdue reminder (off by default); a partly paid item still reminds; paid items cancel; rescheduling updates. Reconciled: reuses ADR-043 and its domain function; the notification never shows an amount (ADR-043), so "remaining amount" means a partly paid item still reminds, and the amount shows only inside the app. This supersedes EP-033 D4 ("no overdue notices") for debt installments only; ADR-043 already leaves overdue notices to EP-038. Open: Q3.
- **D10** a correction and a refund are different events. Refunds of a financed purchase are not in EP-038: new backlog item EP-104 (full and partial, to a wallet or against what is owed). The limitation shows on S05 ("A refund for a purchase in installments isn't available yet"). No workaround; nothing in this data model blocks EP-104 (the purchase keeps its id and `financedByDebtId`, the debt keeps a list of dated no-cash entries that a refund against the debt can join).
- **D11** a write-off reduces what is owed to zero, posts nothing, keeps the purchase as an expense and every record, and records amount, date and reason. Open: Q4.

### Added (owner, 2026-12-03), reconciled against the code
| ID | Requirement | Reconciliation |
|---|---|---|
| D15 | Weekly, monthly, quarterly, custom dates | Generator adds quarterly; custom = editing items. No new pattern. |
| D16 | Zero-interest and fixed charges; no variable rates | Expected interest null or typed per item; charges per D6. |
| D17 | Deterministic rounding, last installment | Generator rule; exact minor units (AGENTS.md). |
| D18 | No overpayment | Existing EP-016 guard; full settlement pays exactly what is owed. |
| D19 | Several partial payments per installment | Allocation (D5). |
| D20 | Re-derive after a payment reversal | Existing `debt.voidSettlement`; allocation is derived. |
| D21 | Currency integrity | Existing Batch 6 D7 and EP-078 rules; charges paid now use a wallet in the debt's currency. |
| D22 | Full audit trail | Versions and corrections never change; ledger REVERSALs; write-off history (Q4). |
| D23 | Separate expense, budget, cash flow, debt, commitments | Section 4; ADR-021 and ADR-024. |
| D24 | Atomic creation and correction | One command and idempotency key each; same pattern as `debt.settle`. |
| D25 | Owed, remaining charges and total payable apart | Section 3. Open: Q2 on how "outstanding principal" reads when charges are added. |
| D26 | Banks, individuals, merchants, BNPL providers | Existing person or typed name; a custom group such as "Banks" (Batch 6 D4). No new field, no integration. |

## 9. Answers to Q1 to Q6 (owner, 2026-12-03, as recommended, with clarifications)

- **Q1. Charge rebate.** Only a charge added to what is owed can be rebated against the debt (a charge paid now was cash; getting it back is a refund, EP-104). One atomic command, no wallet movement: the charge's expense is reversed and replaced at its lower amount (or voided, for a full rebate), and the debt's charge keeps its original amount with a list of dated rebates, so the charge and each rebate stay apart. A rebate cannot exceed what is left of that charge after earlier rebates, nor the amount owed. **Dates and reporting:** the debt's amount owed falls from the rebate's date; the expense falls in the charge's own month, because the replacement keeps the charge's date, as the price correction keeps the purchase's (ADR-021, ADR-002). The app has no closed reporting periods: reports, budgets and statistics for that month show the lower figure from then on, and exports made earlier keep the figures they had. Protected by its idempotency key, and against a payment on another device by the expected-repaid check (section 15). **Confirmed by the owner on 2026-12-03:** the rebate lowers the expense in the original charge's month and those months' reports are recalculated; the rebate's own date is kept apart from the charge's date; the original charge and every rebate stay in the audit trail; no rebate exceeds what is left of the charge; nothing is income or cash; a repeated rebate applies once. If closed accounting periods are introduced, this timing is reassessed (with a superseding decision).
- **Q2. Amount owed.** One authoritative "Amount owed". The breakdown shows original price, down payment, original financed principal, charges added to what is owed, total original obligation, total repayments, total rebates and adjustments, total written off, and amount owed. No outstanding principal or remaining charge is shown, as payments are not split between them.
- **Q3. Overdue reminder.** One reminder 1 day after the due date, off by default, no repeats; partly paid items still remind; nothing for paid, cancelled, settled or superseded items; no amount in the notification (ADR-043). Built in PR B.
- **Q4. Write-off history.** Each write-off keeps its amount, date, optional reason and the time it was recorded. Reopening moves it, with the reopening time, into an append-only list on the debt instead of deleting it; only the current write-off lowers what is owed. The optional-field approach is sufficient: the list lives in the debt record, every change raises the record's version (so changes from two devices go to review, ADR-007), and a debt carrying it is stored at debt schema version 2, so an older app reads it as newer and cannot reopen it and lose the history. Partial forgiveness is EP-105.
- **Q5. Early settlement discount.** A rebate of charges uses Q1; a discount not named as a rebate is a write-off of kind "settlement discount". The early settlement is one command holding the final payment, any rebates, any discount and any settlement fee typed with the payment; rebates, discount and payment must add up exactly to the amount owed, so no amount is counted under two mechanisms. The confirmation shows amount owed, rebate, discount, settlement fees, final payment and what is left (zero). The purchase expense never changes. A debt closed this way reads Settled, not Written off.
- **Q6. Charges on money lent.** Charges only on debts the user owes; charges on money lent are EP-105.

## 10. Deferred items (approved by the owner, 2026-12-03)

- **EP-104** (P1, R2) Financed purchase refunds: full and partial, to a wallet or against what is owed, with their reporting. Dependencies: EP-038, EP-063.
- **EP-105** (P2, R2) Advanced debt adjustments: partial forgiveness and charges on money lent. Dependencies: EP-038.
- Room for them: the purchase keeps its id and `financedByDebtId`; the debt holds lists of dated, no-cash entries (`charges` with rebates, `principalCorrections`, `pastWriteOffs`) that a refund against the debt or a partial forgiveness can join without a migration.

## 11. Affected modules and files (expected)

- `packages/contracts`: `entities/debt.ts` (`sourceTransactionId`, `charges`, `principalCorrections`, write-off `reason`, `pastWriteOffs`, `overdueReminder`, debt `schemaVersion` 2 for financed debts; `DebtScheduleVersionSchema`, `DebtScheduleItemSchema`), `entities/transaction.ts` (`financedByDebtId`, schema version 4), `ledgerCommands.ts` (`financedPurchase.create`, `financedPurchase.correct`, `debt.addCharge`, `debt.rebateCharge` if Q1 is approved, `debtSchedule.set`, `debt.settle` gains `discountWriteOff` if Q5 is approved), errors.
- `packages/domain`: `debts.ts` (figures of section 3, allocation, item status, overdue, invariant), `ledger/apply.ts` (new commands; blocks on `transaction.revise`, `transaction.void`, `debt.void`, `debt.revise`, refunds), `ledger/fieldClass.ts`, `history.ts` (`countsInReports`: `financedByDebtId` always counts), `reminders.ts` (installments, overdue), schedule generator.
- `packages/application`: use cases; S15, S05, Home Coming up and calendar loaders; backup format 7 in PR B, with the schedule tables (formats 1 to 6 restore with no schedules); CSV and Excel: the existing `debt_id` column, imported as a plain expense with its flags (as Batch 6 D10 did for debt movements).
- `packages/data-access`: SQLite migration 19 and IndexedDB version 19 (two tables, indexed by debt and version), repositories, conformance tests.
- `supabase/migrations`: one migration adding both tables to `ep_sync_table` and `pull_changes`, keeping every earlier table; `supabase/functions/sync-push`.
- `apps/web`, `apps/mobile` (PR C): S15, S05, S04 action, Home, S20, S03; messages in `packages/ui`.
- Docs: ADR-030, DECISIONS.md, BACKLOG.md, CHANGELOG.md, catalog (F-08.02 to F-08.06, F-08.08, F-08.09), screen inventory, `docs/ep-038/verification.md`.

### Split between PRs
- **PR A, purchase and correction core:** contracts, domain and application for the purchase, down payment, charges (D6, Q1, Q2), correction, blocks, write-off changes (Q4, Q5), early settlement, reporting rule, both adapters' command scopes, no new table or migration (debts and transactions carry the new fields in `data`), `sync-push`, backup (no format change: the header's table schema versions make an older app refuse a file with financed records, ADR-018), CSV and Excel (financed purchases and charges use the existing `debt_id` column and import as plain expenses with their flags, as debt movements do, Batch 6 D10).
- **PR B, schedule core:** schedule tables (local and cloud), generator, versions, allocation, overdue, early-payment choices, reminders, Coming up and calendar data.
- **PR C, screens:** web and Android.

## 12. Risks

1. **The always-counts rule**: one function (`countsInReports`) with a test from each of its 12 callers' loaders.
2. **Invariant drift** across purchase, payments, charges, rebates, corrections, voids, write-offs and sync: a property test runs random command sequences and checks section 3's invariant, "owed never negative" and "every payment counted once" after each step.
3. **Older apps** with synced financed records: D12, the stored-schema test, and a fixture of a format-6 backup and a pull of newer rows.
4. **Cloud migration** (PR B) replaces `ep_sync_table` and `pull_changes`: EP-100 schema guard and a test listing every synced table.
5. **Time zones** for overdue and reminders: EP-018 and EP-033 helpers; tests at midnight, month end and year end.
6. **Scope**: deferrals in section 10, three PRs with stops.

## 13. Tests

- **Domain (PR A):** ADR-021's worked example step by step; zero-interest; with and without a down payment; charges paid now, added, rebated (Q1); correction up and down, below principal repaid refused; void blocked with payments, allowed without, everything voided together; date move limit; write-off with reason, reopen keeps history; settlement discount (Q5); overpayment refused; currency mismatch refused; duplicate commands replay; invariant property test; reporting rule with balance-excluded entries off; month-end and year-end budget and expense figures.
- **Domain (PR B):** generator for each frequency and rounding in the last item (SAR, KWD, JPY); custom items; allocation with several partial payments per item and after a void; overdue at midnight; version in force; a version not adding up refused; each early-payment choice; reminders before, on the day, overdue, partly paid, none when paid, updated after a new version.
- **Application:** each use case's happy path, validation and duplicate retry; every loader with financed records; backup round trip (PR A: format 6 with financed records, refused by an older app's header check; PR B: format 7, formats 1 to 6 restore); CSV and Excel round trip; offline (no network used).
- **Adapters:** conformance on SQLite and IndexedDB; migration 19 keeps existing rows (PR B).
- **Cloud (local stack):** RLS for the new tables; `sync-push` replays the new commands; correction against a payment from a second device goes to review; schedule version clash goes to review; no duplicate entries after retries; schema guard.
- **Regression:** the full unit suites; existing debt, refund, split and report tests unchanged.
- **E2E (PR C):** web specs (Chromium, Firefox, WebKit) and Maestro flows for the purchase, payments, early-payment choices, correction, blocks, write-off and reminders, in English and Arabic, axe, 200% text and font scale 1.3; screenshots light and dark, phone and desktop; the full web and Maestro suites once.

## 14. Commands per PR

`pnpm format:check`; `pnpm turbo run typecheck lint test`; the data-access conformance suites; `supabase start` and the sync and RLS tests on the local stack (restart the stack after adding files `sync-push` imports); PR C: `pnpm --filter web build`, the affected Playwright specs in three browsers, `pnpm run android:release` and the affected Maestro flows, then the full suites once. Catalog: `node scripts/build-catalog.mjs --pdf` with each PR.

## 15. PR A data model and commands

All new fields are optional and live in the record's JSON (`data`), locally and in the cloud, so PR A adds no table and no migration (ADR-018). Records that carry them take a higher schema version (D12): a financed purchase or a charge added to a debt is a transaction at version 4; a debt with any new field (purchase link, charges, corrections, down payment, a write-off with its new fields, earlier write-offs) is at version 2. `KNOWN_SCHEMA_VERSIONS` rises to transactions 4 and debts 2.

**Transaction**
- `financedByDebtId`: the purchase, or a charge added to what is owed. `affectsBalance` false and `inReports` true, fixed. Counts in reports even when balance-excluded entries are turned off (`countsInReports`).
- `debtChargeId`: this transaction is a debt charge (paid now or added). Like interest (`settlementId`), it changes only through the debt's commands; its category and note can still change.
- Every transaction sits in a wallet. A financed purchase and an added charge sit in a wallet in the debt's currency that the user picks (by default the down payment's), with no effect on its balance, as a balance-excluded expense does today.

**Debt**
- `sourceTransactionId` (the purchase) and `downPaymentSettlementId`.
- `charges`: each with id, kind (`financing`, `administrative`, `latePayment`), `addedToDebt`, original amount, its transaction, date, status, and `rebates` (id, amount, date, time recorded).
- `principalCorrections`: id, from and to amounts, date, time recorded.
- `writeOff` gains optional `kind` (`writeOff` or `settlementDiscount`) and `reason` (up to 200 characters); `pastWriteOffs` keeps earlier ones with `reopenedAt`.
- Amount owed = principal + charges added to the debt (after rebates) − payments' principal − current write-off. Never below zero; every command checks it.

**Commands (ledger, in `packages/domain`, replayed by `sync-push`)**
- `financedPurchase.create`: purchase, debt, down payment, charges; one idempotency key.
- `financedPurchase.correct`: new price; REVERSAL and replacement of the purchase; a correction entry; carries `expectedRepaidMinor`.
- `debt.addCharge`, `debt.voidCharge`, `debt.rebateCharge` (payable debts only, Q6). The rebate carries `expectedRepaidMinor`.
- `debt.settleEarly`: final payment, rebates, discount, optional settlement fee; adds up exactly to the amount owed.
- `debt.writeOff` gains an optional `reason`; `debt.reopen` keeps the history.
- `debt.settle` gains an optional `expectedBasisMinor` (principal plus charges added, as the device saw them): when a correction, charge or rebate from another device changed it, the server refuses the payment and it is set aside for review (ADR-021: neither applies by itself).

**Blocks** (domain errors, so web, Android and the server refuse alike): no amount change, refund, split or balance flag change on the purchase; its date not after the first active payment; no void while payments are active (without them, the void takes the debt and charges with it); no `debt.void` or `debt.revise` on a purchase's debt; charges' transactions change only through the debt.

**Unchanged:** `debt_settlements` (a down payment is an ordinary settlement), the movements and their entry types, the cloud tables, and every existing debt without the new fields.
