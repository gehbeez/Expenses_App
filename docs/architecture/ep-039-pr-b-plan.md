# EP-039 PR B plan: tags and events, screens

Status: proposed for the owner's approval, 2026-12-02. Parent plan: docs/architecture/ep-039-plan.md (approved 2026-12-01, D1 to D11; ADR-045 accepted). PR A (the core) merged as PR #86 on 2026-12-02.

PR B adds the screens on web and Android. It changes no stored data, no ledger rule and no report figure: every figure it shows comes from what PR A built (`eventList`, `eventDetail`, `eventChoices`, `tagList`, the `tagIds` and `eventIds` facets on S03 and S10, and the S04 form's `tagIds` and `eventId`).

## 1. Scope

### S04 Add and edit (income and expense only, D3)
- "More details" gains two rows: **Tags** and **Event**. It still starts closed for a new entry, and opens when a tag or event is set (as for priority and person, Phase 2D).
- **Tags:** a row that opens the shared picker sheet (bottom sheet on phones, dialog on desktop) with a search, a checkbox per tag, and "Add tag "…"" when the search matches no tag. Chosen tags show as chips under the row, each with a remove button.
- **Event:** a one-choice picker with "No event" first, then the events whose dates cover the transaction date under "On this date", then the others (D11). Nothing is preselected. An archived event shows only when the record already has it.
- Refunds, transfers, templates and recurring rules show neither row (D3, D8). A refund's detail names its original's event.

### S05 detail
- A **Tags** line (chips) and an **Event** line (a link to S29 detail), only when set. A refund shows its original's event and tags, marked "From the original".

### S03 Transactions and S19 filters
- A row linked to an event shows the event name as a mark, beside the existing marks. Tags show on S05 only, to keep rows short (parent plan).
- S19 gains **Tags** and **Events** check lists, shown only when the profile has any (as People is today). Chips come from the shared `historyChips` in `packages/ui`.

### S10 Statistics
- **Tags** and **Events** check lists beside Wallets and Categories, shown only when any exist. Totals then count only matching records (PR A notes).

### S29 Events (new, under More after Savings goals)
- **List:** Current and upcoming, then Past, then a closed "Archived (n)" section (as S12, Batch 7 D4). A row shows the name, dates, net spent in the budget's currency (or the first currency) and, with a budget, a progress bar.
- **Detail:** a balance card with net spent, the budget and what is left or over, and a progress bar that stops at 0% (D6). Gross and Refunds lines show only when refunds exist (as S02, S08 and S10). Each other currency gets its own small card, never converted (ADR-001). Income linked to the event shows as its own line. Then spending by category (ranked rows with the category's icon and colour), participants, and the newest 5 linked transactions with "See all (n)" opening S03 filtered to the event. Actions: Edit, Archive or Restore, Delete.
- **Editor:** name, start date, optional end date, optional note, optional budget (amount and currency) and participants (people check list). Errors focus the first invalid field (EP-071).
- **Delete** asks first and says how many transactions lose the link; nothing posts (ADR-045).

### S30 Tags (new, under More after Events)
- A list with each tag's transaction count (posted only, PR A notes), a search when there are more than 10, and Add tag. A tap opens S03 filtered to the tag. The row menu holds Rename and Delete; a rename onto a name in use is refused with a message; Delete asks first and names the count.

### Everywhere
- English and Arabic, light and dark, phone and desktop, 200% text (web) and font scale 1.3 (Android). Shared components only (ADR-035, ADR-040); no new dependency.
- New screen ids S29 and S30 in both screen inventories.

## 2. Decisions for the owner

| # | Question | Recommended | Alternative |
|---|---|---|---|
| B1 | Choosing tags on S04 | The shared picker sheet with search and check boxes, "Add tag" from the search, chosen tags as chips | A text field where tags are typed separated by commas |
| B2 | Event detail figures | Balance card plus category rows, no chart | Also a category donut, as on S10 |
| B3 | Linked transactions on S29 detail | The newest 5, then "See all (n)" to S03 filtered | Only a "See transactions (n)" link |
| B4 | Where Firefox, WebKit and Android run | On your computer through Remote Control: the affected web specs in Firefox and WebKit, the Android release build, the new and affected Maestro flows and the Android screenshots. This container has Chromium only and no emulator | Chromium here only; you check Firefox, WebKit and Android by hand |
| B5 | Testing scope | The new and affected web specs in three browsers and Maestro flows; the full suites only if you ask (as for EP-066) | The full web E2E run in three browsers and the full Maestro suite |

## 3. Affected modules and files
- `packages/ui`: messages (English and Arabic), `historyChips.ts` (tag and event chips), `navigation.ts` (S29 and S30 in `MORE_ITEMS`, with Lucide icons already in the set).
- `apps/web/src`: `transactions` (S04 More details, S05), `history` (rows, `FilterSheet`), `statistics`, new `events` (list, detail, editor) and `tags`; routes `app/more/events`, `app/more/tags`.
- `apps/mobile`: the same screens; new routes `event.tsx`, `event-edit.tsx` and `tags` under More.
- Tests: new web specs `events.spec.ts`, `tags.spec.ts`; affected specs `transactions`, `history`, `statistics`, `refunds`, `more`; Jest screen tests; Maestro `events.yaml`, `events-ar.yaml`, `tags.yaml`, then `transactions-at01`, `s04-keyboard`, `s04-arabic`, `history`, `refunds`.
- Docs: `docs/ep-039/verification.md`, screenshots under `docs/design/screenshots/ep-039`, both screen inventories, catalog (F-10.01 to F-10.03, F-11.01, F-11.02 to Implemented once merged with tests passed), BACKLOG (EP-039 Done), CHANGELOG, DECISIONS (implementation notes).

## 4. Risks
1. **S04 gets longer.** Both rows sit in the closed "More details"; the Android fixed Save bar (Phase 2D) keeps Save in view. `s04-keyboard` runs again.
2. **A figure on S29 differs from S03 filtered to the event.** The web and Android tests compare the S29 net with the S03 filtered list for the same data, including a refund in a later month and a split expense.
3. **Batch 8 overlap.** Batch 8 (Home "Coming up" and Customize) exists only on your computer. PR B does not touch Home, but both add items to More; whichever merges second resolves the menu order.
4. **Arabic labels cut on Android** (seen on S11 and goal buttons). New labels are checked on the emulator in Arabic at font scale 1.0 and 1.3.

## 5. Commands
- Here: `pnpm -C packages/ui test`, `pnpm -C apps/web typecheck lint`, `pnpm -C apps/mobile typecheck lint test`, `pnpm -C apps/web build`, then the new and affected Playwright specs in Chromium with the local config; `pnpm -s format:check`.
- On your computer (B4): the same specs in Firefox and WebKit, `pnpm -C apps/mobile run android:release`, the Maestro flows above, and the screenshots.
- `node scripts/build-catalog.mjs --pdf`, then `--check`.

One PR, committed by screen group, opened as a draft and marked ready once the checks pass; merged only with your approval.
