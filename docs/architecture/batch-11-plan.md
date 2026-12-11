# Batch 11 plan: EP-040, EP-058, EP-041 and EP-113 (revision 1, 2026-12-11)

- Revision 1 (2026-12-11): D1 to D14, for the owner's approval. No code before approval.

On 2026-12-08 the owner set Batch 11 as EP-040 and EP-041. On 2026-12-11 the owner added EP-058 (the Family Spending dashboard, which needs EP-040) and EP-113 (returning a paid charge on money lent, deferred from Batch 10 as A3).

| Item | What | Today |
|---|---|---|
| EP-040 (P1, R2) | Family members, who a transaction is for (percentage or amount shares), member budgets, spending by person in an event | `record_links` already holds `attributedTo` with `shareBp` or `shareMinor` (EP-036), and `shareSetStatus` checks a set; there are no screens. S14 people have a Family group; S04 has "With" (`withPerson`, no share) |
| EP-058 (P2, R2) | S22 Family Spending dashboard | Reserved in the screen inventory; not built |
| EP-041 (P1, R2) | Bank details on a wallet, debit and credit cards, credit limit, statement and due dates, statement view | Bank and credit wallets exist (ADR-026); `paidWith` → `paymentInstrument` is in the link registry; ADR-032 is still proposed |
| EP-113 (P2, R2) | Return a paid charge on money lent: cash back, lowering income in the month returned | Only a reversal by voiding the payment (Batch 10, A3) |

Controls (as in Batch 10): stop at once on any financial integrity, data loss, sync or account isolation defect; ledger entries never change (ADR-002); no unrelated refactoring; backward compatible (ADR-018); approved reporting rules unchanged except the one EP-113 change named in ADR-049; catalog counts only, with no PDF and no review page; no merge without the owner's approval. Any unresolved rule found during the work stops for the owner before that part is built.

## 1. Compatibility review

| Source | Rule | Effect of Batch 11 |
|---|---|---|
| ADR-028 (accepted) | One `people` entity; shares in `record_links`; percentage shares total 10000; amount shares add up exactly; amount change marks a set "needs review" with "Unallocated" in reports; refunds net by the original's shares; member budgets never join "total budgeted" | **Built as written.** "Needs review" is worked out when read (`shareSetStatus`), never stored. |
| ADR-006 | Budgets are category budgets | Superseded in part by ADR-028 for member budgets, which are kept in a table of their own (section 2.4), so S08's "total budgeted" stays the same by construction. |
| ADR-020, ADR-036 (EP-036) | Metadata edits post nothing; links have derived ids | Attribution is metadata: saving it adds no ledger entry and no `record_revisions` row (links have no revisions, as tags and events). A record shows Edited after a later change, as with tags. |
| Batch 6 D5 | `withPerson` is who a transaction was **with**, with no share | Kept unchanged. "For" (`attributedTo`) is a separate field. The S19 People filter keeps meaning "with". |
| ADR-022, EP-048 | Split across categories | Attribution covers the whole payment, not each line (D5). A category filter and a person filter together count the matching lines times the person's share. |
| ADR-025, ADR-048 | Refunds | A linked refund follows its original's shares (ADR-028). An unlinked refund is not attributed. A part of a Return taken off what is owed follows the purchase's shares, like the purchase. |
| ADR-045 (EP-039 D9) | Spending by participant waits for EP-040 | S29 gains "By person" from the shares of its transactions (D9). |
| INV-D6, INV-D7 | One count in total; shares total exactly 100% | S22 rows plus "Not attributed" plus "Unallocated" equal total spending, exactly (section 3). |
| ADR-032 (proposed) | Card metadata; never full numbers; credit limit never a balance; billing dates from stored days | **To be accepted (D10)** with its two open questions answered: due-date reminder yes, off by default; an expired card shows "Expired" and can still be chosen. |
| ADR-024, ADR-026, EP-051 | Available cash, holdings, amount owed | Unchanged. A credit limit is shown only on the card and S07; "Remaining limit" is never in any total. |
| ADR-043, EP-033 | Local reminders; notifications never show an amount | A card's due-date reminder uses the same engine. |
| ADR-025 ("income never changes") and ADR-048 (A3 deferred) | Refunds never lower income | **Superseded in part by ADR-049 (proposed)**, for returns of a paid charge on money lent only. No other income figure changes. |
| ADR-047 | Record identity and action binding | Every new action (attribution save, member budget, card, statement, charge return) is bound to its record, with record-identity cases on web. |
| ADR-018 | Older apps never lose data or count wrongly | New tables are unknown to older apps, so they cannot count a member budget as a category budget. A charge return is a refund at a newer schema version, which older reports leave out and count as incomplete (EP-049); its unknown entry type still counts in balances. |
| ADR-007, EP-021, EP-022 | Sync units; conflicts to review | Links already sync (settings class). The two new tables sync as settings records. A charge return is a ledger command replayed by `sync-push`. |

