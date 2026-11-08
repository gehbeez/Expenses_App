# Batch 5 plan: EP-027 (CSV export and import) and EP-028 (encrypted backup)

Date: 2026-11-08. Status: **approved by the product owner on 2026-11-08, with the recommended decisions D1 to D6. EP-027 done: PR #45 merged 2026-11-08. EP-028 done: PR #46 merged 2026-11-08; native key derivation approved 2026-11-08 (DECISIONS.md).** Two PRs, reviewed together: EP-027 first, then EP-028 (DECISIONS.md, 2026-11-07, batching). Follows ADR-001, ADR-008, ADR-018 and ADR-025.

## EP-027: CSV export and import (and the items moved from EP-024)
- **Export** (S16, web and Android): one UTF-8 CSV with a byte-order mark. One row per record: incomes, expenses, transfers with their fee, refunds, movements, and each wallet's opening balance and adjustments. Columns: id, type, status, UTC time, local date, time zone, wallet, currency, amount, destination wallet, destination currency and amount, rate, fee, category path, priority, note, excluded from balance, in reports, original (for refunds), applied amount and currency, adjustment kind, movement purpose. Documented in docs/architecture/csv-format.md. A cell starting with `=`, `+`, `-` or `@` is prefixed with `'`, except numbers.
- **Import** (S16): pick a file, then a preview of new records, duplicates, rows with errors and their reasons, and wallets and categories to be created. Nothing is written until the user confirms. Every row goes through the normal commands, with idempotency keys derived from the row's id, so a retried import posts nothing twice.
- **Duplicates:** same record id, or same type, wallet, local date, amount and note. Skipped by default; each can be ticked to import anyway.
- **From EP-024 (D8):** the S16 export row with the last export date, the web export reminder banner (existing policy), the web S02 checklist step "Export a backup", and "Export first" before Reset data.

## EP-028: encrypted backup and restore
- One file: every stored table, including ledger entries, processed commands, record revisions and settings; daily totals are rebuilt. The header carries `DATA_FORMAT` and each table's schema version; an older app refuses a newer backup and restores nothing (ADR-018).
- AES-256-GCM with a PBKDF2-SHA256 key from the passphrase; iterations and salt are stored in the file. The same library on web and Android, so a backup restores on either.
- Create (S16): a passphrase of at least 10 characters, entered twice, and a checkbox "I understand a lost passphrase can't be recovered" (ADR-008). Web downloads; Android saves and opens the share sheet.
- Restore: from S01 on a fresh install, and from S16, where it replaces everything after the Reset data confirmation. A wrong passphrase or a damaged file changes nothing.

## Decisions (approved as recommended)
- **D1:** "Round trip preserves the ledger" for CSV means: importing an export into an empty profile gives the same wallets, the same live records with the same values, and the same balances. Voided records and earlier edits are exported but not re-imported (shown as skipped). An exact copy is the backup's job.
- **D2:** a wallet named in the file and missing is created in the file's currency with the opening balance from its opening row, listed in the preview. Categories are matched by path; missing ones are created and listed.
- **D3:** statistics CSV (S10) stays out of R1.
- **D4:** new dependencies approved: `expo-file-system`, `expo-sharing` and `expo-document-picker` (Android, EP-027); `@noble/ciphers` and `@noble/hashes` (both platforms, EP-028).
- **D5:** backup format version 1 has no attachments (receipts are R2); the format reserves a place for them (OD-19).
- **D6:** a restore replaces, never merges.

## Risks, tests and commands
As listed in the approved plan: import is the risky part (normal commands, derived keys, preview, invariants checked); PBKDF2 speed on Hermes is measured and sets the iteration count; a restore is tested on SQLite and IndexedDB, including a crash midway. Commands: `pnpm turbo run typecheck lint test`, `pnpm test:browsers`, `pnpm test:e2e` once per PR, Maestro flows on a release build after a prebuild, `node scripts/build-catalog.mjs --check`.
