# EP-037 performance baseline (PR A)

Measured on 2026-11-06 and 2026-11-07. **Android figures are emulator-only and do not prove the blueprint targets**, which refer to mid-range phones. The owner's real phone test comes before release (DECISIONS.md).

## Verdict against the targets

The targets are save at most 500 ms p95 and dashboard at most 2 s p95.

- **At 50,000 entries, saves, S02 and S10 miss on every platform measured.** S08 meets its target everywhere.
- **At 10,000 entries, web saves miss in all three browsers, and Android's Save edit misses.** Android's other saves pass with little room. S02, S08 and S10 pass, except S02 and S10 on WebKit.
- **Balances matched the full ledger in all 8 runs.**

The cause is the same in each case: saves load the owner's full ledger, and S02, S06 and S10 read every wallet entry. Indexed lookups cannot fix this. Scoped ledger loading (PR B) is the next step in the approved plan, and needs its own plan and approval.

## Results, p95 in ms

Bold misses the target.

### 10,000 entries

| Operation | Target | Android | Chromium | Firefox | WebKit |
|---|---|---:|---:|---:|---:|
| S02 dashboard | 2,000 ms | 875 | 1,096 | 1,284 | **2,422** |
| S08 budgets | 2,000 ms | 113 | 80 | 126 | 87 |
| S10 statistics | 2,000 ms | 885 | 1,227 | 1,608 | **2,944** |
| S06 wallets | none | 416 | 864 | 1,158 | 2,277 |
| S07 wallet | none | 176 | 341 | 374 | 794 |
| S03 first page | none | 147 | 95 | 176 | 109 |
| S03 text filter | none | 904 | 555 | 780 | 1,126 |
| S03 category drill-down | none | 126 | 85 | 102 | 86 |
| Save expense | 500 ms | 452 | **594** | **773** | **1,301** |
| Save edit (repost) | 500 ms | **561** | **565** | **714** | **1,326** |
| Save refund | 500 ms | 457 | **560** | **726** | **1,319** |
| Lookup: full table scan | none | 193 | 239 | 255 | 634 |
| Lookup: transfer with fee | none | 4.3 | 1.4 | 2 | 2 |
| Lookup: wallet in use | none | 37 | 90 | 170 | 252 |
| Lookup: refunds of an expense | none | 3.7 | 5.8 | 2 | 2 |
| Lookup: category in use | none | 183 | 241 | 259 | 592 |

### 50,000 entries

| Operation | Target | Android | Chromium | Firefox | WebKit |
|---|---|---:|---:|---:|---:|
| S02 dashboard | 2,000 ms | **4,268** | **4,812** | **6,197** | **12,015** |
| S08 budgets | 2,000 ms | 598 | 362 | 664 | 412 |
| S10 statistics | 2,000 ms | **4,255** | **6,269** | **8,091** | **14,853** |
| S06 wallets | none | 2,450 | 4,768 | 5,627 | 12,306 |
| S07 wallet | none | 763 | 1,255 | 1,720 | 3,260 |
| S03 first page | none | 1,242 | 355 | 673 | 432 |
| S03 text filter | none | 6,497 | 2,829 | 3,890 | 5,128 |
| S03 category drill-down | none | 655 | 309 | 762 | 445 |
| Save expense | 500 ms | **2,234** | **2,897** | **3,881** | **7,149** |
| Save edit (repost) | 500 ms | **2,302** | **2,931** | **3,193** | **7,144** |
| Save refund | 500 ms | **2,153** | **2,950** | **3,153** | **7,574** |
| Lookup: full table scan | none | 896 | 1,215 | 1,326 | 3,372 |
| Lookup: transfer with fee | none | 3.6 | 1.4 | 3 | 3 |
| Lookup: wallet in use | none | 46 | 101 | 102 | 216 |
| Lookup: refunds of an expense | none | 6.1 | 1.4 | 2 | 1 |
| Lookup: category in use | none | 882 | 1,196 | 1,417 | 3,397 |

