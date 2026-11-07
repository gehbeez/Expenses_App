# EP-037 performance baseline

The Batch 3 rerun comes first, then PR C, PR B and the PR A baseline. **Android figures are emulator-only and do not prove the blueprint targets**, which refer to mid-range phones. The owner's real phone test comes before release (DECISIONS.md).

## Batch 3 rerun (EP-049 and EP-052), measured 2026-11-08

- **Every target is still met on every platform at both sizes.** Balances matched the full ledger in all 8 runs. Same seed, limits and commands as PR C.
- **S02 now includes its widgets:** wallet holdings, savings and the current month's budgets, read once with the period. At 50,000 entries it went from 131 to 157 ms on Android and from 89 to 176 ms in Chromium.
- **S08 is faster** (Android 662 to 21 ms at 50,000 entries): it read every refund before, and now reads the month's records through the shared loader (EP-049).
- **S03 now applies the currency facet (EP-052).** Its numbers are close to PR C's, except Firefox at 50,000 entries (first page 601 to 1,720 ms, drill-down 504 to 1,748 ms), which has no target; a rerun is needed to tell noise from a cause.
- **Seeding** took Android 81 s and 384 s; Chromium 29 s and 125 s; Firefox 29 s and 178 s; WebKit 39 s and 148 s.

### 10,000 entries, p95 in ms

| Operation | Target | Android | Chromium | Firefox | WebKit |
|---|---|---:|---:|---:|---:|
| Save expense | 500 ms | 54 | 49 | 51 | 75 |
| Save edit (repost) | 500 ms | 63 | 59 | 37 | 61 |
| Save refund | 500 ms | 58 | 39 | 32 | 59 |
| S02 dashboard | 2,000 ms | 70 | 150 | 143 | 217 |
| S08 budgets | 2,000 ms | 15 | 10 | 29 | 32 |
| S10 statistics | 2,000 ms | 35 | 51 | 27 | 85 |
| S10 this year | 2,000 ms | 172 | 171 | 173 | 379 |
| First load after update (fills totals) | none | 882 | 398 | 641 | 992 |
| S06 wallets | none | 33 | 53 | 22 | 53 |
| S07 wallet | none | 278 | 416 | 509 | 1,126 |
| S03 first page | none | 135 | 103 | 117 | 261 |
| S03 text filter | none | 913 | 843 | 1,443 | 1,863 |
| S03 category drill-down | none | 134 | 151 | 139 | 194 |
| Lookup: category in use | none | 197 | 323 | 493 | 741 |

### 50,000 entries, p95 in ms

| Operation | Target | Android | Chromium | Firefox | WebKit |
|---|---|---:|---:|---:|---:|
| Save expense | 500 ms | 84 | 118 | 64 | 143 |
| Save edit (repost) | 500 ms | 92 | 84 | 181 | 129 |
| Save refund | 500 ms | 84 | 100 | 48 | 136 |
| S02 dashboard | 2,000 ms | 157 | 176 | 191 | 338 |
| S08 budgets | 2,000 ms | 21 | 97 | 57 | 42 |
| S10 statistics | 2,000 ms | 73 | 91 | 209 | 243 |
| S10 this year | 2,000 ms | 905 | 596 | 1,545 | 1,382 |
| First load after update (fills totals) | none | 2,266 | 2,332 | 3,947 | 4,779 |
| S06 wallets | none | 54 | 74 | 63 | 194 |
| S07 wallet | none | 1,330 | 1,902 | 3,396 | 4,021 |
| S03 first page | none | 574 | 384 | 1,720 | 485 |
| S03 text filter | none | 4,574 | 3,708 | 5,657 | 5,885 |
| S03 category drill-down | none | 575 | 492 | 1,748 | 647 |
| Lookup: category in use | none | 881 | 1,724 | 1,908 | 3,757 |

## PR C: scoped saves, measured 2026-11-07

- **Every target is met on every platform at both sizes.** At 50,000 entries on Android, Save expense went from 2,124 to 85 ms, and S10 "This year", newly measured, takes 886 ms.
- **Balances matched the full ledger in all 8 runs.**
- The seed and limits are as for PR B. S07, S03 and "category in use" have no target and still read their records in full; S03 text filtering belongs to EP-052.

### 10,000 entries, p95 in ms

| Operation | Target | Android | Chromium | Firefox | WebKit |
|---|---|---:|---:|---:|---:|
| Save expense | 500 ms | 54 | 55 | 35 | 47 |
| Save edit (repost) | 500 ms | 55 | 53 | 76 | 53 |
| Save refund | 500 ms | 48 | 50 | 38 | 44 |
| S02 dashboard | 2,000 ms | 45 | 51 | 36 | 71 |
| S08 budgets | 2,000 ms | 139 | 101 | 314 | 94 |
| S10 statistics | 2,000 ms | 40 | 45 | 26 | 58 |
| S10 this year | 2,000 ms | 158 | 326 | 199 | 248 |
| First load after update (fills totals) | none | 851 | 473 | 579 | 853 |
| S06 wallets | none | 26 | 52 | 20 | 43 |
| S07 wallet | none | 274 | 424 | 514 | 631 |
| S03 first page | none | 126 | 249 | 118 | 116 |
| S03 text filter | none | 897 | 1,450 | 1,103 | 1,049 |
| S03 category drill-down | none | 139 | 79 | 420 | 92 |
| Lookup: category in use | none | 296 | 457 | 283 | 620 |

