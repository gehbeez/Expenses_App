# EP-021 plan: durable sync queue, cursors and idempotent push and pull

**Backlog ID:** EP-021 (P0, R1)
**Catalog ID:** F-16.10, Sync queue, cursors and idempotent push and pull
**Status:** Submitted for the product owner's approval (2026-11-13). No code is written before approval.
**Governing ADRs:** ADR-007, ADR-018, ADR-020, ADR-025, ADR-027, ADR-036, ADR-037, ADR-038; ADR-008 (local stack only).
**Depends on:** EP-019 (PR #47), EP-020 (PR #48), EP-049 (PR #43). All merged.

---

## 1. Goal and done-when

Two devices linked to one account converge on the same records, ledger entries and balances, offline changes included, without duplicate postings and without silently overwriting a financial edit. Local-only use is unchanged: nothing is queued, sent or required for a profile that is not linked.

**Done when** (backlog, AT-04, and the OFFLINE-CHAOS-1 sync part, DECISIONS.md 2026-11-03):

1. AT-04: changes made offline on device 1 reach device 2 after both sync; balances and entry counts match on both devices and on the server.
2. OFFLINE-CHAOS-1, sync part: after the offline scenario (1 OPENING, 5 originals, 3 REVERSAL, 2 replacements), reconnect and sync. Then each failure case: app killed mid-push, network dropped mid-push, replay of an already-applied push (server answers `IDEMPOTENCY_REPLAY` and posts nothing), and a second sync that sends nothing. A second device then pulls, and its entries and balances match. After every retry, the server's entry ids and count equal the local ones.
3. An older client that receives newer data keeps correct balances and loses nothing: unknown tables wait in a holding table, unknown entry types count in balances, and its reports say they are incomplete (EP-049's notice).
4. A stale financial edit is never applied over a newer one: the push is rejected with `VERSION_CONFLICT`, the local change is kept, and the record is marked for review (resolution screens are EP-022).
5. Below the server's minimum data format, sync pauses with an update message while local use keeps working (ADR-018).
6. `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `test:supabase`, the catalog check, the full web E2E, the cloud E2E and the affected Maestro flows pass.

Not in EP-021: conflict review and resolution, and the balance exclusion of conflicted records (EP-022); dashboard preferences (EP-053, R2); attachments (EP-017, R2); any cloud project (ADR-008).

---

## 2. How it works (summary)

```
device                                   server (local stack)
------                                   --------------------
local commit ──► outbox row (same tx)
                 │
push (ordered) ──┼──► sync-push function ──► replays each command with the
                 │                            domain posting function and the
                 │                            client's ids; equal? write in one
                 │                            transaction under a per-owner lock
                 ◄── accepted / replay / conflict / rejected
pull  ──────────────► rows with server_seq > cursor (all tables, paged)
apply page in one local tx, then advance cursor
```

- **Outbox.** Each local write on a linked profile adds an outbox row in the same local transaction: the command (for ledger commands) or the record (for settings), its idempotency key, the base version it was made against, and the ids and timestamps it produced.
- **Push.** Outbox rows go in commit order. The server runs the same domain posting function (`applyLedgerCommand`) on its copy of the owner's data, using the client's ids and timestamps, and accepts only when the result equals what the client sent. A key already applied with the same content is `IDEMPOTENCY_REPLAY` and writes nothing. The client removes an outbox row only after the server answers.
- **Pull.** One cursor per profile: the highest `server_seq` applied. Each page is applied in one local transaction, and the cursor moves in that same transaction (ADR-007: "client advances checkpoint only after local commit"). A device's own rows come back too and are skipped by id and version.

---

## 3. Decisions for the owner (recommendations first)

### D1. Where the server check runs
**Recommended: a Supabase Edge Function, `sync-push`, in Deno, importing `packages/contracts` and `packages/domain` unchanged.** EP-003a showed the domain runs in Deno. The function needs no new npm dependency (Zod is mapped in an import map to the version the repo already pins).
- Needs `edge_runtime` turned on in `supabase/config.toml` for the local stack. **Network use needing approval:** the first `supabase start` after that pulls the edge-runtime Docker image.
- Alternatives: rewrite the posting checks in SQL (two copies of the financial rules; rejected); trust the client's entries (breaks ADR-007; rejected).

### D2. What the server checks
**Recommended: command replay for every command made after linking, and a per-record check for history uploaded at linking.**
- *After linking:* the outbox keeps the full ledger command (today the device keeps only its fingerprint and outcome). The server replays it on its scoped state with the client's ids and timestamps, as ADR-027 already does for generated postings, and compares the resulting records and entries with the pushed ones. Any difference is `POSTING_MISMATCH` and nothing is written.
- *History at linking (baseline upload):* records made before linking have no stored command. For each record the server posts its current version into an empty ledger holding the same wallets, and checks that the net effect per wallet equals the net of its uploaded entries (originals minus reversals). Entry ids, counts and types must also be well formed (every REVERSAL points at an entry of the same source). This is the same posting function, applied to state instead of to a command.
- Alternative: baseline-only checks for everything (simpler, but a tampered or buggy client could post an edit the rules forbid, such as changing a voided record).

### D3. One push path for every record
**Recommended: settings records (profile, wallets, categories, budgets, templates, rates, recurring rules and versions, record links) also go through `sync-push`,** in the same ordered stream, so pushes are serialized per owner (ADR-007) and `server_seq` cannot commit out of order (the EP-019 obligation, plan section 4d). A migration removes the direct insert and update policies on settings tables (EP-019 allowed "removing, never adding"). EP-020's profile insert at linking moves into the function as well.

### D4. Per-owner serialization
**Recommended: optimistic per-owner check, no new dependency.** The function reads and validates outside a transaction, then calls one SQL function, `apply_push(batch, expected_owner_seq)`, which takes `pg_advisory_xact_lock(owner)`, confirms the owner's last `server_seq` is unchanged and that every base version still matches, then writes all rows in one transaction. If anything moved, the function reloads and validates again (at most 3 times, then `RETRY_LATER`).
- Alternative: a direct Postgres connection from the function holding one transaction (simpler to reason about, but adds a Postgres driver dependency and a database URL in the function's environment).

### D5. Conflicts before EP-022
**Recommended: detect and park; never apply, never drop.** A push rejected with `VERSION_CONFLICT`, or an over-refund (ADR-025), stays in the outbox marked `conflict`. Later outbox rows for the same record wait behind it; rows for other records continue. A pulled server version of that record is kept aside in a local `sync_conflicts` table instead of overwriting the local one. S17 shows "N changes need review"; the review screens, the banner and excluding the record from balances are EP-022.
- Settings records: ADR-007's field-level auto-merge (non-financial fields merge unless both sides changed the same field) needs the base version, which the outbox keeps. **Recommended:** build the auto-merge in EP-021 for settings records and metadata fields (ADR-020), and park same-field clashes as above. Category clashes are parked for EP-022 (ADR-020).
- Accepted gap until EP-022 ships: the two devices may show different balances for a parked record. EP-022 is next in order.

### D6. Device settings (`meta`)
**Recommended: none sync in R1.** Report settings (balance-excluded entries, budget threshold, start of week), base currency, the dismissed checklist and the export dates stay per device, as today. Syncing them needs a new cloud table and a merge rule; it can join EP-053 (R2), which already syncs preferences.
- Alternative: a `profile_settings` table in this item (one more table and migration; base currency and report settings would match across devices).

### D7. Linking and first sync
**Recommended:**
- Case A (new cloud profile) and case B (same profile): the first sync uploads all local data as the baseline (D2), in pages of at most 500 rows, each page one server transaction. An interrupted baseline resumes from the last accepted page.
- Cases C and D (adopted profile): the first sync pulls everything; EP-020's "data hasn't arrived yet" notice clears when the first full pull commits.
- Built-in categories are matched by seed key, never duplicated (ADR-036). An id that already belongs to another account (the same backup restored under two accounts, EP-019 plan 3d) is rejected with `ID_TAKEN`; sync pauses with a message to restore that backup only on one account.
- Delete cloud data (EP-020) clears the outbox and the cursor. Sign out keeps both, and sync resumes on sign-in.

### D8. When sync runs
**Recommended:** on app open and return to the foreground, 2 seconds after a local commit (debounced), every 5 minutes while open, and from a "Sync now" button on S17; only while signed in and linked. Offline, nothing fails: rows wait and S17 shows "Waiting to sync: N". Failures back off 5 s, 30 s, 2 min and then 5 min. On web, one tab syncs at a time (Web Locks, available in all ADR-010 browsers); other tabs see the changes through the existing reload-on-conflict check.

### D9. Minimum data format and holding table (ADR-018)
**Recommended:**
- A `sync_config` row on the server holds `min_data_format` (1 now); every push and pull response carries it. A client below it pauses sync with an update message, in English and Arabic.
- A local `sync_holding` table (SQLite and IndexedDB migration) keeps pulled rows from tables the app does not know, with their table name, id, version and data. After an app update adds that table, the next start moves the rows in. The cursor still advances.
- Ledger entries of unknown types are stored as entries (balances already handle them, ADR-018) and written through `appendEntries`, so daily totals stay right (ADR-037).
- Records with a newer `schemaVersion` are stored read-only (EP-034). EP-049's notice now also counts entries of an unknown source (the item its notes deferred to EP-021).

### D10. Retention
**Recommended:** nothing is purged in R1. Processed commands and tombstones stay indefinitely, which satisfies ADR-007's 90-day minimum. The long-offline full resync that ADR-007 describes is needed only once purging exists, so it is recorded and left out.

### D11. Two PRs, in turn
**Recommended:**
- **PR A, sync core:** migration (remove settings write policies, `apply_push`, `sync_config`), the `sync-push` function, the local outbox, cursor, holding and conflict tables (local migration on both adapters), the push and pull engine in `packages/sync`, recording in the commit path, and the tests in section 6 against the local stack. No screens beyond what tests need.
- **PR B, screens and triggers:** S17 sync status (last synced, waiting count, paused, needs review, Sync now) on web and Android, the D8 triggers, Web Locks, and the E2E and Maestro tests.
- A stop after PR A for the owner to review.

---

## 4. Affected modules and files

| Area | Change |
|---|---|
| `supabase/migrations/2026111300xxxx_sync.sql` (new) | Drop settings insert and update policies; `apply_push`; `sync_config`; owner sequence watermark; `ID_TAKEN` check. |
| `supabase/functions/sync-push/` (new) | Deno function: auth, minimum format, scoped load, replay or baseline check, `apply_push` call. Import map for Zod. |
| `supabase/config.toml` | `edge_runtime` on (local only). |
| `packages/contracts` | Sync message schemas: outbox row, push batch, push result, pull page; error codes `POSTING_MISMATCH`, `ID_TAKEN`, `RETRY_LATER`, `FORMAT_TOO_OLD`. |
| `packages/domain` | `checkBaseline(record, entries, wallets)` for D2; field-level merge for settings and metadata (D5). Pure, no I/O. |
| `packages/sync` (new; in the ADR-009 package set, not created until now) | Push and pull engine, back-off and outbox ordering; ports only, no SDK imports. |
| `packages/application` | `syncNow`, sync status, link-time baseline; recording outbox rows in the commit path when linked. |
| `packages/data-access` | Local migration (SQLite and IndexedDB): `sync_outbox`, `sync_conflicts`, `sync_holding`, cursor in device-only `cloud.` meta (kept out of backups, as in EP-020). Supabase adapter: push call and paged pull. |
| `apps/web`, `apps/mobile` | PR B only: S17 status, triggers, Web Locks. |
| Docs | Catalog F-16.10, BACKLOG, CHANGELOG, DECISIONS, screen inventory (S17), `docs/architecture/sync-protocol.md` (message formats). |

**Migrations:** one cloud migration, one local migration on each adapter (new tables only; no existing row changes). The local schema version goes up; an older app refuses the newer database as today (ADR-018).

---

## 5. Risks and controls

| Risk | Control |
|---|---|
| Duplicate postings after a retry | Idempotency keys checked on the server; ids derived on the client; tests 3 to 6. |
| A pull skips a row | Pushes serialized per owner (D3, D4); cursor moved in the same local transaction as the page; test 8. |
| Silent overwrite of a financial edit | Version check on every row; parking (D5); test 9. |
| Client and server compute different postings | Same domain code in Deno and on devices; `POSTING_MISMATCH` writes nothing; test 7. |
| Lost data on an older app | Holding table and unknown entry types (D9); test 11. |
| Partial baseline upload | Pages are atomic and resumable (D7); test 12. |
| A local-only user affected | Recording only when linked; test 1 checks no outbox rows and no requests without a link. |
| Sync blocks the UI or local use | Sync runs outside React (ADR-015); local commits never wait for the network. |
| Accidental cloud access | Local stack URLs only, as in EP-019 and EP-020; no cloud project. |
| Timestamps differ between client and server replay | The replay takes the client's clock values as inputs, like ids; checked in test 7. |

---

## 6. Tests

**Domain and sync unit tests** (`pnpm test`): outbox ordering, back-off, baseline check (good and tampered aggregates), field-level merge cases, holding table round trip, cursor only moves with its page.

**Against the local stack** (`test:supabase`, Node, two in-memory devices per test):

| # | Case |
|---|---|
| 1 | Not linked: commits record no outbox rows; no request is made. |
| 2 | AT-04: device 1 offline makes changes, syncs; device 2 pulls; records, entries and balances equal on both and on the server. |
| 3 | OFFLINE-CHAOS-1 sync part, happy path: server entry ids and count equal local after sync. |
| 4 | Killed mid-push (stop after the server commits, before the client hears): the retry returns `IDEMPOTENCY_REPLAY`, posts nothing; counts equal. |
| 5 | Network dropped mid-push (before the server commits): the retry applies once. |
| 6 | Second sync sends nothing; second device matches entries and balances. |
| 7 | Tampered push (an entry amount changed): `POSTING_MISMATCH`, nothing written. |
| 8 | Two devices pushing at once: both applied, serialized; a pull after both sees every row. |
| 9 | Stale financial edit: `VERSION_CONFLICT`; the local change stays parked; the server row is unchanged. |
| 10 | Settings auto-merge: different fields merge; the same field is parked. |
| 11 | Older client: a pulled row of an unknown table lands in the holding table; an unknown entry type counts in the balance; the incomplete-report count includes it. |
| 12 | Baseline upload of 2,000 records, interrupted after a page, resumes without duplicates. |
| 13 | `ID_TAKEN` and `FORMAT_TOO_OLD` pause sync with their messages. |
| 14 | RLS still holds: user B's push cannot touch A's rows, and direct settings writes are now refused. |

**PR B:** web E2E (two browser contexts, Chromium and Firefox; WebKit cannot reach the local stack here) for AT-04 and S17 states in English and Arabic; Maestro: an Android device syncs with a second device simulated through the test API.

---

## 7. Commands to run

```
pnpm supabase start && pnpm supabase db reset
pnpm format:check && pnpm lint && pnpm typecheck && pnpm test
pnpm --filter @expense-planner/data-access test:supabase
node scripts/build-catalog.mjs --check
# PR B, plus:
pnpm --filter @expense-planner/web build:local-cloud && CLOUD_E2E=1 pnpm --filter @expense-planner/web test:e2e
pnpm --filter @expense-planner/web build && pnpm --filter @expense-planner/web test:e2e
~/.maestro/bin/maestro test apps/mobile/e2e/cloud-sync.yaml
```

## 8. Approval needed

- D1 to D11 as recommended, or changes to any of them.
- Network use: pulling the Supabase edge-runtime Docker image for the local stack (D1).
- No new npm dependency is planned. If PR A finds one is needed, it stops and asks.
