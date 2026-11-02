# Changelog

## Unreleased
- EP-002 In review: `@expense-planner/contracts` (Zod 4.6.7 schemas, ISO 4217 table from the official SIX list of 2026-09-17, command envelope, error codes) and `@expense-planner/domain` (checked money arithmetic, rates, amount parsing, local dates; Clock and IdGenerator ports). Domain boundary rule extended with the EP-003a bans.
- EP-003a Done: PR #2 merged.
- EP-003a In review: technical spikes with a go/no-go report (docs/spikes/EP-003a.md). SQLCipher on Android, IndexedDB on Chromium/Firefox/WebKit, domain probes on six runtimes, RTL amount rendering on web and Android: all GO, with conditions.
- ADR-010 accepted: web browser support matrix.
- ADR-011 accepted: English default language; Western digits on Arabic screens.
- EP-001 Done: CI passed on GitHub (run 41496490179).
- EP-003 Done: ADR-001 to ADR-008 accepted and filed in docs/adr; decision log in DECISIONS.md.
- EP-001: pnpm/Turborepo TypeScript workspace with format, lint, typecheck and test tasks; GitHub Actions CI.
- EP-001: `@expense-planner/config` with shared ESLint config and the ADR-009 domain dependency-boundary rule.
- ADR-009 accepted: workspace package set.
