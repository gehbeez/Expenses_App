import { DatabaseSync } from 'node:sqlite';
import {
  benchmarkSession,
  clearDayTotals,
  fullTableScan,
  seedBenchmarkLedger,
} from '@expense-planner/data-access/testing';
import { openSqliteStore, type SqlValue } from '@expense-planner/data-access/sqlite';
import { describe, expect, it } from 'vitest';
import { percentile, runBenchmark, type BenchmarkHost } from '../src/testing/benchmark.ts';
import { uuid } from './sqliteDeps.ts';

/** The benchmark on an in-memory database. EP-037 records real numbers from `pnpm bench`. */
export async function nodeHost(
  entries: number,
  options: Partial<BenchmarkHost> = {},
): Promise<BenchmarkHost> {
  const db = new DatabaseSync(':memory:');
  const later = <T>(work: () => T): Promise<T> => new Promise((resolve) => resolve(work()));
  const store = await openSqliteStore({
    exec: (sql) => later(() => db.exec(sql)),
    run: (sql, params: readonly SqlValue[] = []) =>
      later(() => Number(db.prepare(sql).run(...params).changes)),
    all: <T>(sql: string, params: readonly SqlValue[] = []) =>
      later(() => db.prepare(sql).all(...params) as T[]),
    close: () => later(() => db.close()),
  });
  let next = 1;
  const ids = { newId: () => uuid(next++) };
  return {
    entries,
    ids,
    now: () => performance.now(),
    sessionFor: (profileId, deviceId) =>
      Promise.resolve(
        benchmarkSession(store, profileId, deviceId, ids, () => new Date().toISOString()),
      ),
    seed: ({ profileId, deviceId, wallets, categories, endAt }) =>
      seedBenchmarkLedger(store, {
        ownerId: profileId,
        deviceId,
        ids,
        endAt,
        entries,
        wallets,
        categories,
      }),
    clearDayTotals: (profileId) => clearDayTotals(store, profileId),
    fullScan: (profileId) => fullTableScan(store, profileId),
    ...options,
  };
}

describe('EP-037 benchmark harness', () => {
  it('nearest-rank percentile', () => {
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 50)).toBe(5);
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 95)).toBe(10);
    expect(percentile([7], 95)).toBe(7);
  });

  it(
    'seeds valid ledger rows, covers every operation, and balances match the ledger',
    { timeout: 60_000 },
    async () => {
      const report = await runBenchmark(await nodeHost(600, { saveRuns: 1, loadRuns: 1 }));
      expect(report.seeded.entries).toBeGreaterThanOrEqual(600);
      expect(report.seeded.transfers).toBeGreaterThan(0);
      expect(report.seeded.refunds).toBeGreaterThan(0);
      expect(report.balancesMatchLedger).toBe(true);
      expect(report.rows.map((r) => r.op)).toEqual(
        expect.arrayContaining([
          'S02 dashboard',
          'S08 budgets',
          'S10 statistics',
          'Save expense',
          'Lookup: full table scan',
          'Lookup: wallet in use',
        ]),
      );
    },
  );
});