### 50,000 entries, p95 in ms

| Operation | Target | Android | Chromium | Firefox | WebKit |
|---|---|---:|---:|---:|---:|
| Save expense | 500 ms | 85 | 67 | 34 | 124 |
| Save edit (repost) | 500 ms | 90 | 66 | 54 | 130 |
| Save refund | 500 ms | 84 | 82 | 32 | 122 |
| S02 dashboard | 2,000 ms | 131 | 89 | 156 | 169 |
| S08 budgets | 2,000 ms | 662 | 383 | 631 | 411 |
| S10 statistics | 2,000 ms | 76 | 101 | 48 | 159 |
| S10 this year | 2,000 ms | 886 | 567 | 1,031 | 1,105 |
| First load after update (fills totals) | none | 2,456 | 1,724 | 2,041 | 3,819 |
| S06 wallets | none | 51 | 75 | 30 | 130 |
| S07 wallet | none | 1,808 | 1,692 | 2,262 | 3,291 |
| S03 first page | none | 644 | 654 | 601 | 646 |
| S03 text filter | none | 4,553 | 3,445 | 3,801 | 5,396 |
| S03 category drill-down | none | 572 | 424 | 504 | 429 |
| Lookup: category in use | none | 909 | 1,572 | 1,860 | 3,618 |

### What changed

- A save commits in one transaction that reads only what its command needs: its records, the fee and refunds that its rules check, the entries it may reverse, and wallet balances from the daily totals. Reading inside the commit transaction also means no other commit can come between the read and the write.
- The ledger engine takes wallet balances as an input when it is given only part of the ledger. It makes the same decisions, and its tests run unchanged.
- A test mode runs every commit against the full ledger as well and throws on any difference. The application and conformance suites use it, and so does a randomized test of 2,100 valid and invalid commands. Five deliberately broken scopes each made that test fail.

## PR B: daily totals and period reads (ADR-037), measured 2026-11-07

The owner decided on 2026-11-07 that the targets apply to Android at 50,000 entries; web and 10,000-entry figures are extra evidence.

- **S02, S08 and S10 meet the 2 s target at both sizes on every platform.** At 50,000 entries on Android, S02 went from 4,268 to 107 ms and S10 from 4,255 to 75 ms.
- **Saves still miss at 50,000 entries everywhere,** at about 2.1 s on Android, as they still load the full ledger. PR C addresses them.
- **At 10,000 entries,** Android's Save expense and Save edit miss narrowly (531 and 510 ms; 452 and 561 ms in PR A). Web saves miss as before.
- **Balances matched the full ledger in all 8 runs.** S06 now reads the totals, so this check compares them with the entries directly.

### 10,000 entries, p95 in ms

| Operation | Target | Android | Chromium | Firefox | WebKit |
|---|---|---:|---:|---:|---:|
| S02 dashboard | 2,000 ms | 47 | 84 | 30 | 69 |
| S08 budgets | 2,000 ms | 151 | 137 | 104 | 83 |
| S10 statistics | 2,000 ms | 37 | 67 | 24 | 53 |
| Save expense | 500 ms | **531** | **568** | **768** | **1,330** |
| Save edit (repost) | 500 ms | **510** | **609** | **718** | **1,309** |
| Save refund | 500 ms | 478 | **563** | **724** | **1,330** |
| First load after update (fills totals) | none | 924 | 590 | 446 | 775 |
| S06 wallets | none | 27 | 52 | 15 | 40 |
| S07 wallet | none | 314 | 927 | 575 | 640 |
| S03 first page | none | 145 | 107 | 97 | 117 |
| S03 text filter | none | 970 | 635 | 893 | 1,034 |
| S03 category drill-down | none | 168 | 81 | 97 | 90 |
| Lookup: wallet in use | none | 34 | 26 | 37 | 69 |
| Lookup: category in use | none | 256 | 300 | 258 | 618 |

### 50,000 entries, p95 in ms

| Operation | Target | Android | Chromium | Firefox | WebKit |
|---|---|---:|---:|---:|---:|
| S02 dashboard | 2,000 ms | 106 | 81 | 57 | 151 |
| S08 budgets | 2,000 ms | 548 | 491 | 614 | 397 |
| S10 statistics | 2,000 ms | 74 | 62 | 43 | 144 |
| Save expense | 500 ms | **2,124** | **2,775** | **3,264** | **7,017** |
| Save edit (repost) | 500 ms | **2,199** | **3,144** | **3,100** | **7,081** |
| Save refund | 500 ms | **2,066** | **2,831** | **3,186** | **7,131** |
| First load after update (fills totals) | none | 2,151 | 1,489 | 1,799 | 3,474 |
| S06 wallets | none | 52 | 53 | 26 | 107 |
| S07 wallet | none | 1,306 | 1,334 | 1,986 | 3,044 |
| S03 first page | none | 552 | 295 | 472 | 414 |
| S03 text filter | none | 4,723 | 2,830 | 3,643 | 5,088 |
| S03 category drill-down | none | 621 | 290 | 553 | 387 |
| Lookup: wallet in use | none | 24 | 33 | 36 | 70 |
| Lookup: category in use | none | 862 | 1,145 | 1,360 | 3,030 |

