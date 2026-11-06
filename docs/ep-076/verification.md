# EP-075 to EP-078 verification

Date: 2026-11-06. Code under test: branch `ep-075-076-s04-fixes`, on `7a932cb`. The owner asked for happy-path UI tests in this PR. iOS was not tested, because no Mac is available.

| Check | Command | Result |
|---|---|---|
| Format | `pnpm exec prettier --check apps packages` | Passed |
| Typecheck, lint, unit and component tests | `pnpm exec turbo run typecheck lint test` | Passed: 33 of 33 tasks |
| Domain tests | `pnpm exec vitest run` in `packages/domain` | Passed: 201, 2 of them new |
| Application tests | `pnpm exec vitest run` in `packages/application` | Passed: 137, 26 of them new |
| Data-access tests | `pnpm exec vitest run` in `packages/data-access` | Passed: 12 |
| Browser storage conformance | `pnpm run test:browsers` in `packages/data-access` | Passed: 3 of 3 (Chromium, Firefox, WebKit) |
| Mobile tests | `pnpm exec jest` in `apps/mobile` | Passed: 81, 4 of them new |
| Web build | `pnpm run build` in `apps/web` | Passed |
| Web E2E, 3 browsers, transactions and wallets only | `pnpm exec playwright test test/transactions.spec.ts test/wallets.spec.ts` | 91 passed, 5 skipped, 0 failed |
| Android Maestro, new flows | `maestro test apps/mobile/e2e/<flow>.yaml`: `s04-keyboard`, `s04-arabic`, `transactions-archived-wallet`, `wallet-history-and-currency` | All passed. `wallet-history-and-currency` first failed on a navigation step in the flow, and passed once corrected |
| Android Maestro, existing flows | The same, with `transactions-at02`, `transactions-metadata`, `wallets` | All passed. `transactions-at01` passed before EP-077 and EP-078, and was not rerun |

## EP-075
Save is tapped with the keyboard open in English and Arabic. A Save behind the keyboard could not be tapped, so the flows prove that part. Maestro may not detect a field covered by the keyboard, so the note's visibility rests on the screenshots in `docs/ep-075/`.

## EP-076 safeguards, in `packages/application/test/archivedWallets.test.ts`
- Metadata edits on transactions and transfers: Edited, no ledger rows; a save with no changes does nothing.
- Amount, date and mixed edits, and new entries: rejected, nothing committed.
- A move keeps amount, currency, date and note. The old rows stay, and the archived wallet gets one REVERSAL. A repeated save or replayed key posts nothing more. Each balance equals the sum of its ledger rows.
- An amount change applies only when the form asks for it. A move to another currency is rejected.
- Transfers: archived source with a fee (the fee moves too), archived destination, a retry, a fee or amount change rejected, both wallets archived rejected, and a move to another currency rejected.

## EP-077 and EP-078, in `packages/application/test/walletHistoryAndCurrency.test.ts`
- A wallet cannot be deleted when its only transaction moved out (also when archived), when it was a moved transfer's source or destination, or when it has a voided transaction. It can be archived, and its rows stay. A wallet with only OPENING and ADJUSTMENT entries can still be deleted.
- The repository refuses the delete too, on SQLite and IndexedDB (conformance suite).
- Active-to-active and archived-to-active moves to another currency are rejected, also when retried or with a new amount, and records, balances and rows stay identical. A valid move can follow on the same form key.
- Same-currency moves post once across retries, and balances equal the sum of their ledger rows.
- Either side of a transfer is rejected. A cross-currency transfer can still change wallet within the same two currencies.
- The domain refuses the same changes for transactions, transfers and movements (`ledger.test.ts`, `movements.test.ts`).

The refusal is checked in English and Arabic on web (Playwright) and in a mobile screen test, and in English on Android (Maestro).

## Not run
- The full web E2E suite: only `transactions.spec.ts` and `wallets.spec.ts`.
- The other Maestro flows, including the EP-036 upgrade flows. Native code and shared navigation did not change.
- Other Android forms were not checked for the same keyboard defect. `avoidKeyboard` is on S04 only.
- A refused currency move in Arabic on Android, end to end.
