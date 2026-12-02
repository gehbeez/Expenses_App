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

# EP-039 verification: tags and events (PR B, screens)

Plan: docs/architecture/ep-039-pr-b-plan.md (approved 2026-12-02, B1 to B5). Run on 2026-12-02 in this container, branch `claude/project-thread-rwoi16`. This container has Chromium only and no Android emulator: Firefox, WebKit, the Android release build, the Maestro flows and the Android screenshots run on the owner's computer (B4) and are added below when done.

## Commands and results (this container)

| Command | Result |
|---|---|
| `pnpm -C packages/ui exec vitest run` | 206 passed. Navigation lists 23 screens (S29, S30); tag and event chips |
| `pnpm -C packages/application exec vitest run` | 411 passed, 1 skipped. New: S03 rows name their event, and a refund its original's |
| `pnpm -C apps/mobile exec jest` | 190 passed, 30 suites. New `events.test.tsx` (9): S29 list, detail (Gross and Refunds only with refunds), form; S30 counts, a rename onto a name in use refused, a tap opening S03 filtered; the S04 tag sheet (tick, add from search, chips) and the event sheet ("On this date" first, nothing preselected) |
| typecheck (`tsc --noEmit`) in application, ui, apps/web, apps/mobile; lint in apps/web and apps/mobile | pass |
| `pnpm -C apps/web build` | pass |
| Playwright, Chromium, `events.spec.ts` and `tags.spec.ts` (English and Arabic) | 4 passed. Offline: an event with a 100.00 budget and three expenses, two linked: S29 shows 75.00 net, 25.00 left and 75%; "See all" opens S03 with the same two rows, each marked; archive and delete (the count named) keep the transactions. Tags: add, tick on S04, count, a rename onto a name in use refused, rename, S03 filtered, delete. axe on S29 list, form and detail and on S30 |
| Playwright, Chromium, affected specs: `transactions`, `history`, `statistics`, `refunds`, `shell`, `a11y`, `layout` | 72 passed, 3 failed. The axe check on S03 and S19 (English) and the keyboard check on More and S04 also fail on the PR A merge commit (584b620) built in this container, so they are not caused by this PR. The visual baseline check fails because More has two new items; baselines are made on the owner's computer (EP-025) |
| `pnpm -s exec prettier --check` on the changed files | pass |

## On the owner's computer (B4)

Run on 2026-12-02 through Remote Control, in a separate worktree of this branch.

| Command | Result |
|---|---|
| `events.spec.ts`, `tags.spec.ts` and the affected specs, Firefox and WebKit | WebKit: no failures. Firefox: 13 timeouts under parallel load; all 13 passed rerun with `--workers=1`. 139 passed in the first run |
| Web visual baselines (More, 400 px) | only the two new rows changed; baseline updated |
| `pnpm -C apps/mobile run android:release` | BUILD SUCCESSFUL, installed (rebuilt after the fix below) |
| Maestro `tags.yaml` | failed first: S03 showed every transaction after a tap on a tag. Cause: Android S03 dropped the `person`, `tag` and `event` route parameters (fixed in 2e241ed, with a Jest test). After the fix: **pass**; the list shows only the tagged SAR 25.00 |
| Maestro `events.yaml` | failed first on the same cause; **pass** after the fix |
| Maestro `events-ar.yaml`, light and dark | **pass**, on the rebuilt app |
| Maestro `transactions-at01`, `s04-keyboard`, `s04-arabic`, `history`, `refunds` | **pass**, on the build before the fix (not rerun; the fix only adds three parameter names to S03) |
| Font scale 1.3: S29 list and detail, S30, the S04 event and tag sheets, English and Arabic | no label cut; long event names and Arabic buttons wrap |

Flow fixes (tests only, 6980156): `subflows/event-expense.yaml` ticks an existing tag before adding one (it had unticked the new one); `events.yaml` and `tags.yaml` return through the More tab, since Back from the Transactions tab goes to Home, and `tags.yaml` clears the deleted tag's filter at the end; `events-ar.yaml` no longer sets `SCHEME: light`, which overrode `-e SCHEME=dark` in this Maestro. The emulator was cold-booted twice (System UI not responding), not an app fault.

Screenshots: 27 in `docs/design/screenshots/ep-039` (English 7, Arabic 5 light and 5 dark, large text 10).

Seen in the run, not changed (for the owner):
- After "See all" on an event, or a tap on a tag, Back from Transactions goes to Home, and More then shows the list, not the event detail. Transactions is a tab, as for every drill-down since PR 2B.
- Transactions keeps a filter on a tag after the tag is deleted, until it is cleared.

## Not tested

- 200% text on web for the new screens.
- iOS.
