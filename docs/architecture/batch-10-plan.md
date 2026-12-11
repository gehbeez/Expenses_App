# Batch 10 plan: EP-104 and EP-105 (revision 2, 2026-12-08)

- Revision 1 (2026-12-08): D1 to D9.
- Revision 2 (2026-12-08), amended the same day (a refund off what is owed posts a no-cash entry, not none; the return of a paid charge deferred to EP-113): the owner approved D1 to D9 in principle with clarifications and mandatory financial integrity requirements (sections 1 to 12 of the approval), and answered A1 to A3 (section 6) as recommended. ADR-048 is accepted with them. PR A may start; PR B needs the owner's approval after PR A.

The owner chose on 2026-12-08 to take the two debt follow-ups of EP-038 together, and EP-040 and EP-041 afterwards as Batch 11, which is not started in this batch.

| Item | What | Today |
|---|---|---|
| EP-104 (P1, R2) | Refunds of a purchase paid in installments: full and partial, to a wallet, off what is owed, or both | Blocked: S05 says a refund isn't available yet (EP-038, D10); ADR-025 blocks a refund on `financedByDebtId` |
| EP-105 (P2, R2) | Partial forgiveness of a debt while repayment continues; charges on money lent | Only a full write-off exists (Batch 6, D8; EP-038, Q4); charges only on debts the user owes (EP-038, Q6) |

Controls: stop at once on any financial integrity, data loss, sync or account isolation defect; ledger entries never change, only reversals and replacements (ADR-002); no unrelated refactoring; backward compatible (ADR-018); approved reporting rules unchanged; catalog counts only, no PDF and no review page; no merge without the owner's approval. Any unresolved financial rule, allocation, architectural conflict or backup gap found during the work stops for the owner before the affected part is built.

## 1. Compatibility review (before implementation)

Each accepted ADR and decision this batch touches, and what happens to it. Nothing else changes.

