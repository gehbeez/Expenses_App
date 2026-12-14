# Expense Planner — AI Coding Agent Instructions

## Source of truth
Read `Expense_Planner_AI_Ready_Development_Blueprint_v1_0.docx` before implementation. This file defines the implementation contract and execution rules. Where the blueprint is ambiguous, record an ADR and ask for a product decision rather than inventing irreversible financial behavior. Never use screenshot sample names, phone numbers, or amounts as seed data.

## Accepted decisions (binding)
ADR-001 to ADR-028, ADR-030, ADR-035 to ADR-038, ADR-040 to ADR-050 and ADR-032 are accepted and ADR-029, ADR-031, ADR-033, ADR-034, ADR-039 and ADR-051 are proposed; all live in `docs/adr/`; `DECISIONS.md` records the release decisions (cloud sync and web both ship in R1). Do not change an accepted ADR. If one seems wrong or incomplete, stop and propose a superseding ADR for the product owner. `BACKLOG.md` is the current backlog (v1.1) and replaces any earlier version. The Technical Specification v1.1 that ADR-001 to ADR-009 cite is a missing reference (see DECISIONS.md, 2026-11-05); do not reconstruct it.

## Product and stack
Build an offline-first personal finance app for Android, iOS and Web, with optional cloud sync. Use a TypeScript monorepo (pnpm workspaces + Turborepo): `apps/mobile` (Expo/React Native), `apps/web` (Next.js), `apps/admin` (Next.js); `packages/domain`, `packages/contracts`, `packages/application`, `packages/data-access`, `packages/sync`, `packages/ui`, `packages/test-fixtures`, `packages/config` (package set per ADR-009 and ADR-014: validation is merged into contracts, ui-tokens into ui; domain may import only types from contracts; application holds the use cases and may import only domain and contracts; both enforced by dependency-boundary lint rules); `supabase/migrations`, `supabase/functions`, `docs/adr`. Use Supabase PostgreSQL, Auth, Storage and Row-Level Security. Mobile persistence: SQLite. Web persistence: IndexedDB (do not assume SQLite works in all browsers). Zod for input validation. Select a maintained data access adapter for each runtime and pin its version; the domain layer must not import Supabase, Expo, Next.js or storage SDKs.

## Mandatory architecture
- Keep all financial calculations in pure, deterministic, independently tested domain functions.
- Monetary values must use integer minor units and explicit currency codes, or exact decimal representations for currencies with nonstandard scales; never binary floating point for amounts.
- Ledger postings are immutable once committed; edits create revisions/reversal-and-replacement entries, with idempotency keys. Do not directly mutate cached wallet balances from UI components.
- Every persisted object uses UUID, owner scope, created/updated timestamps, schema version, deletion tombstone and sync metadata where applicable.
- Implement local-first repositories with adapters: mobile SQLite, web IndexedDB, cloud Supabase. Screens access repositories/services only.
- Sync is opt-in; local-only usage must never require authentication or connectivity. Separate pending mutation queue, push/pull cursors, retries, idempotency, schema migration and conflict policy. Never silently overwrite financial transactions after concurrent edits.
- Account linking and device migration must explicitly handle preexisting local data and duplicate detection. A logout must not inadvertently delete local data.
- RLS is mandatory on all user-owned cloud tables and storage objects. Admin permissions must be server-enforced, not just hidden in UI. Never expose service-role keys in clients.
- Attachments stored locally first, optionally encrypted and uploaded with private access policies. Avoid collecting unnecessary personal information.
- Arabic RTL and English LTR must work throughout; avoid direction-dependent hard-coded layouts. Default currency configurable; do not infer exchange rates.

## Proposed repository contracts
`WalletRepository`, `TransactionRepository`, `CategoryRepository`, `BudgetRepository`, `TemplateRepository`, `ContactRepository`, `DebtRepository`, `AttachmentRepository`, `SettingsRepository`, `SyncRepository`; expose typed query and command methods, transaction boundaries, pagination and stable ordering. Define commands and events in `packages/contracts`; implement use cases in `packages/application` (ADR-014).

