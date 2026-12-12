# Batch 11 plan: EP-040, EP-058, EP-041 and EP-113 (revision 4, 2026-12-12)

- Revision 1 (2026-12-11): D1 to D14.
- Revision 2 (2026-12-11): the owner approved the direction and the three PRs in principle, with clarifications and amendments for each item and execution controls. This revision applies them (marked **amended** below), answers each EP-113 return scenario (section 5.1) and lists what is still open (section 8). No code before the owner explicitly approves this revision and D1 to D14.
- Revision 3 (2026-12-11): the owner approved revision 2 in principle and answered O1 (a multi-select filter labelled Wallets), O2 (payment due deducts eligible payments and credits, refunds included, with five conditions, section 4.4) and the move of credit terms to the credit wallet (ADR-032). ADR-049's direction is approved; its final approval waits for the owner's review of R1 to R14, which must keep income returns, expense refunds and debt principal repayments apart (section 5). PR A starts only on the owner's explicit go-ahead; PR C only after ADR-049 and R1 to R14 are explicitly approved.
- Revision 4 (2026-12-12): the owner approved revision 2 and D1 to D13 with safeguards for D2, D7 and D8 and amendments to R5, R9, R12 and R14 (2026-12-11), and authorized PR A. Testing for D2 showed that apps before Batch 11 refuse a person or wallet record carrying a field they do not know: they hold the whole record, stop receiving changes to it, and send their own edits of it to review. The owner chose option A (2026-12-12): the new fields live in two records of their own, `wallet_details` and `household`, and wallet and person records keep their shape. Option C, forward-compatible sync of unknown fields and records for future versions, is EP-114, not part of Batch 11.

On 2026-12-08 the owner set Batch 11 as EP-040 and EP-041. On 2026-12-11 the owner added EP-058 (the Family Spending dashboard, which needs EP-040) and EP-113 (returning a paid charge on money lent, deferred from Batch 10 as A3).

| Item | What | Today |
|---|---|---|
| EP-040 (P1, R2) | Family members, who an expense is for (percentage or amount shares), member budgets, spending by person in an event | `record_links` already holds `attributedTo` with `shareBp` or `shareMinor` (EP-036), and `shareSetStatus` checks a set; there are no screens. S14 people have a Family group; S04 has "With" (`withPerson`, no share) |
| EP-058 (P2, R2) | S22 Family Spending dashboard | Reserved in the screen inventory; not built |
| EP-041 (P1, R2) | Bank details, debit and credit cards, credit terms and statement figures | Bank and credit wallets exist (ADR-026); `paidWith` → `paymentInstrument` is in the link registry; ADR-032 is still proposed |
| EP-113 (P2, R2) | Return a paid charge on money lent: cash back, lowering income in the month returned | Only a reversal by voiding the payment (Batch 10, A3) |

Controls (owner, 2026-12-11): PR A, PR B and PR C stay separate, with a stop for the owner's review and approval after each; backward compatibility, migration safety and offline and cloud sync integrity; financial reconciliation, regression and cross-platform tests; no unrelated changes; no automatic merge. As in Batch 10: stop at once on any financial integrity, data loss, sync or account isolation defect; ledger entries never change (ADR-002); approved reporting rules unchanged except the one EP-113 change in ADR-049; catalog counts only, with no PDF and no review page. Any unresolved rule found during the work stops for the owner before that part is built.

## 1. Compatibility review

