# EP-114 plan: forward-compatible sync between app versions

- Status: approved by the owner on 2026-12-14 (F1 to F7, with safeguards; revision 2, section 8). Built in one PR.
- Rules: ADR-018 (accepted) and ADR-051 (proposed with this plan).
- Branch: `ep-114-plan`, from `main` after EP-057 (PR #113, 781bf40). One PR, committed in steps, opened as a draft.
- Order with EP-017: written alongside the EP-017 plan; built first, so EP-017's new fields and tables follow its rules.

## 0. What already works

- Tables an app does not know: pulled rows are held (`holding` sync items) and stored once an update knows them (EP-021, D9).
- Ledger entries of a type or with fields the app does not know: stored as entries, so balances stay right, and counted in the incomplete-report count (EP-049).
- Records at a `schemaVersion` above the app's: held, their date counted as incomplete (EP-116, safeguard 7).
- Local edits keep unknown fields already stored (`recordForWrite`, ADR-018).
- Newer databases and backups are refused (`DATA_FORMAT`, backup header); the server publishes a minimum format.

## 1. Gaps found

| # | Gap | Where | Effect |
|---|---|---|---|
| G1 | A pulled record with a new optional field is checked strictly and held | `putPulled` (packages/sync/src/engine.ts) → `recordForWrite` → `validated` | The device keeps its older copy, takes no more changes to it, and its own edits go to review (Batch 11, D2 test) |
| G2 | A pulled record revision with a new field fails strictly | `appendRevisions` → `validatedRevision` (packages/data-access/src/store.ts) | The page fails, so sync stops for the account (EP-048 PR A note) |
| G3 | A record held for a newer `schemaVersion` leaves the device's older copy editable | `hold` in engine.ts | Stale details shown; each edit is refused by the server and goes to review |
| G4 | Adopting a cloud profile with a new field fails | `accountProfile` (packages/application/src/account.ts) | Linking a second device fails with an unknown error |
| G5 | Restoring a backup whose rows carry a new field fails | `writeSnapshot` → `tx.put` → strict check | The whole restore is refused (nothing lost, nothing restored) |
| G6 | A field merge or "Use my version" may drop fields the device does not know | `newerWins`, conflict review | Not yet tested; a field could be lost on the server |
| G7 | Nested optional additions are not covered by the carry rule | `recordForWrite` carries top-level fields only | An older edit would drop a new field inside an allocation or charge |
| G8 | Commands have no evolution guard | packages/contracts/src/ledgerCommands.ts | A server change could refuse an older app's command |

## 2. Design

- **One rule for received records** (`receivedRecord(table, data)` in packages/data-access/src/store.ts): split the record into known and unknown top-level fields; check the known part with the schema; keep the unknown part as it is. Used by sync pulls (`putPulled`), restore (`writeSnapshot`) and profile adoption. A failure of the known part, or a newer `schemaVersion`, still holds the record, as today. (G1, G4, G5)
- **Revisions received** keep unknown fields as entries do (`entrySchemaFor` pattern with a `pulled` option on `appendRevisions`). Local revisions stay strict. (G2)
- **Superseded local copies** (G3): when a record is held for a newer `schemaVersion` and the device has an older copy, its key is kept in a `superseded` set (sync meta, cleared when an update stores the held row). A write to it fails with UPGRADE_REQUIRED before anything is written. Detail screens of such a record (S05, refund detail, S07, S15, S20 and the other record screens) show one notice: "Changed in a newer version of the app. Update to see and edit it." The existing `upgradeRequired` messages cover a refused save.
- **Merge and review** (G6): `newerWins` treats unknown fields as changed by the server's side; "Use my version" builds the record from the device's known fields plus the synced copy's unknown fields. Review lists known fields only.
- **Nested additions** (G7): the stored schema guard (FC-11, packages/contracts/test/compatibility.test.ts) compares nested object and array item shapes too, and fails when one gains a field without a `schemaVersion` increase.
- **Commands** (G8): a snapshot of every ledger and settings command schema, with the same guard: new optional fields and new command types pass; anything else fails unless `DATA_FORMAT` is raised.
- **Release order**: recorded in ADR-051 and in EP-026's release checklist: database migrations and the sync function first, then the web build, then store releases.
- No migration, no backup format change, `DATA_FORMAT` stays 1.

## 3. Decisions for the owner

- **F1. ADR-051 extends ADR-018** rather than superseding it: ADR-018 already says unknown fields survive; ADR-051 says how received records meet it. Recommended.
- **F2. Newer-version records stay held**, and the device's older copy becomes read-only with a notice (section 2). Alternative: store them and show them read-only; every screen and report would then have to handle values it does not know. Recommended: hold.
- **F3. Unknown fields are not shown** in conflict review; both choices keep them. Recommended.
- **F4. Nested additions raise `schemaVersion`** (restricting). Alternative: keep unknown fields inside list items, which needs matching items across versions. Recommended: raise the version.
- **F5. Commands change additively only**, guarded by a snapshot test; anything else raises `DATA_FORMAT`. Recommended.
- **F6. The server is deployed first**, as a release rule (EP-026 checklist); no client-side check of the server's version. A change the server refuses waits on the device, as today. Recommended.
- **F7. Testing a newer app by simulation**: rows with extra fields, newer schema versions and unknown tables are injected into pulls (`transport.inject`) or written through the service role on the local stack, rather than building a second app version. A real second version can only exist after this ships. Recommended.

## 4. Tests

- **Store (both adapters):** a received record with an unknown field is stored with it; a local edit keeps it; a local write with an unknown field is still refused; a received record with an invalid known field or a newer version is refused; revisions likewise; a superseded record refuses writes with nothing changed.
- **Sync engine:** a pull with an unknown field stores it and the next local edit pushes it back unchanged; a pulled revision with an unknown field does not stop sync; a newer-version record held over a local copy makes it read-only and counts its date; an update that stores the held row clears both; field merge and "Use my version" keep unknown fields.
- **Cloud (local stack):** two devices, the second receiving records with extra fields written through the service role: the second edits and syncs them, the server keeps the fields, no review raised; a restore and a profile adoption with extra fields.
- **Contracts:** the nested-shape guard (fails on a nested optional addition without a version increase; passes with one); the command guard (new optional field passes; removed or newly required field fails).
- **Backup:** a backup whose rows carry unknown fields restores and keeps them.
- **Screens:** the "Changed in a newer version" notice on web (Chromium, Firefox, WebKit) and Android, English and Arabic, on S05; axe.
- **Scope of runs (risk-based testing):** targeted tests while building; before merge the fixed set (`turbo` typecheck, lint, test; format; cloud tests on the local stack) plus the affected web specs and Maestro flows. No full suites unless the owner asks.

## 5. Commands

`pnpm format:check`; `pnpm turbo run typecheck lint test`; `supabase start` and the sync tests on the local stack (restart the edge runtime); `pnpm --filter @expense-planner/web build` and the affected Playwright specs; `pnpm run android:release` and the affected Maestro flows; `node scripts/build-catalog.mjs` (counts only, no PDF, no review page).

## 6. Risks

- **Loosening the wrong path.** Only received records are lenient; every write the app makes stays strict. A test proves a local write with an unknown field is still refused.
- **A field lost on the server.** Version checks already refuse a stale push; the merge and review tests cover the remaining paths.
- **A read-only copy blocking work.** Only records a newer app has raised are affected; the notice says to update; balances are unaffected.
- **Helps only apps released after it.** No app is released yet, so every release will have it.

## 7. Also in this PR

BACKLOG.md marks EP-057 Done (PR #113 merged 2026-12-14, 781bf40) and records EP-114's plan; DECISIONS.md takes the approval and the implementation notes; ADR-051 listed in AGENTS.md and BACKLOG.md once accepted; catalog counts only.

## 8. Revision 2: the owner's safeguards (2026-12-14) and how they are built

| Safeguard | How it is built | Test |
|---|---|---|
| Unknown fields kept through sync, edits, backup, restore, linking | `splitKnownFields` (contracts, `received.ts`): known part checked, the rest kept; `put(..., { received: true })` for pulls, merges, newer-wins, set-aside restores and restores; `appendRevisions(..., { pulled: true })`; `accountProfile` | FC-15, FC-16, FC-18 (SQLite and IndexedDB); cloud test 28; account test (G4) |
| Strict for local writes | Without `received`, `recordForWrite` is unchanged | FC-06, FC-15 (an invalid known field and a newer version are still refused) |
| Unknown field vs unsupported behaviour vs breaking change | Unknown top-level field: kept, editable. Newer `schemaVersion`, unknown stored value, unknown table: held or read-only. A field that changes money or meaning: restricting (ADR-051) | FC-04, FC-05, FC-17; cloud tests 11 and 29 |
| Unknown tables don't block sync | Unchanged (holding table, ADR-018) | Cloud test 11 |
| Older apps don't overwrite what they don't understand | A held record's id is kept in `sync.heldIds`; `checkNotHeld` refuses a local write to it, or to a record naming it through a parent field (links, refunds, debt payments and schedules, goal entries, card and wallet details, member budgets, household, photos), before anything is written; deleting is a write, so it is refused too | FC-17; cloud test 29 |
| Read-only with an explanation | "Changed in a newer version" notice on S05, refund detail, S07 and S15 (web and Android); any other refused save shows the existing `error.upgradeRequired` text | Web spec in three browsers, English and Arabic, axe; Android Jest |
| Accurate figures or incomplete | Dated held records count their date (as before); undated ones (wallets, categories, budgets, member budgets, exchange rates) mark every period incomplete (`sync.heldUndated`) | Cloud test 29; debt dashboard test |
| Never silently excluded | Found and fixed: reports read the incomplete-date list through `settings.get`, which adds a `setting.` prefix the sync engine never writes, so a synced device never showed the warning (on `main` since EP-021). `settings.syncMeta` reads the engine's own keys | Debt dashboard test fails on the old read |
| Ownership, security, conflicts unchanged | The server stays strict; RLS and `purge_owner` untouched | Full cloud suites |
| Server first, rollback, minimum compatibility | ADR-051 safeguards; EP-026 checklist | — |
| Frozen copy of the current app | A worktree of `main` (781bf40): its 48 cloud tests pass against this branch's server (old app, new server); the new tests 28 and 29 fail on its client | Recorded in the PR |
| Eight gaps | G1 to G6 by the code above; G7 already caught by the stored-schema guard, now tested; G8 by the command snapshot guard | Contracts tests |

Simulation (F7): a newer app's write is an SQL update on the local stack that raises the row's version and adds fields. A newer server is simulated around each push: the request and the stored row are stripped of the simulated fields (the stack's server knows only today's), what the device sent is checked, and the fields are written back afterwards with a new sync sequence, as a newer server would have stored them.
