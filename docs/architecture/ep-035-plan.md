# EP-035 implementation plan: capital movements

Date: 2026-11-05. Status: **approved by the product owner; not yet implemented.** It starts after PR #19 merges and the wallet refresh race fix passes verification.

**Goal:** add the record, ledger entry types and commands that let cash move as a capital movement (ADR-019), without any module screens. A movement changes a wallet's balance and never changes income, expense, budgets or category totals.

No R1 screen can create a movement yet. Users see no change until a later module uses it, and the code is exercised only by tests.

## Changes

| Module | File | Change |
|---|---|---|
| contracts | `entities/movement.ts` (new) | `MovementSchema`, `MovementPurposeSchema` with the eight purposes, and an optional subject (type and id, null until a module sets it) |
| contracts | `entities/ledgerEntry.ts` | Eight entry types and the `movement` source type |
| contracts | `ledgerCommands.ts` | `movement.record`, `movement.revise`, `movement.void` |
| contracts | `compatibility.ts` | `movements: 1` in `KNOWN_SCHEMA_VERSIONS`; `DATA_FORMAT` stays 1 |
| contracts | `test/stored-schemas.snapshot.json` | Regenerated; ledger entry shape version raised to 2, as ADR-018 requires for new enum values |
| domain | `ledger/state.ts`, `ledger/apply.ts` | `movements` in the state; the three commands, using the existing idempotency, version checks and `reverse` |
| domain | new `movementDelta(purpose, amount)` | Direction comes only from the purpose |
| data-access | `store.ts`, `sqlite/schema.ts`, `sqlite/sqliteStore.ts`, `indexeddb/dexieStore.ts` | New `movements` table, migration 7 on both adapters |
| data-access | `ledgerStore.ts` | Loads and saves movements in the same transaction; the export reminder counts new unique records |
| data-access | `repositories/movementRepository.ts` (new) | Record, revise, void, get and list by wallet |
| data-access | `repositories/walletRepository.ts` | `usedIn` also checks movements, voided ones included |
| application | `wallets.ts`, `ports.ts` | History kind `movement`, with its purpose and no link yet |
| domain | `dashboard.ts` | S02 opening and closing balances include movements through their entries; separate cash-flow lines by purpose come with EP-049 |
| ui, web, mobile | Messages and S07 history rows | English and Arabic labels per purpose: Asset purchase, Asset sale, Loan received, Loan given, Loan repayment, Loan repayment received, Investment purchase, Investment sale |

**Ledger rules**
- `DEBT_BORROW`, `DEBT_REPAYMENT_IN`, `ASSET_SELL` and `HOLDING_SELL` add to the wallet. The other four subtract.
- A movement posts one entry with `affectsBalance: true`, `inReports: false` and its purpose as the entry type.
- New entries use ledger schema version 2. Existing entries keep version 1 and are never rewritten.
- Revise reverses and re-posts, and void reverses (ADR-002). An archived wallet takes no new movement, and a reversal does not need an active wallet, as today.

**Not in EP-035:** module screens, debts, assets or holdings; cash-flow lines (EP-049); S03 listing movements; cloud tables (EP-019); `record_links` (EP-036).

## Migration

Migration 7, on SQLite and IndexedDB, only adds a table:

```sql
CREATE TABLE IF NOT EXISTS movements (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 0),
  deleted_at TEXT,
  wallet_id TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  data TEXT NOT NULL CHECK (json_valid(data))
);
CREATE INDEX IF NOT EXISTS movements_owner ON movements (owner_id, id);
CREATE INDEX IF NOT EXISTS movements_wallet ON movements (wallet_id, occurred_at);
```

- **`ledger_entries` does not change.** Its entry type lives in the JSON `data` column with no `CHECK`, so the new types need no rebuild, and the immutability triggers stay.
- **Dexie:** `this.version(7).stores({ movements: 'id, [ownerId+id], [walletId+occurredAt]' })`.
- **Export reminder:** a new transaction, transfer or movement adds one. A transfer with a fee adds one in total, and reversals and retries add nothing. The stored count is not recalculated.
- **Older apps:** they refuse the migrated database (EP-034), as a newer database. This only happens if someone downgrades, as R1 has not shipped.

## Risks

| Risk | Control |
|---|---|
| A movement leaks into reports | Reports read only transactions; tests check every report function with movements present |
| A report that sums entries with `inReports` gets a wrong total | Tested through S02, S08 and S10 use cases |
| `ledger.load` becomes slower | One more table read; EP-037 measures it |
| Exhaustive switches break on new types | Type checker; `kindOf` default still returns `other` |
| Older data | Migration test compares ledger rows byte for byte before and after |
| Wallet deletion rule | Conformance test: a wallet with a voided movement cannot be deleted |

## Tests

| Layer | Test |
|---|---|
| Domain | Record, revise and void for each of the eight purposes; balance equals the ledger sum after each |
| Domain | Same key returns the same outcome and posts nothing; same key with a different payload is rejected; stale version gives `VERSION_CONFLICT`; a void of a voided movement is rejected; archived wallet rejected; amount of zero or below rejected |
| Domain | Generated sequences added to `ledgerInvariants.test.ts`: the balance always equals the sum, and income, expense, budget and category totals are identical with and without movements |
| Contracts | Schema validation; FC-11 guard with the raised version; older strict schema behaviour |
| Storage | Conformance suite on Node SQLite, Chromium, Firefox and WebKit: save, reload, revise and void; duplicate retry after a restart; migration from version 6 data with ledger rows and wallet balances unchanged; a failed migration leaves version 6 and all data intact; an older app refuses the migrated database; a failed commit leaves no partial movement |
| Application | S07 history labels and running balance; S02, S08 and S10 totals unchanged; wallet in use |
| Rounding | Amounts stay integers in each currency's minor units, including 0- and 3-decimal currencies |
| Compatibility | An app with the old type list still computes the correct balance and shows a neutral row (fixture from EP-034) |
| Web, mobile | S07 shows a seeded movement row in English and Arabic; the existing flows pass |

## Commands

```bash
pnpm format:check
pnpm typecheck
pnpm lint
pnpm test
UPDATE_SCHEMA_SNAPSHOT=1 pnpm --filter @expense-planner/contracts test   # once, then review the diff
pnpm --filter @expense-planner/data-access test:browsers
pnpm --filter @expense-planner/web build
pnpm --filter @expense-planner/web test:e2e
cd apps/mobile && pnpm run android:release                                # JS only, no new native code
~/.maestro/bin/maestro test apps/mobile/e2e/wallets.yaml
~/.maestro/bin/maestro test apps/mobile/e2e/transactions-chaos.yaml
```

No new dependency, no network beyond CI, and no cloud change.

## Decisions

The owner approved both open questions on 2026-11-05: movements count toward the web export reminder, and S07 shows descriptive labels with no link until the modules exist. The export reminder rule is above.