| Source | Rule | Effect of Batch 11 |
|---|---|---|
| ADR-028 (accepted) | One `people` entity; shares in `record_links`; percentage shares total 10000; amount shares add up exactly; amount change marks a set "needs review" with "Unallocated" in reports; refunds net by the original's shares; member budgets never join "total budgeted" | **Built as written.** "Needs review" is worked out when read (`shareSetStatus`), never stored. An optional "This is me" mark on a person (section 2.1) is one more contextual role, which ADR-028 allows. |
| ADR-006 | Budgets are category budgets | Superseded in part by ADR-028 for member budgets, which are kept in a table of their own (section 2.4), so S08's "total budgeted" stays the same by construction. |
| ADR-020, ADR-036 (EP-036) | Metadata edits post nothing; links have derived ids | Attribution and card labels are metadata: saving adds no ledger entry and no `record_revisions` row (links have no revisions, as tags and events). A record shows Edited after a later change, as with tags. |
| Batch 6 D4, D5 | One group per person; `withPerson` is who a transaction was **with**, with no share | Kept unchanged. "For" (`attributedTo`) is a separate field, and the S19 People filter keeps meaning "with". "This is me" is a flag, not a group. |
| AGENTS.md non-goals | No shared family ledgers | Family members are people records only: they have no app accounts, sign-in or access (owner, 2026-12-11). |
| ADR-002 (reporting rule), ADR-022, ADR-025, ADR-048 | Which entries count in reports; splits; refunds | "Eligible spending" is exactly what S03 and S10 count as expenses for the same filters: in reports, balance-excluded entries per the setting, net of refunds. Attribution covers the whole payment; refunds follow the original's shares; a Return's part taken off what is owed follows the purchase. |
| ADR-045 (EP-039 D9) | Spending by participant waits for EP-040 | S29 gains "By person" from the shares of its transactions (D9). |
| INV-D6, INV-D7 | One count in total; shares total exactly 100% | S22 rows plus "Not attributed" plus "Unallocated" equal eligible spending, exactly (section 3). |
| ADR-032 (proposed) | Card metadata; never full numbers; limit never a balance; "credit card terms in a linked record" | **Amended before acceptance (D10, D12):** a credit wallet may hold several cards, so its terms (limit, statement day, due day) belong to the account, in the credit wallet's details record (option A, 2026-12-12), not to one card. Its open questions are answered: a due-date reminder, off by default; an expired card stays on its records and warns when chosen for a new one. |
| ADR-024, ADR-026, EP-051 | Available cash, holdings, amount owed | Unchanged. "Available credit" is shown only on S07's card panel and never in any total; it is never available cash. |
| ADR-043, EP-033 | Local reminders; notifications never show an amount | A credit wallet's due-date reminder uses the same engine. |
| ADR-025 INV-D21 ("no refund ever changes income") and ADR-048 (A3 deferred) | Refunds never lower income | **Superseded in part by ADR-049 (proposed)**, for returns of a paid charge on money lent only. No other income rule changes. |
| ADR-047 | Record identity and action binding | Every new action (attribution, member budget, card, credit terms, charge return and its void) is bound to its record, with record-identity cases on web. |
| ADR-018 | Older apps never lose data or count wrongly | New tables are unknown to older apps, so they cannot count a member budget as a category budget. New optional wallet and person fields are carried over by older apps. A charge return is a refund at a newer schema version, which older reports leave out and count as incomplete (EP-049); its unknown entry type still counts in balances. |
| ADR-007, EP-021, EP-022 | Sync units; conflicts to review | Links already sync (settings class). The new tables and fields sync as settings records. A charge return is a ledger command replayed by `sync-push`. |

**Conflicts found:**
1. A member budget stored in `budgets` would be counted in "total budgeted" by the app as it is today, which does not check a budget's schema version. Resolved by a table of its own (D6).
2. ADR-032's text puts credit terms on a card record. With several cards per wallet (owner, 2026-12-11) that would give one account several limits. ADR-032 is only proposed, so its text is amended before acceptance (D10). No accepted ADR changes for this.
3. ADR-025 INV-D21 (accepted) is superseded in part by ADR-049 (proposed), as the owner directed for EP-113 (D14).

There is no other conflict.

## 2. EP-040: family members and attribution