**Conflicts found:** a member budget stored in `budgets` would be counted in "total budgeted" by the app as it is today, which does not check a budget's schema version. Resolved by a table of its own (D6). There is no other conflict.

## 2. EP-040: family members and attribution

### 2.1 Family members (D2)
- A family member is a person in the **Family** group on S14 (Batch 6, D4). No new field: today's group already says it. S14 adds a "Family" filter chip, and S04's "For" picker lists Family first, then everyone else.
- There is no automatic "Me". The user may add themselves as a person. A transaction with no "For" is **Not attributed**, shown as its own row (D3).

### 2.2 Attribution on a transaction (D4, D5)
- **"For"** on S04 (under More details): one person at 100% in one tap, or "Split between people", which opens lines of person plus share. The share is either percentages (they total exactly 100%) or amounts (they add up exactly to the amount); a set uses one type (ADR-028).
- Allowed on **expenses** (split expenses and debt interest included). Not on income, transfers, movements or refunds in this batch. A refund follows its original's shares. A financed purchase may be attributed; its charges and interest follow it only if the user sets them.
- Saving stores `attributedTo` links with `shareBp` or `shareMinor`. Posts nothing. The ids are derived, so a retry changes nothing. Removing a person deletes the link (tombstone).
- A percentage set is converted to amounts when read, by the largest-remainder method in person order (ADR-028). An amount set that no longer adds up after an amount change (the edit still saves) is **Needs review**: S05 says so, the difference shows as **Unallocated**, and nothing is rescaled.
- The amount-change check uses the transaction's amount in its currency. A refund in another currency nets by applied amount × share, by the same rounding.

### 2.3 Where it shows
- S05: a "For" row (names and shares) and Needs review with a link to edit.
- S03: a "For" mark on rows; S19 gains a **For** filter (people). With it, a row shows the person's part beside the full amount ("x of y for this person"), as a category filter does for splits (EP-048, D9). Day totals stay full (as EP-048, D9).
- S10 with a For filter counts only the person's share, as with a category filter.
- S14 person detail: "Spent for this person" this month, linking to S03 filtered.
- S29 (D9): "By person": the event's spending split by the shares of its transactions, with Not attributed. Rows add up to the event's net spending.
- CSV and Excel (D8): a `for` column (`Name 60%; Name 40%` or `Name 120.00; Name 80.00`). Import reads it back and creates missing people by name, as tags (EP-039, D7); a set that does not add up is imported without attribution and listed by line.

### 2.4 Member budgets (D6)
- A new synced table, `member_budgets`: person, name, currency, monthly limit, optional categories (empty means all expenses), archived. Calendar months, no rollover (ADR-006).
- Spent = the person's share of expenses in the month and currency (and categories, subcategories included), net of refunds by shares. Statuses use the existing on-track, approaching and exceeded thresholds (Batch 4, D4).
- Shown on S08 in a separate **Member budgets** section below the category budgets, never in "total budgeted" or "left to spend". Added and edited from S08 (a "For a person" choice when adding a budget) and from S14 person detail.

