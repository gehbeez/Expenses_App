# Batch 10 plan: EP-104 and EP-105 (2026-12-08)

The owner chose on 2026-12-08 to take the two debt follow-ups of EP-038 together, and to take EP-040 and EP-041 afterwards as Batch 11. Both items change what is owed and the expense or income figures, so Batch 10 is one plan in two PRs (core, then screens), with a stop after each. ADR-048 is proposed with this plan (docs/adr/ADR-048.md).

| Item | What | Today |
|---|---|---|
| EP-104 (P1, R2) | Refunds of a purchase paid in installments: full and partial, to a wallet or against what is owed | Blocked: S05 says a refund isn't available yet (EP-038, D10); ADR-025 blocks a refund on `financedByDebtId` |
| EP-105 (P2, R2) | Partial forgiveness of a debt while repayment continues; charges on money lent | Only a full write-off exists (Batch 6, D8; EP-038, Q4); charges only on debts the user owes (EP-038, Q6) |

Controls (unchanged): stop at once on any financial integrity, data loss, sync or account isolation risk; ledger entries never change, only reversals and replacements (ADR-002); no unrelated refactoring; backward compatible (ADR-018); catalog counts only, no PDF and no review page; no merge without the owner's approval.

## 1. EP-104: refunds of a financed purchase

**The problem.** A price correction (EP-038) says the recorded price was wrong and moves the expense in the purchase month. A refund is a later event: goods returned or money given back. Two kinds happen in practice:
- **To a wallet**: the seller or lender pays money back (for example the down payment, or the whole purchase after installments were paid).
- **Against what is owed**: no money moves; the lender lowers the debt (the usual case for a return under a store or BNPL plan).

**Rule (ADR-048).** A refund of a financed purchase is an ADR-025 refund linked to the purchase, with one new optional field:
- `againstDebtId` absent: **to a wallet.** Exactly as ADR-025: one `REFUND` entry adds the cash to the wallet; the purchase's net expense falls in the refund's month. What is owed does not change.
- `againstDebtId` present: **against what is owed.** No wallet entry at all (no cash moved). The debt gets a dated, no-cash `refunds` entry and what is owed falls from the refund's date. The purchase's net expense falls in the refund's month, as any refund.
- **One action may do both** (D2): "Return" with part back to a wallet and part off what is owed, as one command with one idempotency key, so a partial failure is impossible.

Both keep ADR-021's invariant: expenses recognized (price + interest and charges paid − refunds) = cash paid (net of cash refunded) + amount owed.

