// expo-sqlite driver for mobile, built with SQLCipher (useSQLCipher in app.json). The key
// is applied as the first statement on the one connection the store uses; the store never
// calls withExclusiveTransactionAsync, which would open an unkeyed connection (EP-003a).
import * as SQLite from 'expo-sqlite';
import type { SqlDriver, SqlValue } from './driver.ts';

const RAW_KEY = /^[0-9a-f]{64}$/;

/** Database file name for one local profile (DECISIONS.md, EP-005). */
export function sqliteDatabaseName(profileId: string): string {
  return `expense-planner-${profileId}.db`;
}

/**
 * Opens an encrypted database. `key` is a 256-bit raw key as 64 lowercase hex characters,
 * kept by the app in Keystore/Keychain (ADR-008). Pass null only for an unencrypted test
 * database.
 */
export async function openExpoSqliteDriver(name: string, key: string | null): Promise<SqlDriver> {
  const db = await SQLite.openDatabaseAsync(name, { useNewConnection: true });
  if (key !== null) {
    // PRAGMA key cannot take bound parameters, so the key format is checked instead.
    if (!RAW_KEY.test(key)) throw new Error('database key must be 64 lowercase hex characters');
    await db.execAsync(`PRAGMA key = "x'${key}'"`);
  }
  // Fails with "file is not a database" when the key is wrong.
  await db.getAllAsync('SELECT count(*) FROM sqlite_master');
  return {
    exec: (sql) => db.execAsync(sql),
    run: async (sql, params: readonly SqlValue[] = []) =>
      (await db.runAsync(sql, [...params])).changes,
    all: <T>(sql: string, params: readonly SqlValue[] = []) => db.getAllAsync<T>(sql, [...params]),
    close: () => db.closeAsync(),
  };
}
