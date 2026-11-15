# CSV format (EP-027, FR-013)

Version 1, 2026-11-08. Written by S16 "Export CSV" and read by "Import CSV" on web and Android. Code: `packages/application/src/csv.ts`, `dataExport.ts`, `dataImport.ts`.

## File
- UTF-8 with a byte-order mark, comma-separated, CRLF line ends (import also accepts LF), RFC 4180 quoting: a field with a comma, quote or line break is quoted, and quotes are doubled.
- The first line names the columns. Import matches columns by name, ignores unknown ones, and needs at least `type`, `wallet`, `currency` and `amount`.
- A text cell starting with `=`, `+`, `-`, `@`, a tab or a carriage return is written with a leading `'`, so a spreadsheet does not run it as a formula. Numbers such as `-12.50` are not changed. Import removes the `'`.
- At most 20,000 rows and 10 MB per import.

## Columns
Column names never change, so older files keep importing.

| Column | Meaning |
|---|---|
| `id` | The record's id (UUID). Kept on import when it is new to the profile. Optional: rows without one get an id from the file and line |
| `type` | `opening`, `adjustment`, `income`, `expense`, `transfer`, `refund` or `movement` |
| `status` | `posted` or `voided`. Voided rows are exported, and skipped on import (D1) |
| `date_utc` | The moment, ISO 8601 in UTC. When empty, `local_date` at 12:00 in `time_zone` is used |
| `local_date` | The local date (YYYY-MM-DD) |
| `time_zone` | IANA zone the record was entered in (ADR-005); the profile's zone when empty |
| `wallet` | Wallet name; a transfer's source wallet. Matched by name, ignoring case |
| `wallet_type` | `opening` rows: `cash`, `bank`, `credit` or `other` |
| `currency` | ISO 4217 code of the wallet |
| `amount` | Decimal in major units, with no more decimals than the currency allows. Unsigned, except `opening` and `adjustment`, which are signed balance changes |
| `to_wallet`, `to_currency`, `to_amount` | Transfers: destination wallet, its currency and the amount that arrived |
| `rate` | Transfers and refunds across currencies: the recorded rate (display only, ADR-001) |
| `fee` | Transfers: the optional fee, in the source currency (ADR-003) |
| `category` | Category path, `Main › Sub`, in the profile's language. Built-in names match in English or Arabic |
| `priority` | Expenses: `essential`, `normal` or `discretionary` |
| `note` | Free text, up to 2,000 characters |
| `excluded_from_balance`, `in_reports` | `yes` or `no` (ADR-002) |
| `original_id` | Refunds: the id of the refunded expense; empty for an unlinked refund |
| `applied_amount`, `applied_currency` | Refunds: the amount in the original's currency (ADR-025) |
| `adjustment_kind` | `reconcile` or `openingCorrection` (EP-009) |
| `purpose` | Movements: the ADR-019 purpose, such as `DEBT_BORROW` |
| `debt_id` | Debt movements (EP-016): the id of their debt. Import ignores it: a debt movement imports as a plain movement, which keeps balances; a backup restores debts in full (Batch 6, D10) |
| `counterparty` | Debt movements (EP-016): the person or name the debt is with. Import ignores it |

## Import rules
- **Preview first.** Nothing is written until the user confirms. Each row is new, a possible duplicate, skipped or an error with its reason.
- **Duplicates:** the same `id` as a record already in the profile, or the same type, wallet, local date, amount and note. Skipped unless the user ticks "Import anyway", which gives the row a new id.
- **Wallets (D2):** a missing wallet is created in the row's currency, with the `opening` row's amount, type and date, or a zero opening at its first row. An `opening` row for an existing wallet is skipped and its opening balance is not changed. A wallet name used with two currencies is an error.
- **Categories (D2):** matched by path; missing ones are created, main category first.
- **Order:** oldest first, each wallet's opening before its records.
- **Idempotency:** every row is one ledger command whose key comes from the record's id, so importing the same file again, or retrying after a failure, posts nothing twice. A row the ledger refuses (for example a refund whose original is missing) is reported by line, and the other rows are imported.
- **Round trip (D1):** an export imported into an empty profile gives the same wallets, live records, values and balances. Earlier edits and voided records are not recreated; the encrypted backup (EP-028) is the exact copy.
