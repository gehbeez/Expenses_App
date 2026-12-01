# Batch 7 plan: EP-065 template archive and favourites, and EP-101 quick flicks on Android fields

Status: proposed, 2026-12-01. Needs the owner's approval before any code.

The owner asked to run both items together (2026-12-01). They share one PR; neither changes money, the ledger or reports.

## 1. EP-101: a quick flick that starts on a text field doesn't scroll (Android)

### What was measured (emulator, 2026-12-01, release build of `main` 99b51c2)

| Gesture (`adb shell input swipe`) | S04 Note, empty | S04 Note, with text | S04 Amount | S20 search | Background |
|---|---|---|---|---|---|
| Swipe, 300 to 400 ms | scrolls | scrolls | scrolls | scrolls | scrolls |
| Flick, 80 ms | | | | scrolls | |
| Flick, 40 ms | | | | **does not scroll** | scrolls |

So the defect is narrower than reported in EP-033. Ordinary swipes that start on a field work. Only a very quick flick is lost, the kind Maestro makes.

### Cause

React Native's `ReactEditText.onTouchEvent` (RN 0.88) tells its parents not to take the touch on `ACTION_DOWN`. It lets them take it again only on the first `ACTION_MOVE`, and only if the field itself can't scroll. The scroll view can start scrolling from the next move. A flick with one or two move events ends before that happens.

### Fix options

- **A. Record it and fix nothing now (recommended).** The cause is in React Native's own Android code, which this app takes prebuilt from Maven (`com.facebook.react:react-android`). A patch to the source in `node_modules` would have no effect.
- **B. Build React Native from source, with a one-line patch** (`pnpm patch`): only block the parent on `ACTION_DOWN` when the field can scroll. Android release builds would take much longer, and every Expo upgrade would have to carry the patch. Not recommended.
- **C. Our own native text field**, added through a config plugin: a subclass with the fix, registered as its own component. With the New Architecture this needs codegen and a C++ component descriptor, for every field in the app. Too much for a P2 gesture.

With A, the batch adds a note to `docs/design/UI-UX-GUIDELINES.md` (known platform limits). The Maestro swipes that start below fields stay. The finding is also checked by hand: you try a quick flick from a field on the emulator during the hands-on test, and on the Xiaomi phone in EP-025. If it is noticeable by hand, B or C comes back as its own plan. EP-101 is added to the backlog as P2, R2, with status "Recorded; no fix (platform)".

## 2. EP-065: template archive and favourites (F-03.06)

### Data

- Two optional fields on `Template`: `archivedAt` (timestamp or null) and `favourite` (boolean). An absent field means not archived and not a favourite.
- No migration and no `schemaVersion` change (ADR-018), as with the wallet fields in Batch 3 (D1). A test checks that a template without the fields still reads and saves, and that an older-shaped record keeps them.
- In the cloud, templates are one `jsonb` row each, so the database needs no change. Sync merges settings records field by field (EP-021), so archiving on one device and making it a favourite on another both apply.
- Backups carry the fields with the rest of the record. CSV and Excel never held templates.

### Behaviour

- **Archive** (in the S12 row menu and on S13) hides the template from the S12 list. This also hides it from S04's "Add from template" (which opens S12) and from "Make recurring" on a template, which also starts from S12. It posts nothing and changes no transaction or rule. A rule that came from it keeps its copied defaults and its `sourceTemplateId`.
- **Restore** brings it back. **Delete** stays available for both active and archived templates, with the existing confirmation.
- **Favourite:** a star button on each S12 row (48 px target) with the spoken name "Favourite" or "Remove from favourites". Favourites come first, and within each group the chosen sort applies (recent use or name).
- **Archived section:** "Archived (n)" sits closed at the end of S12. Search and the type filter apply to it as well. Archived rows offer Restore and Delete, not Use.
- A link that opens S04 with an archived template, such as an old bookmark, opens it with a notice and a Restore link. It doesn't fail.
- The favourite flag and the archive date never change `lastUsedAt` or `useCount`.

### Affected modules

`packages/contracts` (template schema), `packages/application` (`templates.ts`: list, archive, restore, favourite; S04 loader notice), `packages/data-access` (round-trip tests on SQLite and IndexedDB), `packages/ui` (messages in English and Arabic), `apps/web` (S12, S13, S04 notice), and `apps/mobile` (the same screens).

### Tests

- Application: list order (favourites first under both sorts), the archived section with search and type, archive and restore are idempotent, a favourite toggle that changes nothing commits nothing, no ledger entry or transaction changes, a rule from an archived template keeps working, and the archived-template S04 notice.
- Data access: both adapters keep the new fields and still read templates without them.
- Sync: archive on one device and a favourite on the other merge, in a unit test of the field merge. The cloud test on the local stack runs only if the merge code changes.
- Web: `apps/web/test/templates.spec.ts` gains archive, restore, favourite order and the hidden-from-Use checks, in Chromium, Firefox and WebKit, English and Arabic.
- Android: `apps/mobile/e2e/categories-templates.yaml` gains the same steps. An Arabic step is added if there's room in the flow.
- Screenshots of S12 (favourites and the archived section) in English and Arabic, light and dark, on phone and desktop. This is the look-and-feel gate (R14).

### Commands

`pnpm turbo run lint typecheck test`, `node scripts/build-catalog.mjs --pdf` then `--check`, `pnpm --filter web build`, Playwright `templates.spec.ts` in three browsers, the Android release build and Maestro `categories-templates.yaml`. Only the affected specs and flows run, unless you ask for the full suites (Batch practice).

### Risks

- An older app on a second device sees the template as active, because it ignores the fields. That matches how the wallet classification fields behave.
- The S12 row grows by one button. It's checked at 320 px and at 200% text.

## 3. Decisions for the owner

- **D1:** one PR for both items, committed in steps. *Recommended.*
- **D2:** EP-101 option A: record it, no native fix now, and check by hand. *Recommended.* B or C only if you can feel it by hand.
- **D3:** a favourite star on each S12 row. The alternative is a menu item only.
- **D4:** archived templates in a closed "Archived (n)" section at the end of S12. The alternative is a filter choice.
- **D5:** Delete stays available for active and archived templates.
- **D6:** favourites first, then the chosen sort within each group.
