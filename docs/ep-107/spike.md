# EP-107 spike S0: results (2026-12-04)

- Branch: `ep-107-spike` (commit 115c37e), never to be merged.
- Built against `main` at 75da41b.
- Pilot: rows 1 (wallet detail) and 2 (transaction and refund detail) of the inventory.
- Options A and B are built from the same code: `NEXT_PUBLIC_NAV_MODE=a` or `b`.
- Next.js 16.4.6. Chromium, Firefox and WebKit through Playwright, on this machine.
- No service worker except in the PWA spec. Real offline mode throughout: the test server answers nothing once offline.

## 1. Recommendation

**Option A: screen parameters in the address fragment.**
- It passed every functional case in all three browsers under load, AT-02 included (30 of 30).
- Option B failed the defect it was meant to fix (AT-02: 3 of 30 passed) and broke the skip link.
- No Next.js setting removes the cause (option H).
- ADR-046 is updated to this choice; the owner accepted it on 2026-12-04.

## 2. Root cause, narrowed

The spike made the trigger precise:

| Case on today's code, real offline, no service worker | Result |
|---|---|
| Wallets created offline, then moved between offline | 30 of 30 pass |
| A wallet whose link was on screen online, opened offline | 15 of 15 pass |
| **A wallet page opened online, then another wallet opened offline** | **1 of 15 pass** |
| AT-02 (a new wallet's page opens online; offline later) | 0 of 30 pass, in all three browsers |
| Expense and refund made offline, S05 moves between them | 30 of 30 pass |

**The pattern.**
- Once a screen has been shown online with one parameter, Next.js keeps route data for that exact address.
- A move offline to the same screen with another parameter then asks the network, fails, and falls back to a full page load, which shows the browser's offline page.
- While no such screen has been shown online, Next.js reuses the screen's prefetched files and the move works.

So today's behaviour depends on what was opened before going offline. That is why the failures looked random.

**Why it was hidden.**
- Chromium and WebKit test runs hid it, because Playwright kept answering them while "offline".
- The service worker hides it in the real app.

This is observed behaviour. The Next.js internals behind it were not traced, as the fix does not depend on them.

## 3. Real offline baseline (today's code)

The 16 specs with offline steps were run in real offline mode in three browsers: 347 passed, 8 failed, 8 skipped.
- **AT-02:** failed in all three browsers. It is the defect above.
- **Four Firefox tests** (EP-039 events en and ar, the photos backup, OFFLINE-CHAOS-1, the S04 and S05 axe check) timed out under 4-worker load. All six runs passed when rerun alone. These are load timeouts, not offline failures; they are watched in the load runs.

## 4. Option A against option B

Each case ran 10 times per browser with 6 workers, for 30 runs per case, including AT-02 unchanged.

| Case | Today | Option A | Option B |
|---|---|---|---|
| Wallets created offline; back and forward | 30/30 | 30/30 | 30/30 |
| Wallet link seen online, opened offline | 15/15 (5 runs each) | 30/30 | 30/30 |
| **A wallet opened online, another opened offline** | 1/15 | **30/30** | 3/30 |
| Expense and refund offline; S05 to original and back (same screen, new parameters); balance check | 30/30 | 30/30 | 30/30 |
| **AT-02, unchanged** | 0/30 | **30/30** | 3/30 |
| Skip link moves focus and keeps the address | 0/30 (the address changes to `#main`) | 30/30 | 0/30 (the interceptor catches the link once the address holds `?id=`) |
| Older `?id=` address, full load, then refresh (no new history entry) | n/a | Chromium and Firefox 20/20 | Chromium and Firefox 20/20 |
| Not found: malformed and unknown id | "This wallet no longer exists" | Same message, 15/15 after a test fix | Passed (message not checked) |
| With service worker: offline reload of a wallet page (T1, T4; PWA spec, Chromium) | Passes (`?id=`) | Passes (`#id=`), 4/4 specs | Not run |

WebKit full loads (`page.goto`, `reload`) lose the app's stored data under Playwright, a known limit recorded since EP-010. So WebKit's older-address and not-found cases show onboarding. They are covered in Chromium and Firefox, and by the PWA spec for reload.

**Test fixes made during the spike.** Neither hides a navigation defect:
- the speed test was given 120 s for its 20 moves under load;
- the not-found test now waits for the Wallets screen before loading an address, as its first load interrupted a move in progress.

## 5. The D2 checks

| Check | Option A evidence |
|---|---|
| Offline without a service worker | All offline cases above pass in real offline mode, worker blocked (T2) |
| Records never opened or prefetched | Wallets and transactions created offline open; a wallet opened offline after another was opened online opens (T3) |
| Back and forward | Pass through wallet moves and within S05 |
| Address and deep-link compatibility | Older `?id=` addresses open and are rewritten to `#id=` with no new history entry. The PWA spec reloads the new form offline |
| Refresh | Online in Chromium and Firefox; offline with the worker in Chromium (T4). Offline without a worker no page can load: a stated limit, unchanged |
| Navigation speed | Median per offline move between two wallets, one worker: 52 to 101 ms across the three browsers. Today's build measured 79 to 110 ms in the earlier run, with 3 workers. Different load, so this shows no slowdown, not a gain |
| Cross-browser | Chromium, Firefox and WebKit, with WebKit full loads as above |
| Maintainability | 1 new module (`navigation/screenParams.ts`, about 120 lines) and 37 lines changed in 10 files for two screens. Screens swap `useSearchParams()` for `useScreenParams()`, and links change only through their builders: no change at link call sites. Same-screen moves are caught by one listener on `history.pushState` and `replaceState`, not per screen. Option B needs a click interceptor on every link and a "waiting for parameters" state on every screen |
| Isolation and integrity | Records are still looked up only in the active profile's database through the repositories; the change only reads parameters. Unknown and malformed ids give today's not-found state. The S05 case checks a balance after offline saves (430.00). No storage, ledger, sync or calculation code changed. Not yet run: an id from another local profile, and sync on reconnect (T5). Both are PR A tests |

## 6. Full web suite on the option A build

Three browsers, 4 workers: **788 passed, 13 failed, 165 skipped** (34.4 min).

| Failures | Cause | Action |
|---|---|---|
| 9: `wallets.spec.ts` FC-09 and the movement label test, all browsers | The tests read the wallet id from `location.search` to seed a fixture row; under option A it is in the fragment | Test helpers read ids through one shared test helper (PR A) |
| 2: keyboard test, Firefox | The EP-106 cause; this branch predates its fix (PR #96) | None here |
| 1: WebKit older-address case | WebKit full-load limit | Covered in Chromium and Firefox |
| 1: backup restore, Chromium | **Predates the spike:** on today's code without any spike change it fails 2 of 6 runs too ("Something went wrong" on S06 after a restore) | Reported to the owner separately; not EP-107 |

## 7. Remaining risks for production

- **The `history.pushState` listener.** It wraps the browser's own methods once. Next.js's own move within S05 (refund to original) was seen through it in all three browsers. A future Next.js could stop calling `pushState` for fragment moves. The real offline specs would catch it.
- **Test code that reads ids from addresses.** Some tests parse addresses (seen: 2 tests). PR A adds one helper, and each batch moves its tests.
- **The skip link** must keep moving focus with script (done in the pilot; tested).
- **Backup restore flake.** It predates this work, but it is a data path, so it is worth its own look before release.
- **Not yet shown:** sync on reconnect (T5), another local profile's id, and the 20 other addresses. Each comes with its PR, as the plan sets out.
