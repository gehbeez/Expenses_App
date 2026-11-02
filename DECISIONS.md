# Expense Planner decision log (2026-10-25)

## Release questions
- Cloud sync ships in the first release: YES. EP-019 to EP-022 and EP-024 are promoted to P0.
- Web app in the first release: YES, with a persistent-storage request and export reminders (EP-005, EP-024). Spike EP-003a must pass; a failure reopens this decision.

## ADRs
All eight accepted as written in docs/adr/: ADR-001, ADR-002, ADR-003, ADR-004, ADR-005, ADR-006, ADR-007, ADR-008.
- ADR-009 (workspace package set) accepted 2026-10-26: domain, contracts, data-access, sync, ui, test-fixtures, config; domain imports only types from contracts.
- ADR-010 (web browser support matrix) accepted 2026-11-02: latest two versions of Chrome, Edge, Firefox and Safari, plus iOS Safari and Android Chrome.

## EP-003a spike decisions (2026-11-02)
- Mobile spikes run on an Android emulator. iOS is accepted as not tested for the EP-003a spikes (no Mac available).
- ADR-011 (default language and digits) accepted 2026-11-02: English is the default language; Arabic screens use Western digits (0123).

## EP-005 storage decisions (product owner, 2026-11-02)
- Web export reminders: when persistent storage is not granted, a reminder is due after 30 days without an export or 50 new transactions since the last export; when it is granted, every 90 days.
- EP-005 delivers the storage-health check and reminder policy; the banner ships with the first web screens (EP-024 lists web export reminders).
- New record IDs are UUID v7 (time-ordered).
- One local database per local profile. Web multi-tab safety uses a commit-time check with reload on conflict, not a single writer tab.

## Open items still needing outside input
- Legal review of Saudi data-protection requirements, cloud region and retention (ADR-008).
- Refund workflow UI details, write-off reporting flag, Hijri date display.