## 3. EP-058: S22 Family Spending dashboard

- **Entry:** More (after People) and a Home link "Spending by person" that shows once any attribution exists. The route is `/more/family` on web and `more/family` on Android. "Preferred dashboard" (EP-053) stays out (D11).
- **Controls:** period and currency, as on Home.
- **Content:** total spending (net of refunds), then a row per person with attributed spending, with Family first, then others, sorted by amount: amount, share of the total and a bar. Then **Not attributed** and, when any exists, **Unallocated** (amount sets that need review). A line states: "Rows add up to total spending; a shared expense is divided, never counted twice."
- **Per person** (expandable): top categories, member budget progress when one exists, the month-by-month trend for the last 6 months (drawn as SVG bars, as S10).
- **Drill-down:** each row opens S03 with the For filter, period and currency; Not attributed opens S03 with "For: none".
- **Reconciliation (Done when):** for the same filters, person rows plus Not attributed plus Unallocated equal the S03 and S10 expense total, exactly; each person's row equals S03 under the For filter.
- On the dashboard framework (EP-050) with a widget registry entry for each card. Web and Android, English and Arabic, light and dark, 200% text and font scale 1.3.

## 4. EP-041: bank details and cards (ADR-032)

### 4.1 Bank details on a wallet (D12)
- New optional wallet fields, added with no schema version change (as `isRestricted`, Batch 3, D1): `bankName` (up to 60 characters) and `accountLast4` (exactly 4 digits). The account type is the wallet type. Set on the S07 edit form for bank and credit wallets.

