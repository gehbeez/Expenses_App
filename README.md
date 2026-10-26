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
