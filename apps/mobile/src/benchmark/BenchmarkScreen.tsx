import { runBenchmark } from '@expense-planner/application/testing';
import { uuidV7Generator } from '@expense-planner/data-access';
import { openSqliteStore } from '@expense-planner/data-access/sqlite';
import { openExpoSqliteDriver } from '@expense-planner/data-access/sqlite/expo';
import {
  benchmarkSession,
  clearDayTotals,
  fullTableScan,
  seedBenchmarkLedger,
} from '@expense-planner/data-access/testing';
import { getRandomBytes } from 'expo-crypto';
import { useEffect, useState } from 'react';
import { ScrollView } from 'react-native';
import { Text } from '../components/Text.tsx';

const TEST_KEY = 'e7'.repeat(32);

/**
 * EP-037: benchmark on a separate encrypted database, never the user's. Reached only in a build
 * with EXPO_PUBLIC_BENCH=1. Results go to logcat, one line per entry count, prefixed EP037.
 */
export function BenchmarkScreen({ entries }: { entries: number }) {
  const [status, setStatus] = useState('running');
  useEffect(() => {
    void (async () => {
      const driver = await openExpoSqliteDriver(
        `bench-${String(entries)}-${String(Date.now())}.db`,
        TEST_KEY,
      );
      const store = await openSqliteStore(driver);
      const ids = uuidV7Generator((n) => getRandomBytes(n));
      const report = await runBenchmark({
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
        log: setStatus,
      });
      console.log(`EP037 ${JSON.stringify(report)}`);
      setStatus(report.balancesMatchLedger ? 'done' : 'balance mismatch');
    })().catch((error: unknown) => setStatus(`failed: ${String(error)}`));
  }, [entries]);
  return (
    <ScrollView contentContainerStyle={{ padding: 24, paddingTop: 96 }}>
      <Text testID="benchmark-status">{status}</Text>
    </ScrollView>
  );
}