### 2.1 Family members (D2, amended)
- A family member is a person in the **Family** group on S14 (Batch 6, D4). S14 adds a "Family" filter chip, and S04's "For" picker lists Family first, then everyone else.
- **This is me (amended):** the user may mark one person as themselves ("This is me" on the person form). Nothing is created by itself. At most one live person carries the mark; setting it on another person moves it, after a confirmation. It is stored in the profile's **household** record (`selfPersonId`), one per profile with an id derived from the profile's, so person records keep their shape and older apps keep editing them (option A, 2026-12-12). It only labels the person ("Me") and puts them first in pickers and on S22.
- **No accounts (amended):** family members are people records only; they never get an app account, a sign-in or access to the data (AGENTS.md non-goal: no shared family ledgers).
- **Archived members (amended):** archiving a person hides them from pickers for new records. Their links, shares and member budgets stay. S22, S29, S03 and S05 keep showing them by name, marked "Archived", for any period where they have spending; restoring brings them back to pickers.

### 2.2 Attribution on an expense (D4, D5)
- **"For"** on S04 (under More details): one person at 100% in one tap, or "Split between people", which opens lines of a person and a share. A set uses either percentages (they total exactly 100%) or amounts (they add up exactly to the amount), never both (ADR-028), with one line per person and no other limit.
- "For" is independent of "With": either, both or neither may be set, and they may name different people.
- Allowed on **expenses**, including split expenses, debt interest and financed purchases. Not on income, transfers, movements or refunds in this batch. A refund follows its original's shares. The charges and interest of a financed purchase follow it only if the user sets them.
- Saving stores `attributedTo` links with `shareBp` or `shareMinor`. It posts nothing. The ids are derived, so a retry changes nothing. Removing a person deletes the link (tombstone).
- A percentage set is converted to amounts when read, by the largest-remainder method in person order (ADR-028). An amount set that no longer adds up after an amount change (the edit still saves) is **Needs review**: S05 says so, the difference shows as **Unallocated**, and nothing is rescaled.
- A refund in another currency nets by its applied amount × share, by the same rounding.

### 2.3 Where it shows
- S05: a "For" row (names and shares) and Needs review with a link to edit.
- S03: a "For" mark on rows; S19 gains a **For** filter (people, and "Not attributed"). With it, a row shows the person's part beside the full amount, as a category filter does for splits (EP-048, D9). Day totals stay full (EP-048, D9).
- S10 with a For filter counts only the person's share, as with a category filter.
- S14 person detail: "Spent for this person" this month, linking to S03 filtered.
- S29 (D9): "By person": the event's spending split by its transactions' shares, with Not attributed. Rows add up to the event's net spending.
- CSV and Excel (D8): a `for` column (`Name 60%; Name 40%` or `Name 120.00; Name 80.00`). Import reads it back and creates missing people by name, as tags (EP-039, D7). A set that does not add up is imported without attribution and listed by line.

### 2.4 Member budgets (D6)
- A new synced table, `member_budgets`: person, name, currency, monthly limit, optional categories (empty means all expenses), archived. Calendar months, no rollover (ADR-006).
- Spent = the person's share of eligible expenses in the month and currency (and categories, subcategories included), net of refunds by shares. A shared expense counts in each member's budget by that member's share only, so across members it counts once in total. Statuses use the existing on-track, approaching and exceeded thresholds (Batch 4, D4).
- Shown on S08 in a separate **Member budgets** section below the category budgets, never in "total budgeted" or "left to spend". Category budgets are unchanged: an expense counts in its category budget in full and in its members' budgets by share; these are separate views of the same spending, never added together (ADR-028). Added and edited from S08 ("For a person" when adding a budget) and from S14 person detail.

## 3. EP-058: S22 Family Spending dashboard (amended)

