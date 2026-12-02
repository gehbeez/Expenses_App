# EP-039 verification: tags and events (PR A, core)

Plan: docs/architecture/ep-039-plan.md (approved 2026-12-01, D1 to D11; ADR-045 accepted). Run on 2026-12-01, branch `claude/project-thread-rwoi16`, PR #86. PR A has no screens; S29 Events, S30 Tags and the S04, S05, S03 and S10 changes follow in PR B.

## Commands and results

| Command | Result |
|---|---|
| `pnpm -C packages/contracts exec vitest run` | 53 passed. The tag and event shapes, the event's date order and its budget's amount and currency together; the stored-schema snapshot gains `tags` and `events` (version 1) |
| `pnpm -C packages/domain exec vitest run` | 416 passed. New `tagsEvents.test.ts` (12): normalized names give one id per owner and name; event figures net of refunds per currency, with gross, refunds and budget use that stops at 0%; a transaction counted once; tag and event filter facets, where a refund follows its original |
| `pnpm -C packages/data-access exec vitest run` | 24 passed. Conformance on SQLite for both repositories (create, revive, rename onto a name in use refused, delete tombstones the links); migration 17 adds only the two empty tables and keeps existing rows |
| `packages/data-access`: IndexedDB conformance in Chromium (`browser/conformance.spec.ts`) | passed (55 cases). Firefox and WebKit are not installed in this environment |
| `pnpm -C packages/application exec vitest run` | 410 passed, 1 skipped. New `tagsEvents.test.ts` (13): labels saved with a new record post nothing and do not show Edited, a later change does; refunds follow the original; S03 and S10 tag and event filters; CSV and Excel `tags` and `event` columns, escaping `;` and `\`; a round trip into an empty profile creates the tags and events by name; backup format 5 restores them, and a format 2 file restores with none |
| `pnpm -C packages/ui exec vitest run` | 205 passed |
| `pnpm -C apps/mobile run test` (Jest) | 181 passed, 29 suites |
| `apps/web`: `pnpm -s build`, then Playwright `data`, `backup`, `history`, `transactions`, `statistics` specs, Chromium | 39 passed |
| `pnpm -C packages/data-access run test:supabase` (local stack) | 25 passed. RLS on `tags` and `events` (owner only, read-only for clients); the EP-100 schema guard (test 13) finds no extra unique index and no index twice |
| `pnpm -C packages/sync run test:supabase` (local stack) | 36 passed, 1 skipped (19, run only on request). New test 22: the same tag made on two devices before either syncs is one record with no review; an event and its links reach the second device and post nothing; a rename reaches the other device; a link whose tag never reached the server is refused and nothing of it is written |
| `pnpm -C packages/sync exec vitest run` | 9 passed |
| typecheck and lint in contracts, domain, data-access, application, ui, sync, apps/web, apps/mobile | pass |
| `pnpm -s format:check` | pass for the changed files |
| `node scripts/build-catalog.mjs --pdf`, then `--check` | current: 188 features, all references resolve |

`pnpm -s turbo run …` fails in this environment ("Exec format error"), so each package's scripts were run directly. The edge function needed this environment's proxy certificate to fetch `zod` (`supabase functions serve --env-file` with `DENO_CERT`, a local file not committed); no code or configuration change.

## Not tested

- **Screens:** none in PR A. They come in PR B, with Maestro flows, screenshots and 200% text.
- **IndexedDB in Firefox and WebKit:** browsers not installed here; CI's web job covers Chromium.
- **The full web E2E run in three browsers and the full Maestro suite:** with the screens (PR B).
- **An older app receiving tags and events:** not run against a real older build. Its pull keeps rows of tables it does not know (ADR-018), as with goals (EP-095).
- **iOS.**
