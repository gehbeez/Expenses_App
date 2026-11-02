# EP-003a plan: technical spikes (P0, R1)

- Status: Plan approved by the product owner 2026-11-02 (A: proposed default, recorded as ADR-010; C: iOS not tested).
- Outcome: see [EP-003a.md](EP-003a.md).
- Done when: written go/no-go per item; failures reopen ADR-008 or the web launch decision.
- Branch: `feat/ep-003a-spikes`, one commit per spike, merged through a PR.
- Sources: blueprint Part III §29 (binding stack), §28 handoff checklist, open decisions list; ADR-001, ADR-008, ADR-009. The Technical Specification v1.1 is not yet in `docs/`.

## Layout

Spike code is throwaway and lives under `spikes/`; nothing in `packages/` or `apps/` imports it.

| Path                      | Purpose                                                                                                                     |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `spikes/portable-core/`   | Pure TypeScript sample (ADR-001 safe-integer minor units with checked arithmetic and half-away-from-zero rounding, `Intl` number/date formatting, UUID, time zones) and a deterministic probe script |
| `spikes/web-storage/`     | Dexie/IndexedDB test page, minimal Node `http` static server, Playwright tests                                               |
| `spikes/mobile-sqlite/`   | Minimal Expo development build: encrypted SQLite, Hermes probe screen, AR/EN amount screen                                  |
| `docs/spikes/EP-003a.md`  | Go/no-go report: pass/fail per platform, evidence, screenshots, recommendations                                             |
| `pnpm-workspace.yaml`     | Add `spikes/*` so CI lints and typechecks them                                                                              |

No migrations; no changes to `packages/config` or any ADR.

## Spikes and go/no-go criteria

1. **SQLite encryption (mobile).** `expo-sqlite` with SQLCipher; key generated on first launch and stored in Android Keystore / iOS Keychain via `expo-secure-store`.
   GO if the database opens with the stored key; the raw file pulled from the device does not open without it; a wrong key is rejected; data survives app restart; 10,000 inserts in one transaction complete in a recorded, acceptable time.
   NO-GO: ADR-008 fallback (OS file protection plus app lock); report for a decision on reopening ADR-008.
2. **IndexedDB persistence and eviction (web).** Dexie. Check `navigator.storage.persist()` / `persisted()` / `estimate()`, survival across reload and browser restart, aborted-transaction rollback, 10,000-row write/read, private-window behavior. Safari's 7-day script-writable storage cap is documented from WebKit policy plus a manual device checklist.
   GO if every supported browser keeps data or fails detectably with a warning (export reminders as mitigation). NO-GO reopens web in R1.
3. **Domain package across runtimes.** One probe suite on Node 22, Chromium, Firefox, WebKit, Deno and Hermes (Android): ADR-001 checked safe-integer arithmetic and half-away-from-zero rounding (BigInt support recorded for information only), `Intl.NumberFormat` (`ar-SA`, `en`; `arab` and `latn` digits), `Intl.DateTimeFormat` with `Asia/Riyadh`, `crypto.randomUUID`, `TextEncoder`, `structuredClone`.
   GO if outputs are identical, or gaps are covered by a small pinned polyfill (for example `expo-crypto` if Hermes lacks `randomUUID`).
4. **Arabic numerals and RTL amounts.** Positive, negative, zero, large and fractional amounts in SAR and USD inside RTL and LTR containers, on web (Playwright text assertions and screenshots) and Android (screenshots).
   GO if sign, digits and currency order are correct in both directions. Engine differences in `Intl` output decide whether we need our own formatter.

## Tests

- Vitest: probe suite on Node with a recorded expected output.
- Playwright: storage and RTL tests on Chromium, Firefox and WebKit.
- Device (Android emulator): encryption checks, probe results, screenshots.
- Failure cases: wrong key, aborted transaction, persistence denied, private mode.

## Commands

```bash
pnpm install                                  # after adding pinned deps
pnpm exec playwright install chromium firefox webkit
pnpm format:check && pnpm lint && pnpm typecheck && pnpm test
pnpm --filter spike-web-storage exec playwright test
docker run --rm -v "$PWD/spikes/portable-core:/app" denoland/deno:<pinned> run /app/dist/probe.js
pnpm --filter spike-mobile-sqlite exec expo run:android
adb pull <app databases dir>/spike.db && sqlite3 spike.db ".tables"   # must fail without the key
```

## Dependencies requiring approval (exact pins)

- In the approved stack: `expo`, `react-native`, `expo-sqlite`, `dexie`, `@playwright/test`.
- Not in the stack: `expo-secure-store` (ADR-008 key storage); `expo-crypto` only if Hermes lacks `randomUUID`.
- Downloads and system tools: Playwright browser binaries; Deno via its Docker image; JDK 17 and Android SDK (see below).

## Mobile test environment (decided: Android emulator, option B2)

Host: Ubuntu 26.04.1, i7-7700HQ with VT-x, `/dev/kvm` available (user in `kvm` group), Intel HD 630 (Mesa OpenGL 4.6), 14 GB RAM, 140 GB free.

1. JDK 17: `sudo apt install -y openjdk-17-jdk-headless unzip` (run by the user).
2. Android command-line tools unzipped to `~/Android/Sdk/cmdline-tools/latest`; `JAVA_HOME`, `ANDROID_HOME` and `PATH` added to `~/.bashrc`.
3. `yes | sdkmanager --licenses`, then `platform-tools`, `emulator`, `platforms;android-<N>`, `build-tools;<N>` and `system-images;android-<N>;google_apis;x86_64`, with `<N>` matched to the pinned Expo SDK. The `google_apis` image allows root, which the encryption check needs.
4. AVD `ep-spike` (Pixel 7 profile, 4 GB RAM, `-gpu host`); verify with `emulator -accel-check`, `adb devices` and `sys.boot_completed`.

Nothing is installed inside the repository. Undo: `rm -rf ~/Android ~/.android` and remove the `.bashrc` lines.

## Risks and limits

- iOS cannot be tested on this Linux host; without a Mac, iOS encryption and Hermes are reported as not tested and EP-003a ends Partly done.
- Playwright WebKit is not real Safari; Safari, iOS Safari and 7-day eviction need a manual check on an Apple device.
- Emulator results stand in for real Android hardware; performance numbers are indicative only.

## Open questions for the product owner

- **A. Browser support matrix:** decided, proposed default; see ADR-010.
- **B. Mobile device route:** decided, Android emulator (see above).
- **C. iOS:** decided, not tested for the EP-003a spikes.
- **D. Arabic digits default:** decided, Western digits (0123), with English as the default language; see ADR-011.