- **Entry:** More (after People) and a Home link "Spending by person" that shows once any attribution exists. The route is `/more/family` on web and `more/family` on Android. "Preferred dashboard" (EP-053) stays out (D11).
- **Filters (amended):** period, currency (no conversion, as everywhere), **family member** (one or more), **category** (main categories include their subcategories; a split counts its matching lines) and **Wallets** (one or more; O1, approved: labelled Wallets, not Portfolio, to keep the word free for investment portfolios, EP-043). Every filter carries into the S03 drill-down.
- **Eligible spending:** the expenses S03 and S10 count for the same filters, net of refunds (section 1).
- **Content:** eligible spending, then a row per person with attributed spending: Me first when marked, then Family, then others, each sorted by amount, with amount, share of the total and a bar. Then **Not attributed** and, when any exists, **Unallocated** (amount sets that need review). A line states: "Rows add up to total spending; a shared expense is divided, never counted twice."
- **Budget figures (amended):** where a person has a member budget for the chosen month and currency, the row shows **Budget, Spent, Left** (or "Over by") and **Used %**, from the S08 calculation; where none applies, nothing is shown. They show only for a single calendar month, as budgets are monthly (ADR-006); over a longer period the row shows Spent only. With a category filter, budget figures show only when the filter matches the budget's own categories, so a figure never mixes two scopes.
- **Per person** (expandable): top categories, and the month-by-month trend for the last 6 months (drawn as SVG bars, as S10).
- **Archived members (amended):** shown with their spending for the period, marked Archived (section 2.1).
- **Drill-down:** each row opens S03 with the For filter and the dashboard's filters; Not attributed opens S03 with "For: Not attributed".
- **Reconciliation (Done when):** for the same filters, person rows plus Not attributed plus Unallocated equal eligible spending, exactly, and each person's row equals S03 under the For filter. Tested as a property over random data and on screens.
- On the dashboard framework (EP-050), with a widget registry entry for each card. Web and Android, English and Arabic, light and dark, 200% text and font scale 1.3.

## 4. EP-041: banks and cards (ADR-032, amended)

