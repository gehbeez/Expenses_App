# Expense Planner — AI development handoff

This package contains `AGENTS.md` (coding-agent rules), `BACKLOG.md` (phased execution plan), `backlog.csv` (machine-readable task register), and the prior master Word blueprint.

## How to use
1. Open this folder as a project in your AI coding environment.
2. Ask the agent: "Read AGENTS.md, BACKLOG.md and the master blueprint. Audit unresolved product decisions and propose ADR-001 through ADR-008. Do not start coding until the first milestone's blockers are resolved."
3. Approve the architecture decisions, then instruct: "Implement EP-001 only, with tests and a status report."
4. Continue in dependency order. Review tests and screen behavior at each milestone.

The documents are planning instructions, not source code. App-store release, privacy/security review, and real-device testing remain required.


## v1.1 update
This folder includes accepted ADR-001 to ADR-008 (`docs/adr/`), `DECISIONS.md`, a revised `BACKLOG.md` / `backlog.csv`, and `CLAUDE.md` for Claude Code. Start with EP-001, then EP-003a.

## Development (EP-001)
Prerequisites: Node 22 (`.nvmrc`) and pnpm 12.15.0 (`packageManager` in `package.json`).

```
pnpm install --frozen-lockfile
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
```

Packages follow ADR-009:

- `packages/config`: shared TypeScript, ESLint and Vitest setup, including the dependency-boundary rule. It lets `packages/domain` import only types from `packages/contracts`, and bans `crypto`, `Date.now`, `Math.random` and `Intl.PluralRules` there (EP-003a).
- `packages/contracts`: Zod schemas, commands, error codes and the ISO 4217 currency table (EP-002).
- `packages/domain`: pure money and date rules, and the ledger posting engine (EP-006). Its sources typecheck with ECMAScript types only (`tsconfig.src.json`). Tests run on Node; the spike version of this code passed on Hermes, browsers and Deno in EP-003a (EP-002).
- `packages/data-access`: local storage (EP-005). `@expense-planner/data-access` has the LocalStore interface and LedgerStore; `/sqlite` and `/sqlite/expo` are the mobile adapter; `/indexeddb` is the web adapter; `/testing` is the conformance suite every adapter must pass. Wallet and category repositories are in `src/repositories` (EP-007). Browser run: `pnpm --filter @expense-planner/data-access test:browsers`.
- `packages/application`: use cases behind ports, and change events (ADR-014, ADR-015; EP-008 onboarding). See `packages/application/README.md`.
- `packages/ui`: platform-free UI foundations (EP-004): design tokens, en/ar locales and direction, message catalog, the single amount formatter and the navigation model with S01–S20. See `packages/ui/README.md`.
- `apps/web`: Next.js static export (EP-004): bottom bar or sidebar, light/dark themes, Arabic RTL and English LTR. `pnpm --filter @expense-planner/web build`, then `pnpm --filter @expense-planner/web test:e2e` (Playwright: Chromium, Firefox, WebKit).
- `apps/mobile`: Expo Router app for Android and iOS (EP-004). `pnpm --filter @expense-planner/mobile test` (Jest, React Native Testing Library); Android build: `pnpm prebuild:android && pnpm android:release` in `apps/mobile` (`android:release` deletes the generated JS bundle first, because Gradle does not notice changes in workspace packages). Mobile E2E (EP-008): Maestro 2.12.1 in `~/.maestro`, run from the repo root with `~/.maestro/bin/maestro test apps/mobile/e2e/` against the release build on an emulator.
- `spikes/*`: EP-003a throwaway spikes; see `docs/spikes/EP-003a.md`. `spikes/mobile-sqlite` also runs the EP-005 conformance suite on Android.