| Source | Rule | Effect of Batch 10 |
|---|---|---|
| ADR-025 | "A purchase with `financedByDebtId` … a refund against it is blocked" | **Superseded** by ADR-048 for financed purchases and their paid charges and interest. |
| ADR-025 | A refund posts exactly one `REFUND` entry | Kept. A refund off what is owed posts one `REFUND` entry with `affectsBalance: false` in the purchase's wallet (no cash, no balance change), the mirror of the purchase's own entry (owner, 2026-12-08, amending ADR-048 before any code). |
| ADR-025 | A refund copies the original's `affectsBalance` and `inReports` | **Conflict, superseded for financed purchases**: the purchase has `affectsBalance: false` (ADR-021), but cash returned to a wallet is real, so a refund to a wallet counts in the balance. A refund off what is owed has no balance effect. Both always count in reports, like the purchase (ADR-021, "it always counts"), so the balance-excluded setting never hides one side of a financed purchase. |
| ADR-025 | Cap: active refunds never exceed the expense; protection of the original | Kept, against the purchase's current price. Extended: what is owed never below zero on any date (section 2). |
| ADR-025 | Refund counts in its own month; gross, refunds, net; income never changed by a refund; INV-D19 to D22 | Kept for every purchase refund. Income is never lowered by a later event in this batch (A3's return is EP-113). |
| ADR-021 | Recognition, invariant, correction | Kept. Invariant extended with refunds (section 2). Correction limit: not below principal repaid (as today) **and** not below the refunded total. Correction still moves the purchase month; a refund moves the refund month. |
| ADR-004, ADR-019 | Repayments are movements, never income or expense; overpayment offers an opposite debt | Kept. D3: an excess refund is never turned into an opposite debt; it goes to a wallet the user picks and confirms. |
| ADR-030 | Schedules never change what is owed; a repayment never rewrites past items | Kept. A refund or forgiveness off what is owed makes the schedule show "no longer matches", with the existing "Plan the rest again" that the user confirms (EP-038 PR B). Nothing is rescheduled by itself; past items and due dates never change. |
| EP-038 Q1 (charge rebate) | A charge added to what is owed is lowered by its rebate | Kept as the only way for added charges. A charge paid now is refunded to a wallet (ADR-048). |
| EP-038 Q4, Q5, Batch 6 D8 | Write-off, reopen, settlement discount; never income or expense | Kept. Forgiveness is a separate, partial entry with the same reporting (none). A write-off takes what is left after forgiveness; reopen restores only the write-off. |
| Batch 6 D6 | Interest is typed on a payment; paid interest is an expense, received interest income | Kept. A1 adds a third typed part on payments received: charges. |
| ADR-007, EP-021, EP-022 | Financial sync units; conflicts to review | New commands are ledger commands replayed by `sync-push`; each carries what was owed as the device saw it, so a change on another device sends it to review. |
| ADR-018 | Older apps never lose data | New optional fields at higher schema versions (section 7). |
| ADR-047 | Record identity and action binding | Every new form and action (Return, Forgive, Waive, Add a charge on money lent, cancel of any of them) is inside `RecordScope` and bound with `useRecordAction` / `runBound` to its purchase or debt; record-identity cases are added in PR B. |
| ADR-022, ADR-045, ADR-042 | Allocations; tags and events; photos | A financed purchase is never split (EP-038 D9). A refund follows the purchase's tags and event (EP-039). Photos may be added to a refund as today. |
| ADR-024, EP-051 | Operating savings; amount owed and holdings shown apart | Net expenses fall in the refund month; charges on money lent count as operating income when paid. Amount owed on Home, S06 and S15 reads the debt's amount owed. Net worth is not built (EP-044); nothing to change there. |
| EP-027, EP-028, EP-066 | CSV, backup, Excel | Section 7. |

**Conflicts found:** the `affectsBalance` copy (above), resolved in ADR-048. No other conflict.

## 2. EP-104: refunds of a financed purchase

**Return action (D2).** S05 offers Return on a financed purchase. The form allocates one refund total to:
- **a wallet** (cash back; ADR-025 refund with one `REFUND` entry, counted in the balance), and/or
- **off what is owed** (a refund with `againstDebtId`: one `REFUND` entry with `affectsBalance: false`, no cash, and a dated entry on the debt).

The form shows the allocation and its effects (wallet after, owed after, the purchase's net expense in the refund month) and the user confirms before submitting. One command, one idempotency key, atomic: if any part is refused, nothing is written.
- The total equals the sum of the parts; both parts are refunds of the same purchase, each traceable to it (and the debt part to its debt).
- The purchase's expense is reduced once, by the total, in the refund month.
- The debt part moves no cash (its entry does not affect the balance); the wallet part does not lower what is owed.
- A retry replays (idempotency key); a double tap is stopped by `runBound` (ADR-047).

**Limits (D3).**
- All active refunds of the purchase (both parts, earlier partial refunds included) never exceed its current price after corrections.
- The debt part never exceeds what is owed: checked on the refund's date and **on every later date** of the debt's timeline (payments, charges, rebates, corrections, earlier refunds, forgiveness, write-offs), so a backdated refund can never make what is owed negative at any point. Future-dated debt operations are not supported (as today), so the latest point is today.
- An excess over what is owed is refused with what can go off the debt; the user puts the rest in the wallet part and confirms. Nothing becomes an opposite debt and nothing is redirected by itself.
- A refund is not dated before the purchase. Amounts are integer minor units of the debt's currency; the debt part must be in that currency; the wallet part follows ADR-025 across currencies (both amounts, or one and a rate).
- While active refunds exist, the purchase cannot be voided, and a correction cannot set its price below the refunded total (or below principal repaid). Voiding a refund restores every figure (INV-D22) and is checked against the timeline as well: voiding the debt part raises what is owed again.

**Charges and interest (D4).**
- A charge paid now can be refunded to a wallet, within its amount less earlier refunds. A charge added to what is owed is lowered only by its rebate (EP-038, Q1).
- Interest a lender gives back is a refund linked to that interest transaction, to a wallet, within the interest paid less earlier refunds. Nothing is refunded by itself when the purchase is refunded or the debt lowered. While an interest transaction has active refunds, its payment cannot be voided (ADR-025 protection).
- Purchase refunds, debt reductions, charge rebates, interest refunds and price corrections stay separate records and separate lines.

**Invariant (ADR-021, extended).** Expenses recognized (price + interest and charges paid − refunds) = cash paid net of cash refunded + what is owed. Example: price 1,200, down payment 200, refund 1,200 with 1,000 off the debt and 200 to a wallet: expenses 0; cash 200 − 200 = 0; owed 0.

**Sync.** Return carries `expectedBasisMinor` (what was owed as the device saw it) and the purchase's refunded total; when a payment, correction, charge or refund from another device changed them, the server refuses it and it goes to review. Refunds over the cap from two devices: the second goes to review (ADR-025).

## 3. EP-105: partial forgiveness

- For money the user owes and money owed to the user. A dated, no-cash `forgiveness` entry on the debt: amount, date, optional reason (up to 200 characters), time recorded. What is owed falls from its date.
- **Never income or expense** (D5, Batch 6 D8). It changes what is owed, so it updates the S15 balance and status, Home's Debts card, the S06 amount owed where the debt is shown, liabilities and receivables. Net worth is not built (EP-044).
- On money lent, forgiveness lowers **principal only** (A2); unpaid charges are lowered with their own Waive (section 4).
- Not above what is owed on its date and every later date (as in section 2); not before the debt's date.
- **Cancel** marks it cancelled with the time; it is never erased and stays in the history; what is owed rises again from its date. A cancel is checked against the timeline too (it can only raise what is owed, so it is always valid, but a later write-off that took what was left is shown and kept as recorded).
- **Schedules:** forgiveness never changes items, amounts or due dates by itself. The schedule shows "no longer matches what is owed", and "Plan the rest again" spreads the new amount over the remaining dates only when the user confirms (existing rule, EP-038 PR B).
- With a settled debt (owed 0), forgiveness is not offered.

## 4. EP-105: charges on money lent (D6, A1 to A3)

- **Add a charge** (late fee and the like): raises what the other person owes, no wallet effect, **no income**. Several charges per debt. Amount and date can be corrected while unpaid; a correction never goes below what is already paid of it.
- **Payment received (A1):** the payment form has "Of which charges", prefilled with the unpaid charges (up to the amount), editable. That part is **income** in the month paid, in an income category the user picks (as received interest, Batch 6 D6), posted as one income transaction with the payment; the rest is the usual `DEBT_REPAYMENT_IN` movement, never income. Interest stays a separate typed part on top, as today. The charge part fills unpaid charges oldest first, derived on read (as installments, EP-038 D5), so each charge shows paid, partly paid or unpaid. It cannot exceed the unpaid charges. One command, one idempotency key; a retry or a second submit cannot record the income twice.
- **Waive (A2):** an unpaid charge (or part of it) can be waived: what is owed falls, no income, history kept. Cancelling an unpaid charge is a full waive. Forgiveness never touches charges.
- **Reversal (A3):** voiding a payment reverses its movement, its interest and its charge income together, as today. **Return a paid charge** (cash back later, lowering income in the month returned) is **deferred to EP-113** (owner, 2026-12-08): it needs gross income, charges returned and net income in every income figure, a reporting change of its own.
- **Full settlement and write-off:** settling in full needs principal and charges both paid, waived or written off; a write-off of what is left takes unpaid charges too, never income.
- **Payables are unchanged:** charges on debts the user owes stay as EP-038 (expense when added, rebate).

## 5. Where it shows (PR B)

- **S05 on a financed purchase**: Return (was hidden, D10), with the allocation form and confirmation. On an interest or paid-now charge transaction: Refund, to a wallet.
- **Refund detail**: "Off what is owed" with a link to the debt, or the wallet as today.
- **S15 debt detail**: the Financing card adds Refunds and Forgiven to the breakdown of what is owed; the history lists refunds, forgiveness (with cancelled ones), charges with their status and waives, with dates; actions add Forgive part (both directions) and, on money lent, Add a charge.
- **S15 payment form on money lent** with unpaid charges: "Of which charges" and its income category (A1).
- **S03**: a refund off what is owed shows as a refund row marked "Off what is owed" with no wallet amount.
- Web and Android, English and Arabic, light and dark, 200% text and font scale 1.3.

## 6. Owner answers (2026-12-08)

- **A1** Payment allocation on money lent: user split on the form, "Of which charges" prefilled with what is unpaid; charges filled oldest first, derived. As recommended.
- **A2** Forgiveness on money lent lowers principal only; charges have their own Waive. As recommended.
- **A3** A paid charge can be reversed (void the payment). The later return, lowering income in the month returned, was approved, then deferred to EP-113 the same day, as it needs an income-returns line in every income figure (owner, 2026-12-08).

## 7. Data, backup, sync and compatibility (D7)

No table, no local migration and no cloud migration: every new field is optional and lives in the record's `data`, as EP-038 PR A did. No schema change is needed; if one turns out to be, work stops for the owner.

| Record | New optional fields | Schema version when present |
|---|---|---|
| refund | `againstDebtId`, `returnGroupId` (the parts of one Return), `expectedBasisMinor` | 2 |
| debt | `refunds` (refund id, amount, date), `forgiveness` (id, amount, date, reason, recorded, cancelled), charges on money lent with `waives` and `returns` | 3 |
| debt payment | `chargeMinor`, `chargeTransactionId` (both or neither) | 2 |

- **Backup and restore (verified):** a backup copies every record whole, with its `data`, and every ledger entry and command, so the new fields and links are kept; its header lists each table's schema version, and an older app refuses a file with a newer one before reading it (`checkedHeaderFields`, ADR-018). No format change. PR A adds round-trip tests with every new record and an older-app refusal test. No gap found.
- **Sync:** fields travel in `data`; `sync-push` replays the new commands with the shared domain code; pull keeps them. Cloud tests cover replay, review and isolation.
- **CSV and Excel:** export carries refunds off what is owed and returned charges with `debt_id`, the purchase id, refund date, amount, allocation (`wallet` or `debt`) and currency. Import has no debt to apply them to: such rows are skipped and listed by line with the reason ("Applies to a debt; restore a backup to bring it back"); the import summary counts them as skipped, never as imported, and nothing partial or duplicate is written.
- **Cash part on import (owner, 2026-12-09, Option 1):** the cash part of a Return imports as an unlinked refund in the purchase's category, counted in the wallet's balance, keeping the source refund's id, amount, date, currency and note; it never takes the imported purchase's "excluded from balance" flag, posts nothing on a debt and is never income. The preview lists each such line with a notice, and sums the cash imported and the debt parts skipped per currency, saying debts and reported refunds will not match the file. No reference to the purchase or debt is kept (no field exists; no schema change). Linking it to the purchase later is refused with nothing changed (`refund:flagsDiffer`); nothing unlinks a refund (EP-063). A backup remains the full copy (ADR-048).

## 8. Decisions (approved 2026-12-08, with clarifications)

- **D1** ADR-048 accepted; supersedes only the provisions in section 1.
- **D2** One atomic Return with a wallet part and a debt part, reviewed and confirmed first.
- **D3** Debt part never above what is owed on any date; excess only to a wallet the user picks and confirms.
- **D4** Interest given back is a refund of the interest transaction, to a wallet, within interest paid.
- **D5** Forgiveness in both directions, never income or expense, with cancel and full history; schedules change only on the user's confirmation.
- **D6** Charges on money lent: income when paid, by A1 to A3.
- **D7** Section 7.
- **D8** PR A (core: contracts, domain, application, both adapters, `sync-push`, backup, CSV and Excel, automated integrity tests), then PR B (web and Android screens, workflows, navigation, end-to-end). A stop after each; no merge without the owner's approval.
- **D9** Targeted tests while building. PR A passes every financial domain, persistence, integration and regression suite before its merge is asked for. Before Batch 10 is accepted: the full web E2E run in three browsers and the full Maestro suite, and an iOS assessment (no native or platform-specific code is planned; iOS is not built or tested, EP-086).

## 9. Tests

Checked on stored records, ledger entries, debt histories and report results, not only on screens.

- **Domain (PR A):** full and partial purchase refunds; to a wallet, off what is owed, and both in one Return; several refunds on one purchase; above the price or above what is owed (refused, nothing written); after partial and full settlement; backdated refunds against later payments, charges, rebates, corrections and forgiveness (no negative owed on any date); refunds of paid-now charges and of interest, within what was paid; correction and void blocked by refunds; voiding each part; forgiveness both directions, cancel, backdated, with a write-off after; charges on money lent: several, partly paid, paid with principal in one payment, corrected, waived, cancelled, reversed by a voided payment, settled in full, written off; principal never income; charge income once only; the ADR-021 invariant as a property test across random sequences of all commands; reports across months (refund month, charge-paid month, purchase month for corrections), net expenses, income, operating savings, budgets; SAR, KWD and JPY rounding; currency mismatch refused; duplicate commands replay.
- **Application:** each use case's happy path, validation and retry; S15, S05, S03, Home and statistics loaders; offline (no network used); backup round trip with every new record and older-app refusal; CSV and Excel export, and import skipping with the reported reason.
- **Adapters:** SQLite and IndexedDB conformance; atomic Return (a forced failure in the second part leaves nothing).
- **Cloud (local stack):** `sync-push` replays every new command; Return or forgiveness against a payment from a second device goes to review; refunds over the cap from two devices: second to review; no duplicate entries after retries; a second account cannot read or write any of it (RLS, isolation).
- **Regression:** the full unit suites; existing debt, refund, installment, split and report tests unchanged.
- **E2E (PR B):** web specs in three browsers and Maestro flows, English and Arabic: Return to a wallet, off what is owed and both; forgiveness and cancel; a charge on money lent paid with income, waived, and reversed; record-identity cases for every new action (ADR-047), with stored data checked; axe, 200% text, font scale 1.3; screenshots for the owner's approval of the look; then the full suites once.

## 10. Commands

`pnpm format:check`; `pnpm turbo run typecheck lint test`; the data-access conformance suites; `supabase start` and the sync and RLS tests on the local stack (restart it after adding files `sync-push` imports); PR B: `pnpm --filter web build`, the affected Playwright specs in three browsers, `pnpm run android:release` and the affected Maestro flows, then the full suites once. Catalog: `node scripts/build-catalog.mjs` (counts only).

## 11. Risks

- Financial: what is owed, expense and income figures change. The invariant and the timeline check run after every step in the tests; any failure stops work for the owner.
- Sync: new reasons for review, covered by the cloud tests.
- Older apps: they show a debt's amount owed too high until updated (the EP-038 limitation); balances stay right; their reports show the incomplete notice.