**Limits.**
- All active refunds of the purchase together never exceed its current price (after corrections) (ADR-025 cap).
- A refund against what is owed never exceeds what is owed at its date. More than that must go to a wallet (D3).
- A refund is not dated before the purchase. Off what is owed, it is checked against what was owed on its date and on every later date, so what is owed never goes below zero on any day.
- The purchase cannot be corrected below the refunded total, nor voided, while active refunds exist (ADR-025's protection). The refund must be voided first.
- Currency: against what is owed, only the debt's currency. To a wallet, ADR-025 applies (another currency with both amounts or a rate).

**Charges.** A charge paid now (EP-038) is an expense with cash, so it can be refunded to a wallet like a transfer fee (ADR-025), within its amount. A charge added to what is owed keeps its existing rebate (EP-038, Q1): no second way.

**Interest already paid** is not refunded by itself. Interest the lender gives back is a refund linked to that interest transaction, to a wallet (D4).

**Schedule.** A refund against what is owed makes the schedule stop matching; S15 already offers "Plan the rest again" (EP-038 PR B). Nothing is rescheduled by itself.

**Sync.** A refund against what is owed carries `expectedBasisMinor` (what was owed as the device saw it), like a payment and a rebate (EP-038, section 15): when a payment, correction or charge from another device changed it, the server refuses it and it goes to review. Two refunds from two devices that together exceed the cap: the second goes to review (ADR-025).

**Older apps.** A refund with `againstDebtId` is stored at refund schema version 2, and a debt with `refunds` at debt schema version 3, so an older app reads them as newer and cannot edit them (ADR-018). Balances stay right on an older app, as a refund against what is owed posts no entry. Its reports leave the refund out and show the "may be incomplete" notice (EP-049), and its "owed" figure would be too high until it updates: the same known limitation as EP-038.

## 2. EP-105: partial forgiveness and charges on money lent

**Partial forgiveness** (both directions). The other side lets part of the debt go while repayment continues: a dated, no-cash `forgiveness` entry on the debt (amount, date, optional reason, time recorded). What is owed falls from its date. Like a write-off (Batch 6, D8), it is **never income or expense** and shows only on S15 (D5). It cannot exceed what is owed. It can be cancelled, which keeps it in the history with its cancel time (the Q4 pattern). A full write-off stays as it is; the settlement discount (Q5) stays as it is.

**Charges on money lent** (a late fee someone who owes the user agrees to pay). Recommended rule (D6), **income when paid, not when charged**:
- Adding the charge raises what they owe, with no wallet effect and **no income**: unpaid fees never inflate income.
- A payment received can cover the charge first, then principal: the part covering charges is **income**, in an income category the user picks (as received interest, Batch 6, D6), in the month paid; the rest is the usual `DEBT_REPAYMENT_IN` movement.
- A charge can be cancelled while unpaid (no income ever recorded) or partly waived (lowers what is owed, still no income).
- Why not mirror the payable side (expense when charged)? For a payable, recognizing the cost early is conservative; for a receivable, recognizing income early would count money that may never come, and a later write-off never reverses income (D8).

The payment record gains an optional `chargeMinor` with its income transaction (both or neither, like interest), at settlement schema version 2.

## 3. Where it shows (PR B)

- **S05 on a financed purchase**: "Refund" returns (it was hidden, D10); it opens the refund form with a choice: "Back to a wallet", "Off what is owed", or both, with the amounts and what is owed after. S05 stops showing "A refund for a purchase in installments isn't available yet".
- **Refund detail**: says "Off what is owed" and links to the debt.
- **S15 debt detail**: the Financing card adds "Refunds" (and "Forgiven" when any) to the breakdown of what is owed; the history lists refunds, forgiveness and charges with their dates; actions add "Forgive part" (both directions) and, on money lent, "Add a charge".
- **S15 payment form on money lent** with unpaid charges: "Of which charges" prefilled with what is unpaid, editable, and its income category.
- **S03**: a refund off what is owed shows as a refund row with "Off what is owed" and no wallet amount.
- Web and Android, English and Arabic, light and dark, 200% text and font scale 1.3.

## 4. Data and compatibility

No table, no local migration, no cloud migration: every new field is optional and lives in the record's `data` (as EP-038 PR A did).

| Record | New optional fields | Schema version when present |
|---|---|---|
| refund | `againstDebtId`, `expectedBasisMinor` | 2 |
| debt | `refunds` (refund id, amount, date), `forgiveness` (id, amount, date, reason, recorded, cancelled), charges on receivables | 3 |
| debt payment | `chargeMinor`, `chargeTransactionId` | 2 |

Backups: no format change; the header's table schema versions make an older app refuse a file that holds these records (ADR-018, as EP-038 PR A). CSV and Excel: a refund off what is owed exports with an empty wallet amount and `debt_id`, and on import, which has no debt to apply it to, it is reported by line and skipped, as a refund whose original is missing is today (EP-027) (D7).

## 5. Decisions for the owner

- **D1.** ADR-048 (financed purchase refunds, partial forgiveness, charges on money lent) supersedes ADR-025 in part (the block on refunds of a financed purchase; a refund with no wallet entry) and ADR-021 in part (the correction limit now also counts refunds). Accept as proposed. Recommended.
- **D2.** One "Return" action may send part to a wallet and part off what is owed, as one atomic command. Recommended. Alternative: two separate refunds.
- **D3.** A refund off what is owed above what is owed is refused; the rest goes to a wallet. Recommended. Alternative: open an opposite debt for the extra (as overpayment does).
- **D4.** Interest paid back by the lender is a refund linked to the interest transaction, to a wallet; nothing is refunded by itself. Recommended.
- **D5.** Partial forgiveness is never income or expense, as a write-off (Batch 6, D8). Recommended. Alternative: forgiveness of a payable counts as income (it is, in strict accounting), which would change D8 too.
- **D6.** Charges on money lent are income when paid, not when charged. Recommended. Alternative: income when charged, reversed if cancelled.
- **D7.** CSV and Excel: a refund off what is owed exports with `debt_id` and imports as a skipped line, reported. Recommended.
- **D8.** Two PRs in turn: PR A core (contracts, domain, application, both adapters, `sync-push`, backup header, CSV and Excel), PR B screens on web and Android, with a stop after each. Recommended.
- **D9.** Testing as Batch 9: only new and affected web specs (three browsers) and Maestro flows per PR; the full web E2E run and the full Maestro suite once, in PR B; one hands-on test at the end. Recommended.

## 6. Tests

- **Domain (PR A):** ADR-021's worked example with a refund to a wallet, off what is owed, and both, at each step; the invariant property test with refunds and forgiveness; caps (price, what is owed on every date); correction and void blocked with refunds; refund of a charge paid now; partial forgiveness and its cancel; charges on money lent: added, partly waived, cancelled, paid with income, voided payment; currency mismatch refused; duplicate commands replay; month-end and year-end report and budget figures (net expenses in the refund's month).
- **Application:** each use case's happy path, validation and retry; S15, S05, S03, Home and statistics loaders; backup round trip and older-app refusal; CSV and Excel round trip.
- **Adapters:** SQLite and IndexedDB conformance.
- **Cloud (local stack):** `sync-push` replays the new commands; a refund off what is owed against a payment from a second device goes to review; two refunds over the cap go to review; no duplicate entries after retries; RLS unchanged.
- **E2E (PR B):** web specs in three browsers and Maestro flows (English and Arabic) for a return to a wallet, off what is owed and both; forgiveness; a charge on money lent paid with income; axe, 200% text, font scale 1.3; screenshots for the owner's approval of the look.

## 7. Commands

`pnpm format:check`; `pnpm turbo run typecheck lint test`; the data-access conformance suites; `supabase start` and the sync and RLS tests on the local stack; PR B: `pnpm --filter web build`, the affected Playwright specs in three browsers, `pnpm run android:release` and the affected Maestro flows, then the full suites once. Catalog: `node scripts/build-catalog.mjs` (counts only).

## 8. Risks

- Financial: what is owed, expense and income figures change; every command checks the invariant after each step in tests, and a failure stops work for the owner.
- Sync: three new reasons for review; covered by the cloud tests above.
- Older apps: they see a debt's "owed" too high until updated (as EP-038); balances stay right.
