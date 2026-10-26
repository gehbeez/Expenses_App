# Expense Planner decision log (2026-10-25)

## Release questions
- Cloud sync ships in the first release: YES. EP-019 to EP-022 and EP-024 are promoted to P0.
- Web app in the first release: YES, with a persistent-storage request and export reminders (EP-005, EP-024). Spike EP-003a must pass; a failure reopens this decision.

## ADRs
All eight accepted as written in docs/adr/: ADR-001, ADR-002, ADR-003, ADR-004, ADR-005, ADR-006, ADR-007, ADR-008.
- ADR-009 (workspace package set) accepted 2026-10-26: domain, contracts, data-access, sync, ui, test-fixtures, config; domain imports only types from contracts.

## Open items still needing outside input
- Legal review of Saudi data-protection requirements, cloud region and retention (ADR-008).
- Refund workflow UI details, write-off reporting flag, Hijri date display.