## Setup

- **Android:** release build with `EXPO_PUBLIC_BENCH=1`, encrypted SQLite, emulator `ep-spike` (Pixel 7 profile, API 35, x86_64, 4 vCPU, 4 GB) on a laptop with an i7-7700HQ.
- **Web:** IndexedDB in Playwright's Chromium, Firefox and WebKit on the same laptop. WebKit here is not real Safari.
- **Data:** generated through the real ledger command, with a fixed mix of transactions, transfers and refunds. Seeding took Android 68 s and 337 s; Chromium 14 s and 67 s; Firefox 13 s and 65 s; WebKit 15 s and 76 s, at 10,000 and 50,000 entries.
- **Runs:** 10 per load and 20 per save, with each operation stopped after 60 s once it has 3 runs.

## Limits of these numbers

- They measure loading data, not drawing the screen, so a user waits longer than this.
- Nothing restarts between runs, so the first run is not truly cold.
- Maestro was polling the emulator during the Android runs, and the emulator was running during the browser runs, at about 16% CPU. Both may have slowed results slightly.
- Runs with few samples have a less reliable p95, as the highest value decides it.
- Operations stopped early by the 60 s limit (runs completed): Android 50000 Save edit (repost): 15; Android 50000 Save refund: 15; Chromium 50000 Save edit (repost): 11; Chromium 50000 Save refund: 11; Firefox 50000 S10 statistics: 8; Firefox 50000 Save expense: 19; Firefox 50000 Save edit (repost): 10; Firefox 50000 Save refund: 10; WebKit 50000 S02 dashboard: 6; WebKit 50000 S10 statistics: 5; WebKit 50000 S06 wallets: 6; WebKit 50000 Save expense: 9; WebKit 50000 Save edit (repost): 5; WebKit 50000 Save refund: 5.
- The Android runs used a build from before two small changes to the benchmark itself: its status text moved below the status bar, and the route check moved so normal builds leave the code out. Neither touches measured code.

## Effect of the indexed lookups

Node with SQLite at 50,000 entries, p95 in ms. Node is a before and after comparison only, not evidence for the targets.

| Operation | Before | After |
|---|---:|---:|
| S02 dashboard | 1975.6 | 572.8 |
| S10 statistics | 1808.4 | 682.1 |
| S03 text filter | 6559.8 | 490.2 |
| Lookup: transfer with fee | 212.2 | 0.2 |
| Lookup: wallet in use | 219.1 | 6.8 |
| Lookup: refunds of an expense | 6.3 | 0.4 |
| Save expense | 470.8 | 470.3 |

## What changed

- `listByOccurred` on SQLite binds an upper date, so the existing date index seeks. No migration.
- New `StoreTx.listRefundsFor` in both adapters, used by the refund repository.
- A transfer's fee is found through `listByOccurred` at the transfer's date.
- A wallet's "in use" check reads only its history entries.

Choices and deviations:

- **"In use" reads history only.** Every record posts entries in the same commit, so transactions, transfers and movements need no separate scan. The application and conformance tests pass with this.
- **Category "in use" is still a full scan.** It has no index on category, and adding one needs a migration, which this PR avoids. It costs about 0.9 s on Android at 50,000 entries, when moving or deleting a category.
- **The seed lives in `packages/data-access/src/testing`,** not `packages/test-fixtures` as planned, because that package does not exist.
- **No stored summary or cache was added.**

## How to repeat

```
pnpm --filter @expense-planner/data-access bench:browsers
cd apps/mobile && EXPO_PUBLIC_BENCH=1 pnpm run android:release
maestro test -e ENTRIES=50000 apps/mobile/e2e/benchmark/run.yaml
adb logcat -d -s ReactNativeJS:I | grep 'EP037 '
```

The benchmark build replaces any Expense Planner install on the device. A normal build leaves the benchmark out: check that `unzip -p app-release.apk assets/index.android.bundle | grep -ac EP037` prints 0.
