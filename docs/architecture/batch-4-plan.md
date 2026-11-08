# Batch 4 plan: EP-030, EP-024 and EP-031

Date: 2026-11-08. Status: **approved by the product owner on 2026-11-08, with the recommended decisions D1 to D9. Done: PR #44 merged 2026-11-08.** One PR (DECISIONS.md, 2026-11-07, batching). Follows ADR-001, ADR-010, ADR-012 and ADR-013; ADR-038 (accepted 2026-11-08) describes the rate table. One migration (12), which only adds an empty table. No ledger change and no new dependency.

## Scope

**EP-030, manual exchange rates** (domain, contracts, data-access, application, both apps)
- A new stored record, `ExchangeRate`: currency, quote currency, a decimal-string rate, the date it was set and source `manual`, with the usual record fields. Migration 12 on SQLite and version 12 on IndexedDB add an empty table; existing rows are untouched.
- A rates screen in S16: add, change and delete. No fetching.
- S04 transfers between currencies can use "Enter rate" instead of the arriving amount. The rate comes from the table when there is one and can be typed over. The arriving amount is worked out and shown; both amounts are saved, and the rate as typed. Changing the table never changes a saved rate (AT-07: 100 USD at 3.75 arrives as 375 SAR). The same form confirms recurring transfers between currencies.
- S06 shows a combined estimate in the base currency, "Estimate at your rate of 3.75 (set 3 Nov 2026)", only when every currency held has a rate; otherwise it names the missing currencies.

**EP-024, S16 Settings** (web and Android; replaces the placeholder)
- Language (the temporary switch leaves More), theme (System, Light, Dark; ADR-012), base currency (display only), exchange rates, financial settings ("Include balance-excluded entries", the budget "approaching" threshold, start of week), storage status and last export (web), privacy statement, Reset data, and a link to S17.
- Settings are kept in the existing settings table: no migration, not synced until EP-021 decides.

**EP-031, web PWA** (`apps/web`)
- Manifest and icons, drawn once with the ImageMagick on this machine and committed as PNGs; no project dependency.
- A hand-written service worker: a build step lists every exported file; one cache per build; after one online visit the app opens offline.
- Updates wait for the user's "Reload"; with the existing database guards, an old tab never writes to a newer database.
- Install: a button in S16 on Chromium (no popup), "Add to Home Screen" steps on iOS Safari, nothing in Firefox.

## Decisions (approved as recommended)
- **D1:** one rate per currency pair, no history. Editing replaces the value and its date; saved transfers keep their own copy. Rates for an earlier base currency are kept and not used.
- **D2:** with "Enter rate", the arriving amount is worked out and shown, and the typed rate is saved as typed. The table also gives the opposite direction, rounded to 6 decimal places.
- **D3:** the combined estimate is on S06 only for now.
- **D4:** only "approaching" changes, 50% to 95% in steps of 5, default 80%; "exceeded" stays at 100%.
- **D5:** start of week is Saturday, Sunday or Monday, default Sunday; it changes only S02's "This week".
- **D6:** date format is left out of R1; dates follow the language. The catalog version goes up.
- **D7:** Reset data erases this device's profile database, its key and the app registry, then opens S01. A checkbox ("I understand this can't be undone") and a separate Erase. Signing out never runs it. "Export first" comes with EP-027.
- **D8:** export rows and the reminder banner move to EP-027. EP-024 is Done for its own scope; "data export validated" moves to EP-027.
- **D9:** EP-053 (dashboard preferences) moves to R2, after EP-021.

## Risks
- Service worker: a stale cache could keep people on an old version. One cache per build, and the update flow tested in Chromium. Playwright routes a worker's own requests only in Chromium, so offline opening and updates are tested there, and in Firefox and WebKit by hand.
- "Include balance-excluded entries" changes figures on four screens: tests compare each with the setting on and off.
- Migration 12 only adds a table: SQLite and IndexedDB tests check existing data is unchanged.
- Reset data cannot be undone: tested in the application, Playwright and Maestro.

## Tests
- Domain: rate lookup and inverse, conversion with rounding for SAR, KWD and JPY, the combined estimate, week start and thresholds.
- Application: the rate table, AT-07, a saved rate unchanged after the table changes, each setting on S02, S03, S08 and S10, base currency changing no amount, theme and reset.
- Data-access: migration 12 on SQLite; conformance on SQLite and IndexedDB in three browsers.
- Web Playwright: S16 in English and Arabic (AT-09), theme, settings, rates, AT-07, reset, axe; PWA manifest, offline opening, update and install.
- Android: Jest for S16, rates and the S06 estimate; Maestro: a settings flow (English and Arabic, AT-09, a transfer by rate), plus `wallets.yaml` and `dashboard.yaml`.

## Commands
`pnpm turbo run typecheck lint test`; `pnpm test:browsers` in packages/data-access; `pnpm test:e2e` in apps/web (three browsers); the Maestro flows above on an Android release build; `node scripts/build-catalog.mjs --check`, and `--pdf` at the merge.
