# @expense-planner/application

Use cases that screens call (ADR-014). The package depends only on `domain` and `contracts`;
a lint boundary bans storage, sync, UI and platform SDKs, and the clock and randomness.

| Module          | What it holds                                                                                                     |
| --------------- | ----------------------------------------------------------------------------------------------------------------- |
| `ports.ts`      | Interfaces the use cases need: device registry, profile opener, profile and wallet repositories. `data-access` matches them by shape, so it never imports this package. |
| `events.ts`     | `ChangeEvents`: published after each committed write so screens re-read (ADR-015).                                 |
| `onboarding.ts` | S01 (EP-008): `startApp`, `createLocalProfile`, `createFirstWallet`, `changeLanguage`, and form helpers.          |

## How the apps use it

Each app has one composition root (`apps/web/src/services/webServices.ts`,
`apps/mobile/src/services/mobileServices.ts`) that builds the stores and repositories and
passes them to the use cases as `AppDeps`. Screens call the use cases through the app state
and read data with TanStack Query (`networkMode: 'always'`, no retries), refreshed by
change events. Sync stays outside React (EP-021).

## Safe retries

- `createLocalProfile` reserves the profile id in the registry before creating the database,
  so an interrupted onboarding resumes with the same id; calling it again returns the
  existing profile.
- `createFirstWallet` returns the existing wallet when the profile already has one.
- `changeLanguage` writes the profile (source of truth) before the registry copy, and
  `startApp` repairs the copy if they differ.

```
pnpm --filter @expense-planner/application typecheck
pnpm --filter @expense-planner/application lint
pnpm --filter @expense-planner/application test
```