### 4.2 Cards (new table `payment_cards`)
- Fields: wallet, kind (`debit` on a bank or `other` wallet; `credit` on a credit wallet), nickname, network (Visa, Mastercard, Mada, American Express or Other), last four digits, expiry month and year (optional), archived.
- Credit only: credit limit (minor units, in the wallet's currency), statement day (1 to 31), payment due day (1 to 31), due reminder (off by default).
- **At most one active credit card per credit wallet** (its terms). There may be several debit cards per wallet.
- **Never stored** (ADR-032): a full card or account number, CVV, PIN, credentials or IBAN. Every text field on the card and wallet forms rejects a run of 9 or more digits (spaces and dashes ignored) and anything shaped like an IBAN. The last four digits must be exactly 4 digits.
- A card adds no balance and posts nothing. Archiving hides it from S04, and its labels stay.

### 4.3 On transactions
- S04: a **Card** choice appears when the chosen wallet has active cards (with "No card" as the default). It is stored as a `paidWith` link (metadata, posts nothing). An expired card shows "Expired" in the picker and can still be chosen (D10).
- S05 shows the card. On S03, a card mark and an S19 **Card** filter.

### 4.4 Credit card statement (S07 on a credit wallet with terms)
- **Cycle:** from the day after the previous statement date to the next statement date. A missing day falls on the month's last day (ADR-016). The due date is the next due day after the statement date.
- **Card panel:** limit, amount owed (the wallet's existing figure), **remaining limit = limit − amount owed** (only here), the current cycle's spending, payments and refunds, the last statement's closing figure and due date. Each opens S03 filtered by wallet and the cycle's dates, and the totals match S03 (Done when).
- It is labelled "Worked out from your entries; not from your bank." No statement record is stored.
- **Due reminder (D10):** the debt choices (on the day, 1, 2, 3 or 7 days before), with no amount, through the ADR-043 engine on Android and web.

## 5. EP-113: return a paid charge on money lent (ADR-049, proposed)

- **Action:** S15, on a charge on money lent that is paid or partly paid: **Return**. Fields: amount (at most what was paid of the charge less earlier returns), wallet (in the debt's currency, active), date (not before the payment that paid it, not in the future) and note.
- **Record:** a refund record of a new kind, `returnsIncome: true`, linked to the debt and the charge (`againstDebtId`, `chargeId`) at refund schema version 3. It posts one new entry type, `INCOME_RETURN`: cash leaves the wallet. Its category is the charge income's category (the latest payment's when payments used different ones; the user may change it among income categories).
- **What is owed does not change**: the charge stays paid, showing "Returned x".
- **Reporting (ADR-049):** the return lowers **income** in the month it is dated, never expenses. Wherever income shows (Home balance card, S03 day totals, S10 totals, rankings and trend, operating savings, Statistics, S29 where relevant), **Gross income, Returned and Net income** show apart only when a return exists in the period, as Gross, Refunds and Net do for expenses (EP-063). A category's net income may go below zero; S10 then shows its amount with no share, as it does for refunds. The cash-flow class is operating.
- **Limits and protection:** returns never exceed what was paid of the charge; a payment whose charge part has active returns cannot be voided until they are voided (as interest refunds, Batch 10, D4). Voiding a return restores every figure.
- **Sync:** a `debt.returnCharge` command, replayed by `sync-push`, carries the charge's paid-and-returned amounts as the device saw them; a change from another device sends it to review.
- **CSV and Excel:** exported as rows of type `income_return` with `debt_id`. Import skips them by line with the reason, as the debt parts of a Return (Batch 10, D7). A backup keeps them whole.
- Older apps: they leave a version 3 refund out of reports and count it as incomplete (EP-049); their balances stay right through the unknown entry type (ADR-018).

## 6. Data, backup, sync and compatibility

| Change | Where |
|---|---|
| `member_budgets`, `payment_cards` | SQLite migration 20, IndexedDB version 20, cloud migration `…_member_budgets_cards.sql` with RLS (without the copied one-active-row index, EP-100), added to `ep_sync_table` and `pull_changes`; the schema guard test lists them |
| Wallet `bankName`, `accountLast4` | Optional, no version change; carried by older apps (ADR-018) |
| Refund `returnsIncome`, `chargeId` | Refund schema version 3; new entry type `INCOME_RETURN` |
| Debt record | No change: what was returned of a charge is derived from the refund records that name it |
| `attributedTo`, `paidWith` links | No change: `record_links` already syncs and stores both share fields |

- **Backup format 8** with the two tables; formats 1 to 7 restore with none. An older app refuses format 8 (ADR-018).
- **Account isolation:** the cloud tests cover both tables (RLS, `purge_owner`, a second account) and the new command.
- **Card data and privacy:** card fields sync as metadata once sync is on (ADR-032), within the ADR-008 review, which already lists them.

## 7. PRs (D13)

1. **PR A: core for EP-040, EP-058 and EP-041.** Contracts, domain (shares, member budget spending, person totals, statement cycles, digit-run guard), application (use cases, loaders), both adapters with migration 20, cloud migration, `sync-push`, backup format 8, CSV and Excel, and tests. A stop for the owner's review.
2. **PR B: screens for EP-040, EP-058 and EP-041** on web and Android, with E2E, screenshots for the look gate (R14), axe, 200% text and font scale 1.3. A stop.
3. **PR C: EP-113**, core and screens together, last: it is the one change to an approved reporting rule, so it stays apart and can wait without holding the rest. A stop.

No merge without the owner's approval. Per the batching rule, the full web E2E run in three browsers and the full Maestro suite run once, before Batch 11 is accepted, and there is one hands-on test by the owner.

## 8. Decisions for the owner

- **D1** Batch 11 holds EP-040, EP-058, EP-041 and EP-113, in the three PRs of section 7.
- **D2** A family member is a person in the Family group; no new field, and no automatic "Me".
- **D3** A transaction with no "For" is "Not attributed", shown as its own row on S22, S29 and S10.
- **D4** "For" is separate from "With" (`withPerson` stays as it is).
- **D5** Attribution on expenses only (split and interest included), for the whole payment, not per line; refunds follow the original's shares.
- **D6** Member budgets in their own `member_budgets` table, shown on S08 apart from category budgets and never in "total budgeted".
- **D7** Amount sets that no longer add up show Needs review and Unallocated, are never rescaled, and the edit still saves (ADR-028).
- **D8** CSV and Excel gain a `for` column; import creates missing people by name.
- **D9** S29 gains "By person" from attributions; an event's participant list stays out.
- **D10** ADR-032 accepted, with: a due-date reminder (off by default) and "Expired" shown on an expired card without blocking it.
- **D11** S22 is reached from More and Home; "preferred dashboard" stays out.
- **D12** Bank name and last four digits are optional wallet fields; at most one active credit card per credit wallet; text fields reject 9 or more digits in a row and IBAN shapes.
- **D13** Three PRs: core (A), screens (B), EP-113 (C), with a stop after each.
- **D14** ADR-049 (return of a paid charge lowers income in the month returned; gross, returned and net income shown apart when a return exists) is accepted with PR C. Until then it stays proposed and PR C does not start.

## 9. Tests

Checked on stored records, links, ledger entries and report results, not only on screens.

- **Domain:** share sets (percentages, amounts, mixed, unbalanced, after an amount change, largest remainder in SAR, KWD and JPY); person totals plus Not attributed plus Unallocated equal total spending as a property test over random transactions, splits, refunds and attributions; member budget spending with subcategories and refunds; statement cycles across short months, day 29 to 31, a year end and leap years; the digit-run and IBAN guard; EP-113 limits, protection, void and income figures across months; the ADR-021 and Batch 10 invariants unchanged.
- **Application:** each use case (happy path, validation, retry and offline); S22, S08, S14, S29, S07 and S03 loaders; reconciliation of S22 against S03 and S10 for the same filters; backup round trip (format 8) and refusal by an older app; CSV and Excel round trip of `for`; import skipping of `income_return` rows.
- **Adapters:** SQLite and IndexedDB conformance, migration 20 on a database with data, and no change to any existing row.
- **Cloud (local stack):** both tables and the new command sync, replay and go to review; RLS and isolation for a second account; the index guard.
- **Regression:** full unit suites; existing budget, refund, split, debt, event and report tests unchanged; "total budgeted" unchanged with member budgets present.
- **E2E (PR B, PR C):** web specs in three browsers and Maestro flows, English and Arabic: attributing (single, percentages, amounts, needs review), member budget, S22 reconciliation with S03, S29 by person, a card on S04 and the statement panel against S03, a rejected full number, a charge return and the income lines; record-identity cases (ADR-047); axe, 200% text, font scale 1.3; screenshots for the look gate; then the full suites once.

## 10. Commands

`pnpm format:check`; `pnpm turbo run typecheck lint test`; the data-access conformance suites; `supabase start` and the sync and RLS tests on the local stack (restart the edge runtime after `sync-push` changes); PR B and PR C: `pnpm turbo run build --filter=@expense-planner/web`, the affected Playwright specs in three browsers, `pnpm run android:release` and the affected Maestro flows; at the end, the full web E2E run and the full Maestro suite once. Catalog: `node scripts/build-catalog.mjs` (counts only).

## 11. Risks

- **Reconciliation:** a rounding error in shares would let S22 disagree with S03. Largest remainder is exact by construction; the property test guards it.
- **Privacy:** card fields are new personal data. Only non-sensitive metadata, a guard against full numbers, and the ADR-008 review.
- **Reporting change (EP-113):** every income figure changes shape when a return exists. It is isolated in PR C, and every income figure is reconciled across Home, S03, S10 and Statistics in tests.
- **Size:** four items. Each PR stops for review; PR C can be held without affecting A and B.
- **Older apps:** covered by separate tables and the refund schema version (section 1).
