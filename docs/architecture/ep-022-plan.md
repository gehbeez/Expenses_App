# EP-022 plan: conflict review and resolution, with EP-084 (refund annotate)

**Backlog IDs:** EP-022 (P0, R1), EP-084 (P1, R1, added 2026-11-14)
**Status:** Approved by the product owner on 2026-11-14 (D1 to D12 as recommended). PR A merged (PR #52, 2026-11-14); PR B merged (PR #53, 2026-11-15). Done.
**Governing ADRs:** ADR-007, ADR-020, ADR-025, ADR-027, ADR-037; ADR-039 (proposed with this plan); ADR-008 (local stack only).
**Depends on:** EP-021 (PRs #49 and #50, merged 2026-11-14).

---

## 1. Goal and done-when

When two devices change the same record before syncing, nothing is overwritten silently, balances on every device follow one agreed version, and the person whose change was refused sees it and chooses what happens.

**EP-022 done when** (backlog and AT-03):

1. AT-03: two devices edit one transaction offline, then sync. The second push is refused, the refused change is visible on that device, and no financial edit is lost or applied over the other.
2. While a conflict is open, the balances, reports and budgets on both devices are the same (D1) and equal the server's ledger.
3. A category clash asks the user to choose and changes no balance (ADR-020).
4. A note or priority change on one device and a different metadata change on the other merge without asking (ADR-007, ADR-020).
5. Resolving posts through the normal commands, syncs like any change, and keeps both originals in the audit trail.
6. S02, S03, S05, S07, S08 and S10 show the conflict as D10 says.
7. `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `test:supabase`, the catalog check, the full web E2E, the cloud E2E and the affected Maestro flows pass.

**EP-084 done when:** a note edit on a refund, or a category edit on an unlinked refund, posts no ledger entry, shows Edited and syncs as a metadata change; an amount, wallet or date change still reverses and reposts; reversal entries already made by earlier note edits stay as they are.

---

## 2. What the code does today (found by reading it, 2026-11-14)

- A refused push (`VERSION_CONFLICT`, or `REJECTED` such as an over-refund) is parked in the outbox. A pulled server version of a record with a local change waiting goes to a `conflict` item. S17 counts both as "need review".
- **A gap in balances.** The pull still appends the other device's ledger entries for that record. The device whose change was refused then holds its own REVERSAL and replacement and the other device's, so the original is reversed twice. Example: a 100 expense, edited to 80 on device A and to 90 on device B. B syncs first. A's wallet now shows −170 for that record instead of −90. The EP-021 plan accepted that the two devices could show different balances. This one is wrong on its own. Test 1 below reproduces it before the fix.
- A metadata-only annotate on a financial record that meets a newer server version is parked, not merged.
- A refund's note or category edit goes through `refund.revise` and reposts (DECISIONS.md, 2026-11-06).

---

## 3. Decisions for the owner

### D1. Which version counts while a conflict is open
**Recommended: the server's version (the one already synced) counts everywhere** (balances, reports, budgets and category totals), on every device, until the user resolves the conflict. The refused change is held aside and counts nowhere. This reads ADR-007's "a conflicted revision is excluded from balances" and ADR-020's "reports keep using the last agreed category" as the synced version, so all devices agree.
Alternative: use the version both edits started from. Rejected, because the device that synced first would show different figures from the other.

### D2. How the refused change is held aside
**Recommended:** the device sets its record back to the server's copy and keeps its own version in the conflict item. Its own entries from the refused change stay in the ledger (ADR-002) but are listed as held out (`sync.heldOutEntries`, stored with the data so backups carry it, like `sync.unknownEntryDates`). Balances, daily wallet totals (ADR-037, rebuilt for the wallets and days affected), reports and S07 history skip them. No database migration.

### D3. Who sees the conflict
**Recommended:** only the device whose change was refused. The other device already shows the agreed version and has nothing to decide. Showing it on every device would need conflicts stored on the server and a new cloud table: not in R1.

### D4. Ways to resolve a financial conflict
**Recommended:** the review shows both versions, field by field:
- **Keep the synced version:** drop my change. Its entries stay held out.
- **Use my version:** a new revise from the synced version to my values. It posts REVERSAL and replacement entries and syncs normally.
- **Edit:** opens S04 on the synced version, prefilled with my values.
- When the synced version is voided, "Use my version" becomes **Add as a new transaction** (S04 prefilled, a new record), because a voided record cannot be revised. When mine is the void, "Use my version" voids it.

Each choice is a normal command with its own idempotency key. The refused change stays in the audit trail through its held-out entries and a `record_revisions` row.

### D5. Same result on both sides
**Recommended:** when both versions agree in every ledger field (both voided, or the same edit), the device keeps the synced version without asking and merges the metadata as in D6. Nothing is shown.

### D6. Metadata clashes (ADR-020)
**Recommended:** a note or priority change merges with the other device's change when they touch different fields. The device sends its annotate again on the synced version, with only the fields it changed. When both changed the same field, the review offers "Keep the synced value" or "Use mine". Balances never change.

### D7. Category clashes (ADR-020)
**Recommended:** always reviewed, with the synced category counting meanwhile (D1). A category and a metadata change together: the metadata merges as in D6, and the category goes to review.

### D8. Refused new records and other refusals
**Recommended:**
- A new record the server refused (for example two refunds that together refund more than the expense) is shown as "Not synced", counts nowhere (held out as in D2), and offers **Change it** (S04) or **Discard**. Discard removes it from this device only. It never reached the server, so nothing posts. Its entries stay held out.
- `POSTING_MISMATCH` and `VALIDATION_ERROR` point to a defect. They are shown as "Couldn't sync this change", with **Discard** only.
- `ID_TAKEN` and `formatTooOld` keep pausing sync, as now.

### D9. Later changes to the same record
**Recommended:** resolving covers the record as a whole. Later outbox items that write the same record are folded into the resolution (dropped once it posts), so they do not each conflict in turn.

### D10. Where it shows
**Recommended:**
- A review list inside S17 (`/more/sync/review` on web, `more/sync/review` on Android). No new screen id: S01 to S20 are fixed and S21 onward are dashboards.
- A banner on S02, S03, S07, S08 and S10 while any conflict is open: "Some changes need your review. Figures use the synced version." It links to the list and can't be dismissed.
- On S03 a "Needs review" mark on the row, and on S05 both versions with the D4 choices.
- English and Arabic texts. The review list follows ADR-035 and existing components only.

### D11. EP-084: refund annotate (ADR-039, proposed with this plan)
**Recommended:** ADR-039 supersedes ADR-025 in part. A new `refund.annotate` command changes a refund's note, and an unlinked refund's category (a linked refund takes its category from the original), with the usual idempotency key and version check, and posts nothing. S04's refund form uses it when only those fields change. A mixed edit stays one `refund.revise`. Reversal entries already posted by earlier note edits stay. Refund metadata clashes then follow D6, and category clashes D7.
ADR-025 is accepted, so it is not edited.

### D12. Pull requests
**Recommended: two PRs in turn, with a stop after PR A**, as for EP-021. This is an exception to "one PR per sync item" (2026-11-07):
- **PR A, core:** the balance fix (D2), conflict model and resolution use cases (D1, D4 to D9), and EP-084 with ADR-039. Tested against the local stack, with no screens beyond the S17 count.
- **PR B, screens:** the review list, S05 comparison, banners and S03 marks (D10), web and Android, E2E and Maestro.

---

## 4. Affected modules

| Module | Change |
|---|---|
| `packages/contracts` | `refund.annotate` command schema; conflict item and resolution schemas in `sync.ts`; `HELD_OUT_ENTRIES_META`. |
| `packages/domain` | `refund.annotate` in the ledger (posts nothing); ledger-field comparison for D5; held-out entries skipped in balance folds. |
| `packages/sync` | Engine: on a refused or conflicting financial change, set the record back to the server's copy and hold out its entries; D5 auto-resolve; D6 annotate rebase; D9 folding. Server check: `refund.annotate` replay (it reuses the domain code). |
| `packages/application` | `conflictsOf`, `resolveConflict` (keep synced, use mine, discard), refund annotate in the refund use cases; sync status counts. |
| `packages/data-access` | Held-out entries in ledger loading, daily totals rebuild (ADR-037), history and report reads; conflict items with both versions. No schema migration expected; if one proves needed, I stop and ask. |
| `supabase/` | No migration expected: the server already refuses. `sync-push` gains `refund.annotate` through the shared domain code. |
| `apps/web`, `apps/mobile` | PR A: S04 refund form uses annotate. PR B: D10 screens and texts. |
| Docs | ADR-039, `sync-protocol.md`, BACKLOG, `backlog.csv`, CHANGELOG, DECISIONS, catalog (F-16.10 / the EP-022 and EP-084 entries), screen inventory (S17 review). |

## 5. Risks

| Risk | Mitigation |
|---|---|
| Held-out entries missed by one reader (balance, daily totals, reports, history) | One shared filter in the ledger loader; a test per reader comparing with the server's sum. |
| Daily totals (ADR-037) drift after holding out | Rebuild for the affected wallet days in the same transaction; existing "totals behind ledger" rebuild as a backstop. |
| A resolution itself conflicts (third device) | It is a normal change: it parks and reviews again. Test 8. |
| Refund annotate in an older app | An older app does not know the command. It can only receive the record and its processed command, both of which it already stores. No ledger entries, so balances stay right. |
| Scope growth into server-side conflicts | D3 keeps it on the device. |

## 6. Tests

Against the local Supabase stack where they involve the server; each in English and Arabic where a screen is involved.

| # | Case |
|---|---|
| 1 | The section 2 example (100 → 80 and 90): fails before the fix; after it, A's balance is −90, equal to B's and to the server's sum. |
| 2 | Keep the synced version: balances unchanged, my entries held out, nothing more sent. |
| 3 | Use my version: one revise posts, syncs, and both devices end at −80. The audit trail holds both originals. |
| 4 | Edit against a void, and void against an edit (D4). |
| 5 | D5: both voided, and the same edit on both: no review item; balances match. |
| 6 | D6: note on A and priority on B merge; the same note field on both goes to review; no ledger entries. |
| 7 | D7: category clash goes to review; reports use the synced category; balances unchanged. |
| 8 | A resolution that conflicts again with a third change. |
| 9 | D8: two refunds over the expense: the second is "Not synced", counts nowhere; Change it and Discard. |
| 10 | D9: two later edits to a conflicted record resolve together. |
| 11 | Held-out entries: daily totals, S07 history, S02, S08 and S10 equal the server's figures; a backup and restore keeps them held out. |
| 12 | Retries: a resolution sent twice posts once (IDEMPOTENCY_REPLAY). |
| 13 | EP-084: refund note edit posts nothing; linked refund category is not editable; mixed edit reposts; server replays `refund.annotate`. |
| 14 | Local-only profiles: nothing changes, no held-out list, no banner. |
| 15 | PR B: web E2E for the review list, banner and S05 comparison (Chromium, Firefox, WebKit where the local stack is reachable); Maestro flow for one conflict on Android. |

## 7. Commands

```
pnpm format:check && pnpm lint && pnpm typecheck && pnpm test
pnpm supabase start && pnpm supabase db reset
pnpm --filter @expense-planner/sync test:supabase
pnpm --filter @expense-planner/data-access test:supabase
node scripts/build-catalog.mjs --check
cd apps/web && pnpm test:e2e && CLOUD_E2E=1 pnpm test:e2e          # PR B
maestro test apps/mobile/e2e/cloud-sync.yaml apps/mobile/e2e/conflict-review.yaml   # PR B
```

No cloud project, no new dependency, no network use beyond the local stack already pulled.
