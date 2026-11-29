# EP-096 plan: Hijri dates (display only)

- Backlog: EP-096 (P2, R2), F-18.02. Roadmap R10 (2026-11-15): display only, beside the Gregorian date, as a setting; stored dates do not change. ADR-005 (Gregorian calendar in v1) stays: nothing about stored dates, periods or reports changes.
- Acceptance (F-18.02): every date shown can show its Hijri date in English and Arabic; stored dates, filters and monthly reports are unchanged.
- Order: after EP-066 (PR #75, waiting for the owner's hands-on test). EP-067 waits for its spike S1.
- Status: proposed, waiting for the owner's approval. No application code is written before it.

## 1. Scope

### What the user can do
- **S16, Financial preferences (or General, D3):** a new "Hijri dates" switch, off by default. When it is on, every date the app shows gets its Hijri date beside it.
- Examples, English: "29 Nov 2026 · 19 Jumada II 1448 AH"; Arabic: "29 نوفمبر 2026 · 19 جمادى الآخرة 1448 هـ" (Western digits, ADR-011).

### Where it shows (D4)
All dates go through a few functions in `packages/ui/src/locale.ts` (`formatLocalDate`, 76 call sites; `formatDateTime`, 22; `formatDayHeading`, 2). With the switch on, these add the Hijri date:
- record dates: S03 day headings and rows, S05, the refund detail, S07 history, S15 due dates and payments, S20 rule and occurrence dates, Upcoming and the S20 calendar's selected day, S17 last sync and the review list, S28 goal dates, S16 last export and last backup, history chips (S19);
- S04 and other date fields: the field stays a Gregorian date input; the Hijri date shows under it as a hint;
- reminder notifications (EP-033), which name a date.

Not changed, by design:
- **Month labels** ("November 2026") on S02, S08 and S10, and **chart axis labels** ("4 Nov"): a Gregorian month spans two Hijri months and an axis label has no room, so they stay Gregorian.
- **S20 calendar grid:** day cells keep the Gregorian day number; the selected day's heading shows both.
- **Date pickers and inputs:** Gregorian only (the native Android picker and the browser's `datetime-local`).
- **Stored data, CSV, Excel and backups:** unchanged; no Hijri column.
- **Periods, filters, budgets, reports, "This week":** unchanged (ADR-005).

### What is stored
- One profile setting, `display.hijri` (`on` or absent), in the settings table like the start of week (Batch 4, D5). It syncs with the other settings records. No migration, no schema change.

## 2. Decisions for the owner

- **D1: how the Hijri date is worked out (recommended: a table in our code).** The Saudi Umm al-Qura calendar is a published table of month lengths, not a formula. Options:
  - **A (recommended):** a compact table of Umm al-Qura month starts for 1356 to 1500 AH (14 March 1937 to 16 November 2077), about 1,800 months packed into a few KB, in `packages/ui`, generated once from Node's ICU (`islamic-umalqura`) by a script kept in the repository, and checked by a test that compares every day in the range with Node's ICU. Web and Android give the same answer, and Android does not depend on Hermes' `Intl` (which already lacks `DisplayNames` and `PluralRules`). Dates outside the range show no Hijri date.
  - B: `Intl.DateTimeFormat` with `calendar: 'islamic-umalqura'` on both platforms. Less code, but Hermes support for the calendar option on Android is unproven and would need a spike; browsers may differ.
  - No new dependency in either case.
- **D2: Umm al-Qura, with no day adjustment.** No "±1 day" setting for local moon sighting.
- **D3: where the switch sits:** S16 General, beside language (recommended), not Financial preferences, as it changes no figure.
- **D4: the list of places above**, including month labels and chart axes staying Gregorian, and the calendar grid keeping Gregorian day numbers.
- **D5: format:** Gregorian first, then " · " and the Hijri date with the full month name and "AH" / "هـ". English month names as ICU spells them: Muharram, Safar, Rabiʻ I, Rabiʻ II, Jumada I, Jumada II, Rajab, Shaʻban, Ramadan, Shawwal, Dhuʻl-Qiʻdah, Dhuʻl-Hijjah.
- **D6: a profile setting that syncs,** like the start of week, rather than a device choice like the theme.
- **D7:** one PR, committed in steps.

## 3. Affected modules and files

- `packages/ui`:
  - `hijri.ts` (new): the month table, `hijriOf(localDate)` returning year, month and day or null, and the month names in English and Arabic.
  - `locale.ts`: `formatLocalDate`, `formatDateTime` and `formatDayHeading` take an optional `{ hijri: boolean }`; with it, they append the Hijri date. Existing calls without it are unchanged.
  - `reminders.ts`, `historyChips.ts`, `conflicts.ts`: pass the option through.
  - English and Arabic messages (setting name, hint).
  - `scripts/build-hijri-table.mjs` (new, at the repository root's `scripts/`): regenerates the table from Node's ICU.
- `packages/application/src/settings.ts`: the `display.hijri` key in the settings view and a change command, as for the start of week.
- `apps/web` and `apps/mobile`: the `LanguageProvider` (or a small `useDates` hook) exposes the formatters with the setting applied; the call sites switch to it (a mechanical change of about 100 lines); the S16 switch; the S04 hint.
- Docs: ADR-005 is not changed (display only); DECISIONS.md, BACKLOG.md, CHANGELOG.md, the catalog (F-18.02), the screen inventories (S16), docs/ep-096/.
- No migration, no ledger, sync protocol or backup change.

## 4. Risks

1. **Wrong day.** Covered by the full-range comparison with ICU (D1, A) and fixed examples (1 Ramadan 1447 = 18 Feb 2026; 1 Muharram 1448 = 16 Jun 2026; 29 Nov 2026 = 19 Jumada II 1448, checked with Node's ICU).
2. **Long text.** "29 Nov 2026 · 19 Jumada II 1448 AH" is about twice as long. S03 rows and S07 history at 320 px and at 200% text are checked in both languages; where a row has no room, the Hijri date wraps to its own line rather than being cut.
3. **About 100 call sites.** A missed one shows only the Gregorian date. A test lists the formatter calls that do not pass the option, so none is missed silently.

## 5. Tests

- `packages/ui` (Vitest): every day from 1937 to 2077 equals Node's ICU `islamic-umalqura`; dates outside the range give null; formatting in English and Arabic with Western digits; the option off gives exactly today's text.
- `packages/application`: the setting is read, changed and defaults to off; reports and filters give the same results with it on.
- Web (Playwright, three browsers): turn it on in S16; S03, S05 and S04 show the Hijri date in English and Arabic; layout checks at 320 px and 200% text; axe.
- Android (Maestro, English and Arabic): the same flow; font scale 2.0; Jest for the S16 switch.

## 6. Commands

- `pnpm -s format:check`
- `pnpm -s turbo run lint typecheck test`
- `node scripts/build-hijri-table.mjs --check`
- Web: in `apps/web`, `pnpm -s build`, then the new spec and `test/layout.spec.ts` in three browsers
- Android: `pnpm run android:release` (JS only), then the new Maestro flows in English and Arabic
- Catalog: `node scripts/build-catalog.mjs --pdf` and `--check`
- Proposed, as for EP-066: only the affected web specs and Maestro flows, plus the layout spec, since about 100 call sites change; the full suites only if the owner asks.

## 7. Not in EP-096

- Entering or picking a date in the Hijri calendar.
- Hijri months as report or budget periods.
- A moon-sighting day adjustment.
- Hijri dates in CSV, Excel or backups.
