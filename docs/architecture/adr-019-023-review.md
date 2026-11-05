# Review of ADR-019 to ADR-023 against accepted ADRs

Date: 2026-11-05. Status: decisions made by the product owner and written into the ADRs, which stay Proposed until accepted.

**Result:** no direct contradiction blocks them. Their partial supersessions are declared. Three gaps were decided, and four small corrections were made. None of them needs existing data to be changed.

## Decisions made

| # | ADR | Gap | Decision |
|---|---|---|---|
| 1 | ADR-021 | What happens when a financed purchase is edited or voided after repayments exist. | Direct amount changes and voids are blocked while repayments are active. A confirmed, audited correction command is the controlled route, and principal can never go negative. |
| 2 | ADR-023 | Weighted-average cost cannot combine two currencies without a rate. | One cost currency per holding. Original amounts are kept, with an explicit rate and date when needed; a missing rate blocks the trade. Cost stays separate from market value. |
| 3 | ADR-022 | An older app leaves allocated records out of category totals. | Accepted with conditions: read-only, balances correct, nothing lost in sync, and reports warn that they may be incomplete. The warning ships in EP-049, before sync. |

## Corrections made in the ADRs

| ADR | Correction |
|---|---|
| ADR-021 | Header: supersedes in part the reporting rule in DECISIONS.md (2026-11-03). |
| ADR-019 | Header: extends ADR-007, with movements as a financial sync unit. |
| ADR-019 | Header and wallet use: the deletion rule in DECISIONS.md (EP-007) now also counts movements. |
| ADR-020 | Priority changes auto-merge even though priority totals appear on S02. |

## Review by ADR

| ADR | Checked against | Finding |
|---|---|---|
| ADR-019 | ADR-002, ADR-004, ADR-006, ADR-007 | Compatible. `inReports: false` is ADR-004's `report_class NONE`. Needs the corrections above. |
| ADR-020 | ADR-002, ADR-007, ADR-016, OFFLINE-CHAOS-1 | Supersessions declared. The chaos scenario's edits change amounts, so its expected reversals stand ([transactions.test.ts:208](../../packages/application/test/transactions.test.ts#L208)). |
| ADR-021 | ADR-002, ADR-004, ADR-006, ADR-016, DECISIONS.md | Compatible with decision 1 and the new header. |
| ADR-022 | ADR-003, ADR-006, ADR-007, ADR-017, ADR-018 | Supersession declared. Templates and recurring rules still hold one category, so they cannot create allocations yet; that can wait for a later item. |
| ADR-023 | ADR-001, AGENTS.md non-goals | Compatible with decision 2: the stored rate applies only to a holding's cost basis, so ADR-001 stands. Manual prices stay within the automatic-FX non-goal. |

## Migration implications

Numbers are proposed and apply only after each item's plan is approved. No migration rewrites a ledger entry or backfills a transaction.

| ADR | Local storage | Existing data | Older apps (ADR-018) |
|---|---|---|---|
| ADR-019 | New `movements` table (version 7). | Untouched. | New entry types still count in balances, shown as a neutral row. The guard needs the ledger entry shape's version raised for the new enum values. |
| ADR-020 | New `record_links` table (version 8); optional `origin`. | Untouched; a missing `origin` means unknown. Old reversal entries stay. | Additive: `origin` is kept on save. Links wait in the EP-021 holding table. |
| ADR-021 | New debt tables with EP-016 and EP-038; `financedByDebtId` on transactions. | Untouched. | Restricting: those transactions take a higher `schemaVersion` and are read-only. |
| ADR-022 | `allocations` on transactions; new `transaction_groups` with EP-048. | Untouched; a record without allocations uses `categoryId`. | Restricting: read-only, with the warning from decision 3. |
| ADR-023 | New asset and holding tables with EP-042 and EP-043; an optional investment flag on wallets. | Untouched. | New tables wait in the holding table. The wallet flag is additive. |

The cloud schema does not exist yet, so EP-019 starts with these shapes and needs no cloud data migration.