### Limits of these numbers

- **The S02 and S10 runs cover the current month only.** A longer range reads more records: S10 "This year" and wide custom ranges are not measured yet, and PR C adds a row for them.
- **The first load after updating** fills the totals once: about 2.2 s on Android at 50,000 entries, and 3.5 s on WebKit. It is one run on one read, so screens that load several things wait a little longer.
- **The seed changed.** About 90% of ordinary records now sit in one wallet, the hard case for wallet-scoped reads, so S07 and the wallet lookups are not comparable with PR A. S07 is slower for that wallet for this reason.
- **Android's first 10,000-entry attempt failed** because "Continue offline" did not appear within 20 s of the fresh install, before the benchmark started. The rerun passed.
- Operations stopped early by the 60 s limit (runs completed): Android 50000 Save edit (repost): 15; Android 50000 Save refund: 15; Chromium 50000 Save edit (repost): 11; Chromium 50000 Save refund: 12; Firefox 50000 Save edit (repost): 10; Firefox 50000 Save refund: 10; WebKit 50000 Save expense: 9; WebKit 50000 Save edit (repost): 5; WebKit 50000 Save refund: 5.
- Other limits are as for PR A below: these measure loading data, not drawing the screen.

### What changed

- `wallet_day_totals` (SQLite migration 10, IndexedDB version 10) and `appendEntries` updating it in the same transaction.
- Every read compares entry counts and rebuilds from the ledger on a difference. **The migration only creates an empty table,** rather than filling it as the plan said: a crash cannot leave partial totals, and one code path serves both adapters.
- S02, S06 and S10 balances, and S10's first date, come from the totals. S02 and S10 read one period's transactions and refunds. The checklist stops at the first posted transaction.
- IndexedDB reads a wallet's or a record's entries by index, instead of scanning every entry.

## PR A: indexed lookups, measured 2026-11-06 and 2026-11-07

### Verdict against the targets

The targets are save at most 500 ms p95 and dashboard at most 2 s p95.

- **At 50,000 entries, saves, S02 and S10 miss on every platform measured.** S08 meets its target everywhere.
- **At 10,000 entries, web saves miss in all three browsers, and Android's Save edit misses.** Android's other saves pass with little room. S02, S08 and S10 pass, except S02 and S10 on WebKit.
- **Balances matched the full ledger in all 8 runs.**

The cause is the same in each case: saves load the owner's full ledger, and S02, S06 and S10 read every wallet entry. Indexed lookups cannot fix this. Scoped ledger loading (PR B) is the next step in the approved plan, and needs its own plan and approval.

### Results, p95 in ms

Bold misses the target.

#### 10,000 entries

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

#### 50,000 entries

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

### Setup

- **Android:** release build with `EXPO_PUBLIC_BENCH=1`, encrypted SQLite, emulator `ep-spike` (Pixel 7 profile, API 35, x86_64, 4 vCPU, 4 GB) on a laptop with an i7-7700HQ.
- **Web:** IndexedDB in Playwright's Chromium, Firefox and WebKit on the same laptop. WebKit here is not real Safari.
- **Data:** generated through the real ledger command, with a fixed mix of transactions, transfers and refunds. Seeding took Android 68 s and 337 s; Chromium 14 s and 67 s; Firefox 13 s and 65 s; WebKit 15 s and 76 s, at 10,000 and 50,000 entries.
- **Runs:** 10 per load and 20 per save, with each operation stopped after 60 s once it has 3 runs.

### Limits of these numbers

- They measure loading data, not drawing the screen, so a user waits longer than this.
- Nothing restarts between runs, so the first run is not truly cold.
- Maestro was polling the emulator during the Android runs, and the emulator was running during the browser runs, at about 16% CPU. Both may have slowed results slightly.
- Runs with few samples have a less reliable p95, as the highest value decides it.
- Operations stopped early by the 60 s limit (runs completed): Android 50000 Save edit (repost): 15; Android 50000 Save refund: 15; Chromium 50000 Save edit (repost): 11; Chromium 50000 Save refund: 11; Firefox 50000 S10 statistics: 8; Firefox 50000 Save expense: 19; Firefox 50000 Save edit (repost): 10; Firefox 50000 Save refund: 10; WebKit 50000 S02 dashboard: 6; WebKit 50000 S10 statistics: 5; WebKit 50000 S06 wallets: 6; WebKit 50000 Save expense: 9; WebKit 50000 Save edit (repost): 5; WebKit 50000 Save refund: 5.
- The Android runs used a build from before two small changes to the benchmark itself: its status text moved below the status bar, and the route check moved so normal builds leave the code out. Neither touches measured code.

### Effect of the indexed lookups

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

### What changed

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
