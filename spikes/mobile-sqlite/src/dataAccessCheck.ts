// EP-005 Android verification: runs the data-access conformance suite on the real mobile
// driver (expo-sqlite + SQLCipher, key from the Keystore), then checks key handling.
import { uuidV7Generator } from '@expense-planner/data-access';
import { openSqliteStore } from '@expense-planner/data-access/sqlite';
import { openExpoSqliteDriver } from '@expense-planner/data-access/sqlite/expo';
import {
  runConformance,
  writeSqliteV1Records,
  type ConformanceResult,
} from '@expense-planner/data-access/testing';
import * as Crypto from 'expo-crypto';
import { loadOrCreateKey } from './sqliteSpike.ts';

export interface DataAccessReport {
  results: ConformanceResult[];
  wrongKeyRejected: string;
  noKeyRejected: string;
  uuidSample: string;
}

async function errorOf(work: () => Promise<unknown>): Promise<string> {
  try {
    await work();
    return 'NOT REJECTED';
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

export async function runDataAccessCheck(): Promise<DataAccessReport> {
  const { key } = await loadOrCreateKey();
  const prefix = `ep005-${String(Date.now())}`;
  const results = await runConformance(
    async (name) => openSqliteStore(await openExpoSqliteDriver(`${name}.db`, key)),
    prefix,
    async (name, records) =>
      writeSqliteV1Records(await openExpoSqliteDriver(`${name}.db`, key), records),
  );
  const existing = `${prefix}-0.db`;
  return {
    results,
    wrongKeyRejected: await errorOf(() => openExpoSqliteDriver(existing, '00'.repeat(32))),
    noKeyRejected: await errorOf(() => openExpoSqliteDriver(existing, null)),
    uuidSample: uuidV7Generator((n) => Crypto.getRandomBytes(n)).newId(),
  };
}