## Development workflow
1. Read blueprint and backlog. Confirm blockers and create ADRs for choices not specified.
2. Implement only the next unblocked backlog item. State affected modules, migrations, risks and tests before coding.
3. Add tests for happy path, validation, duplicate commands, offline behavior, currency rounding and failure/retry cases.
4. Run typecheck, lint, unit tests, migration tests and applicable E2E tests. Report exact commands and results; never claim tests passed if not run.
5. Update docs, change log and backlog status. Commit changes in small, reviewable increments.
6. Do not deploy, change production data, or enable paid services without explicit approval.

## Acceptance gates
- Offline CRUD and dashboard remain usable without a network connection.
- Income/expense/transfer/adjustment ledger invariants hold, including reversal and duplicate retry.
- Cross-device sync converges without duplicate postings; unresolved financial conflicts are visible and safely blocked.
- A second user cannot read/write another user's rows, receipts or admin operations.
- Android, iOS and responsive Web support Arabic/English, accessibility labels and error/empty/loading states.
- Every delivered screen has traceable screen ID (S01–S20, and S21 onward for dashboards; see `docs/design/SCREEN-INVENTORY.md` and `docs/architecture/screen-inventory.md`) and relevant test IDs AT-01–AT-10 from the blueprint.

## Explicit non-goals unless separately approved
Direct bank connectivity, real-money transfers, AI-generated financial advice, public social features, automated FX fetching, production subscription billing and shared family ledgers.

## Product decisions to escalate before implementing irreversible logic
The items below are now covered by accepted ADR-001 to ADR-008. Escalate only anything NOT covered by an ADR.
Opening balance semantics; transfer fee accounting; debt settlement ledger posting; default budget rollover; time zone/date boundary; FX conversion policy; cross-device concurrent financial edit policy; admin access to financial data; encryption and backup recovery design. Document provisional defaults as assumptions, never as confirmed requirements.

## Master Feature Catalog (mandatory, living reference)
`docs/product/EXPENSE-PLANNER-MASTER-FEATURE-CATALOG.md` is the requirements baseline and the source of truth. Whenever a feature is added, implemented, modified, tested, merged, deferred, removed or reclassified, or an ADR affects it:
- Update its entry, in the same PR where practical, then run `node scripts/build-catalog.mjs --pdf`. CI runs `--check`, so a stale catalog fails.
- Mark a feature Implemented only when its code is merged into `main` and its required tests have passed. Otherwise state where the code is: local branch, open PR, or `main`.
- Update as needed: backlog and roadmap, `DECISIONS.md` and ADRs, `docs/design/SCREEN-INVENTORY.md`, design documents, open PRs and critical defects in the progress dashboard, and the Change History with date and commit.
- After each relevant merge, republish the private review page with `--fragment <file> --ref <source text>`. It does not update by itself. Never publish the catalog publicly without approval.
- A change to an approved requirement needs the owner's approval and raises the catalog version.

## Status reporting and approval protocol
Work on exactly one backlog item at a time, and follow this loop for every item:
1. **Plan first.** Before writing code, state: the backlog ID, affected modules and files, migrations, risks, the tests you will add, and the exact commands you will run. Then stop and wait for the product owner to approve the plan.
2. **Implement** only what the approved plan covers. If you find something outside scope or a conflict with an ADR, stop and report it instead of working around it.
3. **Verify.** Run typecheck, lint and tests. Never report a test as passed unless you ran it in this session.
4. **Report** in this format:
   - Backlog ID and result: Done / Blocked / Partly done
   - Files changed
   - Commands run, each with its real result (pass/fail and counts)
   - What was NOT done or NOT tested, and why
   - Assumptions or open questions for the product owner
5. **Commit** in small steps with a clear message, then wait for approval before starting the next item.

Ask before: installing a new dependency not in the stack above, deleting files, changing an accepted ADR, creating any cloud account or project, or running any command that touches the network beyond package installation.