### 4.1 Bank details and credit terms on a wallet (D12, amended)
- A **wallet details** record (`wallet_details`, option A, 2026-12-12), at most one per wallet (its id is derived from the wallet's, and a unique index enforces it), so wallet records keep their shape and older apps keep editing them: `bankName` (up to 60 characters) and `accountLast4` (exactly 4 digits). It follows its wallet: kept while the wallet is archived or deleted, and refused on the server when its wallet is missing.
- **Credit terms (amended):** on a credit wallet, optional `creditLimitMinor` (in the wallet's currency), `statementDay` (1 to 31), `paymentDueDay` (1 to 31) and the due reminder (off by default). They belong to the account, so a wallet with several cards has one limit and one cycle. Set on the S07 edit form. They live on the wallet details record and are cleared, in the same write, when the wallet's type changes away from credit; when an older app changes the type, they are not used while the wallet is not a credit wallet.

### 4.2 Cards (new table `payment_cards`; amended: several per wallet)
- Fields: wallet, kind (`debit` on a bank or `other` wallet; `credit` on a credit wallet), nickname, network (Visa, Mastercard, Mada, American Express or Other), last four digits, expiry month and year (optional), archived.
- **Several cards per wallet** of either kind (owner, 2026-12-11), such as a main and a supplementary card.
- **No balance and no transactions of its own (amended):** a card is only a label on its wallet's transactions (a `paidWith` link). Adding, using, editing or archiving a card posts nothing, adds no balance, and never creates or copies a transaction. Wallet balances and every total are unchanged by cards (tested).
- **Never stored** (ADR-032): a full card or account number, CVV, PIN, credentials or IBAN. Every text field on the card and wallet forms rejects a run of 9 or more digits (spaces and dashes ignored) and anything shaped like an IBAN. The last four digits must be exactly 4 digits.
- Archiving hides a card from S04 and keeps its labels.

### 4.3 On transactions (amended: expired cards)
- S04: a **Card** choice appears when the chosen wallet has active cards (with "No card" as the default). It is stored as a `paidWith` link.
- **Expired cards (amended):** a card past its expiry month stays on every record that names it, on S05, S03 and in its filter. When it is chosen for a new transaction, or newly set on an existing one, S04 shows a warning ("This card expired in 05/2026") and the save still goes ahead. Records that already name it show no warning.
- S05 shows the card. S03 shows a card mark, and S19 gains a **Card** filter.

### 4.4 Credit figures on S07 (amended: five figures defined)
For a credit wallet with terms, a card panel shows each figure under its own label:

| Figure | Definition |
|---|---|
| **Credit limit** | The stored limit. |
| **Outstanding balance** | Today's amount owed: the wallet's existing "Amount owed" (ADR-026). |
| **Available credit** | Limit − outstanding balance; when the balance is above the limit, "Over limit by x" instead. Never in any total; never available cash (ADR-024). |
| **Statement balance** | The amount owed at the end of the last statement date, from the ledger (a credit balance at that date reads "In credit"). |
| **Left to pay on the last statement** | The statement balance less eligible payments and credits into the wallet after the statement date (O2), never below zero, with the due date. It reads "Paid" once it reaches zero. |

- **Payment due rules (O2, approved with conditions):**
  - Eligible credits are ledger entries into the credit wallet dated after the statement date: transfers in (payments), refunds and income. Balance adjustments and opening-balance corrections are not payments and are left out (assumption A5). Each entry counts once, by its id; a voided record's entry and its reversal cancel out, so nothing is deducted twice.
  - Purchases and other debits after the statement date never raise what is left to pay on the last statement; they belong to the next statement.
  - The figure never goes below zero. Credits beyond it are not lost: they are in the wallet's balance from the ledger, which may read "In credit", and lower the next statement balance.
  - It is labelled as worked out ("Left to pay on the last statement, worked out from your entries"), apart from the bank's required or minimum payment, which the app does not know and never shows as a figure.
- **Cycle:** from the day after the previous statement date to the next statement date. A missing day falls on the month's last day (ADR-016). The due date is the next due day after the statement date.
- The current cycle's spending, payments and refunds are shown, each opening S03 filtered by wallet and dates; the figures match S03 (Done when).
- Minimum payment is not supported: it is a bank's rule, and nothing comes from a bank. The panel says "Worked out from your entries; not from your bank." No statement record is stored.
- **Due reminder:** the debt choices (on the day, 1, 2, 3 or 7 days before), with no amount, through the ADR-043 engine on Android and web.

## 5. EP-113: return a paid charge on money lent (ADR-049, proposed)

- **Action:** S15, on a charge on money lent that is paid or partly paid: **Return**. Fields: amount (at most what was paid of the charge less earlier returns), wallet (in the debt's currency, active), date (not before the payment that paid it, not in the future) and note. A review step shows the effect before it posts, as the Return of a purchase does (Batch 10, D2).
- **Record:** a refund record of a new kind, `returnsIncome: true`, linked to the debt and the charge (`againstDebtId`, `chargeId`) at refund schema version 3. It posts one new entry type, `INCOME_RETURN`: cash leaves the wallet. It names the payment it returns, or is spread across the payments that paid the charge in parts the user enters; each part counts in its own payment's charge income category, never the latest payment's by default (R5, amended; ADR-049).
- **What is owed does not change:** the charge stays paid, showing "Returned x".
- **Recognition (amended):** in the month the return is dated, never the month of the payment.
- **Audit trail (amended):** the payment, its charge income transaction and the charge are never changed. The return is a record of its own, with its date, amount, wallet, note and recording time, listed under the charge on S15 and in the wallet's history on S07. Voiding a return keeps it, marked voided, with a reversal entry (ADR-002).
- **Reporting:** wherever income shows (Home balance card, S03 day totals, S10 totals, rankings and trend, operating savings, Statistics), **Gross income, Returned and Net income** show apart when a return exists in the period, as Gross, Refunds and Net do for expenses (EP-063). Net income = gross − returned, and the same figures are used everywhere (amended: reconciled across reports in tests). A category's net income may go below zero; S10 then shows its amount with no share, as it does for refunds. Expenses, budgets and member budgets never change. The cash-flow class is operating.
- **Kept apart (amended, owner 2026-12-11):** an income return posts `INCOME_RETURN` and lowers income only; an expense refund posts `REFUND` and lowers expenses only (ADR-025); a debt principal repayment posts `DEBT_REPAYMENT_IN` or `_OUT`, a capital movement that is never income or expense (ADR-004, ADR-019). They are separate records, entry types, report lines and S15 history rows; no command creates more than one kind, and a return never changes principal or what is owed.
- **No duplicates (amended):** one command with one idempotency key; a retry replays; a double tap is stopped by `runBound` (ADR-047); the server replays the command, so two devices cannot return more than was paid (the second goes to review). Exactly one `INCOME_RETURN` entry per return; no expense, income transaction or debt movement is ever added.
- **Protection:** a payment whose charge part has active returns cannot be voided until they are voided (as interest refunds, Batch 10, D4).
- **Sync:** a `debt.returnCharge` command, replayed by `sync-push`, carries the charge's paid and returned amounts as the device saw them; a change from another device sends it to review.
- **CSV and Excel:** exported as rows of type `income_return` with `debt_id`. Import skips them by line with the reason, as it skips the debt parts of a Return (Batch 10, D7). A backup keeps them whole.
- **Older apps:** they leave a version 3 refund out of reports and count it as incomplete (EP-049); their balances stay right through the unknown entry type (ADR-018).

### 5.1 Return scenarios and their accounting (for the owner's final approval, D14)
In every row the payment, its charge income and the charge stay as recorded, and debt principal is never touched.

| # | Scenario | Wallet | Debt (what is owed) | Income | Expenses | Result |
|---|---|---|---|---|---|---|
| R1 | Full return of a charge paid in full, in the payment's month | Down by the amount (one `INCOME_RETURN`) | No change; charge shows "Returned" | Returned +amount; net that month down | None | Supported |
| R2 | Full return in a later month | Down on the return date | No change | Payment's month unchanged; return month's net down (category may go below zero) | None | Supported |
| R3 | Partial return | Down by the part | No change | Net down by the part, in the return month | None | Supported |
| R4 | Several returns of one charge, up to what was paid | Down once per return | No change | Each in its own month | None | Supported |
| R5 (amended) | Charge paid across several payments | Down by the amount | No change | Net down; the return names the payment it returns, or is spread across the payments that paid the charge, each part in that payment's income category; it never takes the latest payment's category by default | None | Supported |
| R6 | Charge only partly paid; return up to what was paid | Down by the amount | No change; the unpaid part stays owed | Net down | None | Supported |
| R7 | Return from a different wallet than the payment went to (same currency) | The chosen wallet down | No change | Net down | None | Supported |
| R8 | Return from a wallet in another currency | None | None | None | None | Rejected |
| R9 (amended) | Void a return | Restored (a `REVERSAL`; the return stays, voided, with its full history and void status in the audit trail) | No change | Restored | None | Supported |
| R10 | Void the payment while its charge part has an active return | None | None | None | None | Rejected until the returns are voided |
| R11 | Return after the debt is settled, written off or partly forgiven | Down by the amount | No change; status stays | Net down | None | Supported |
| R12 (amended) | Return of an amount never received, or already fully returned | None | None | None | None | Rejected; the paid part of a charge stays returnable even when its unpaid part was waived |
| R13 | Return dated before the payment, or in the future | None | None | None | None | Rejected |
| R14 (amended) | Same return sent twice, or independent returns made offline on two devices | Down once per accepted return | No change | Counted once | None | A retry replays; returns from two devices that together exceed what was paid, or conflict, go to review and change no balance or report until resolved; tested for both cases |

Also for ADR-049 (amended, 2026-12-11): net income for a month or category may go below zero and is shown as such; every other debt principal, refund and income rule stays as it is; gross, returned and net income reconcile across Home, S03, S10, savings, wallet balances, histories, CSV and Excel. ADR-049's text takes these amendments before PR C, for the owner's final approval.

## 6. Data, backup, sync and compatibility

| Change | Where |
|---|---|
| `member_budgets`, `payment_cards` | SQLite migration 20, IndexedDB version 20, cloud migration `…_member_budgets_cards.sql` with RLS (without the copied one-active-row index, EP-100), added to `ep_sync_table` and `pull_changes`; the schema guard test lists them |
| `wallet_details` (bank name, last four digits, credit terms) and `household` (who is "This is me") | Option A, 2026-12-12: their own settings-class tables in the same migration 20, IndexedDB version 20 and cloud migration, with RLS; one details record per wallet and one household per account, enforced by derived ids, unique indexes and `sync-push`. Wallet and person records are unchanged. An older app holds these two tables, as any unknown table, and keeps syncing and editing wallets and people with nothing for review (tested against `main`'s code on the local stack). Two devices that create the same record offline merge field by field; the same field set differently goes to review |
| Refund `returnsIncome`, `chargeId` | Refund schema version 3; new entry type `INCOME_RETURN` |
| Debt record | No change: what was returned of a charge is derived from the refund records that name it |
| `attributedTo`, `paidWith` links | No change: `record_links` already syncs and stores both share fields |

- **Migration safety:** the migration only adds two empty tables; no existing row is read, changed or deleted. It is tested on a database with data, which must be identical afterwards, on SQLite and IndexedDB, and on the local cloud stack.
- **Backup format 8** with the four tables; formats 1 to 7 restore with none. An older app refuses format 8 (ADR-018).
- **Offline:** everything works with no network; sync, when on, carries it.
- **Account isolation:** the cloud tests cover both tables (RLS, `purge_owner`, a second account) and the new command.
- **Card data and privacy:** card fields sync as metadata once sync is on (ADR-032), within the ADR-008 review, which already lists them.

## 7. PRs (D13)

1. **PR A: core for EP-040, EP-058 and EP-041.** Contracts, domain (shares, member budget spending, person totals, credit figures, digit-run guard), application (use cases, loaders), both adapters with migration 20, cloud migration, `sync-push`, backup format 8, CSV and Excel, and tests. A stop for the owner's review and approval.
2. **PR B: screens for EP-040, EP-058 and EP-041** on web and Android, with E2E, screenshots for the look gate (R14), axe, 200% text and font scale 1.3. A stop.
3. **PR C: EP-113**, core and screens together, last, after ADR-049 is accepted. It is the one change to an approved reporting rule, so it stays apart and can wait without holding the rest. A stop.

No automatic merge, and no merge without the owner's approval. The full web E2E run in three browsers and the full Maestro suite run once before Batch 11 is accepted, with one hands-on test by the owner.

## 8. Decisions for the owner

D1 to D14 (revision 2), for explicit approval:

- **D1** Batch 11 holds EP-040, EP-058, EP-041 and EP-113, in the three PRs of section 7.
- **D2 (amended)** A family member is a person in the Family group. The user may mark one person "This is me" (`isSelf`); nothing is created by itself; family members have no accounts.
- **D3** A transaction with no "For" is "Not attributed", shown as its own row on S22, S29 and S10.
- **D4** "For" is independent of "With" (`withPerson` stays as it is).
- **D5** Attribution on expenses only (split, interest and financed purchases included), for the whole payment, by percentages or amounts across one or more people; refunds follow the original's shares.
- **D6** Member budgets in their own `member_budgets` table, shown on S08 apart from category budgets, never in "total budgeted"; a shared expense counts in each member's budget by share only.
- **D7** Amount sets that no longer add up show Needs review and Unallocated, are never rescaled, and the edit still saves (ADR-028). Safeguard (2026-12-11): an invalid set never gives a negative Unallocated or a misleading family total; reconciliation stays exact.
- **D8** CSV and Excel gain a `for` column; import creates missing people by name. Safeguard (2026-12-11): the preview lists the people it will create; an existing person is matched by name, never duplicated; repeating an import creates nothing more.
- **D9** S29 gains "By person" from attributions; an event's participant list stays out.
- **D10 (amended)** ADR-032 accepted with its text amended before acceptance: credit terms on the credit wallet (approved by the owner, 2026-12-11), several cards per wallet, a due-date reminder (off by default), and an expired card kept on its records with a warning when chosen for a new one.
- **D11 (amended)** S22 has filters for period, currency, family member, category and Wallets (O1, multi-select); budget, spent, left and used % for members with a budget, in a single month; archived members keep their history. It is reached from More and Home; "preferred dashboard" stays out.
- **D12 (amended)** Bank name and last four digits on bank and credit wallets; several cards of either kind per wallet; cards never hold a balance or a transaction; text fields reject 9 or more digits in a row and IBAN shapes; the five credit figures and the payment due rules (O2) of section 4.4.
- **D13** Three PRs: core (A), screens (B), EP-113 (C), with a stop after each.
- **D14 (amended)** ADR-049 accepted, with the return scenarios R1 to R14 in section 5.1 as its accounting treatment and income returns, expense refunds and debt principal repayments kept apart. Direction approved; final approval reserved by the owner until R1 to R14 are reviewed. Until then it stays proposed and PR C does not start.

**Still open:**
- **O1** Answered: a multi-select filter labelled Wallets.
- **O2** Answered: eligible payments and credits, refunds included, with the conditions of section 4.4.
- **ADR-049 and R1 to R14:** direction approved; final approval reserved until the owner has reviewed R1 to R14 (section 5.1). PR C waits for it.

## 9. Tests

Checked on stored records, links, ledger entries and report results, not only on screens.

- **Domain:** share sets (percentages, amounts, mixed, unbalanced, after an amount change, largest remainder in SAR, KWD and JPY); person totals plus Not attributed plus Unallocated equal eligible spending, as a property test over random transactions, splits, refunds, Returns, attributions, archived people and every S22 filter; member budget spending with subcategories, shared expenses and refunds, with "total budgeted" unchanged; the credit figures across short months, days 29 to 31, a year end, leap years, a balance above the limit and a credit balance; the digit-run and IBAN guard; EP-113 scenarios R1 to R14, each checking ledger, income (gross, returned, net), wallet and what is owed; the ADR-021 and Batch 10 invariants unchanged.
- **Reconciliation:** S22 against S03 and S10 for the same filters; the credit panel against S03 for the cycle's dates; gross, returned and net income equal on Home, S03, S10, Statistics and operating savings for the same period.
- **Application:** each use case (happy path, validation, retry and offline); S22, S08, S14, S29, S07 and S03 loaders; "This is me" moving between people; backup round trip (format 8) and refusal by an older app; CSV and Excel round trip of `for`; import skipping of `income_return` rows.
- **Adapters:** SQLite and IndexedDB conformance, and migration 20 on a database with data, with every existing row identical.
- **Cloud (local stack):** both tables, the new fields and the new command sync, replay and go to review; no duplicate entries after retries; RLS and isolation for a second account; the index guard.
- **Regression:** full unit suites; existing budget, refund, split, debt, event and report tests unchanged; wallet balances unchanged by cards.
- **E2E (PR B, PR C):** web specs in three browsers and Maestro flows on Android, English and Arabic: attribution (one person, percentages, amounts, needs review), "This is me", an archived member, a member budget, S22 filters and reconciliation with S03, S29 by person, several cards on one wallet, an expired card warning, a rejected full number, the credit panel against S03, a charge return and its void with the income lines; record-identity cases (ADR-047); axe, 200% text, font scale 1.3; screenshots for the look gate; then the full suites once. iOS is not built or tested (EP-086).

## 10. Commands

`pnpm format:check`; `pnpm turbo run typecheck lint test`; the data-access conformance suites; `supabase start` and the sync and RLS tests on the local stack (restart the edge runtime after `sync-push` changes); PR B and PR C: `pnpm turbo run build --filter=@expense-planner/web`, the affected Playwright specs in three browsers, `pnpm run android:release` and the affected Maestro flows; at the end, the full web E2E run and the full Maestro suite once. Catalog: `node scripts/build-catalog.mjs` (counts only).

## 11. Risks

- **Reconciliation:** a rounding error in shares would let S22 disagree with S03. Largest remainder is exact by construction; the property test guards it.
- **Privacy:** card fields are new personal data. Only non-sensitive metadata, a guard against full numbers, and the ADR-008 review.
- **Credit figures:** they are worked out from the user's entries, so they differ from a bank statement when entries are missing; the panel says so.
- **Reporting change (EP-113):** every income figure changes shape when a return exists. It is isolated in PR C, and every income figure is reconciled across Home, S03, S10 and Statistics in tests.
- **Size:** four items. Each PR stops for review; PR C can be held without affecting A and B.
- **Older apps:** covered by separate tables, optional fields and the refund schema version (section 1).
