# EP-075 and EP-076 verification

Date: 2026-11-06. Code under test: branch `ep-075-076-s04-fixes`, on `7a932cb`. The owner asked for happy-path UI tests in this PR. iOS was not tested, because no Mac is available.

| Check | Command | Result |
|---|---|---|
| Format | `pnpm exec prettier --check apps packages` | Passed |
| Typecheck, lint, unit and component tests | `pnpm exec turbo run typecheck lint test` | Passed: 33 of 33 tasks, 22 from cache |
| Application tests | `pnpm exec vitest run` in `packages/application` | Passed: 125, 14 of them new in `archivedWallets.test.ts` |
| Mobile tests | `pnpm exec jest` in `apps/mobile` | Passed: 79, 2 of them new |
| Web build | `pnpm run build` in `apps/web` | Passed |
| Web E2E, 3 browsers, transactions only | `pnpm exec playwright test test/transactions.spec.ts` | Passed: 39, 6 of them new |
| Android Maestro, new flows | `maestro test apps/mobile/e2e/<flow>.yaml`: `s04-keyboard`, `s04-arabic`, `transactions-archived-wallet` | All passed |
| Android Maestro, existing S04 flows | The same, with `transactions-at01`, `transactions-at02`, `transactions-metadata` | All passed |

## EP-075
Save is tapped with the keyboard open in English and Arabic. A Save behind the keyboard could not be tapped, so the flows prove that part. Maestro may not detect a field covered by the keyboard, so the note's visibility rests on the screenshots in `docs/ep-075/`.

## EP-076 safeguards, in `packages/application/test/archivedWallets.test.ts`
- Metadata edits on transactions and transfers: Edited, no ledger rows; a save with no changes does nothing.
- Amount, date and mixed edits, and new entries: rejected, nothing committed.
- A move keeps amount, currency, date and note. The old rows stay, and the archived wallet gets one REVERSAL. A repeated save or replayed key posts nothing more. Each balance equals the sum of its ledger rows.
- An amount change applies only when the form asks for it. A move to another currency is rejected.
- Transfers: archived source with a fee (the fee moves too), archived destination, a retry, a fee or amount change rejected, both wallets archived rejected, and a move to another currency rejected.

## Not run
- The full web E2E suite: only `transactions.spec.ts`, as the shared change is in the save path. No web screen code changed except the message table.
- The other Maestro flows, including the EP-036 upgrade flows. Only S04 changed, and native code and shared navigation did not.
- Other Android forms were not checked for the same keyboard defect. `avoidKeyboard` is on S04 only.
- A wallet change between two active wallets in different currencies was not changed or tested; see the PR's open question.
