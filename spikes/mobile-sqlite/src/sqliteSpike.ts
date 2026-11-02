// EP-003a spike only: SQLCipher through expo-sqlite, with a random 256-bit key kept in
// Android Keystore / iOS Keychain via expo-secure-store (ADR-008). Not production code.
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import * as SQLite from 'expo-sqlite';

const KEY_NAME = 'ep003a-db-key';
const DB_NAME = 'spike.db';
const ROWS = 10_000;

export interface SqliteReport {
  launch: 'first' | 'later';
  keyCreated: boolean;
  cipherVersion: string;
  rowsAtLaunch: number;
  insertMs: number | null;
  rowsAfterWrite: number;
  wrongKeyError: string;
  noKeyError: string;
  rowsAfterReopen: number;
  sumMinor: number;
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function loadOrCreateKey(): Promise<{ key: string; created: boolean }> {
  const existing = await SecureStore.getItemAsync(KEY_NAME);
  if (existing) return { key: existing, created: false };
  const key = toHex(Crypto.getRandomBytes(32));
  await SecureStore.setItemAsync(KEY_NAME, key, {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
  return { key, created: true };
}

/** Raw 256-bit key: SQLCipher skips its passphrase key derivation. */
function keyPragma(key: string): string {
  return `PRAGMA key = "x'${key}'"`;
}

async function open(key: string | null): Promise<SQLite.SQLiteDatabase> {
  const db = await SQLite.openDatabaseAsync(DB_NAME, { useNewConnection: true });
  if (key !== null) await db.execAsync(keyPragma(key));
  return db;
}

async function countRows(db: SQLite.SQLiteDatabase): Promise<number> {
  const table = await db.getFirstAsync<{ n: number }>(
    "SELECT count(*) AS n FROM sqlite_master WHERE name = 'ledger'",
  );
  if (!table?.n) return 0;
  return (await db.getFirstAsync<{ n: number }>('SELECT count(*) AS n FROM ledger'))?.n ?? 0;
}

async function errorFrom(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
    return 'no error (database readable)';
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

export async function runSqliteSpike(): Promise<SqliteReport> {
  const { key, created } = await loadOrCreateKey();
  const db = await open(key);
  const cipher = await db.getFirstAsync<{ cipher_version: string }>('PRAGMA cipher_version');
  const rowsAtLaunch = await countRows(db);

  let insertMs: number | null = null;
  if (rowsAtLaunch === 0) {
    await db.execAsync(
      'CREATE TABLE IF NOT EXISTS ledger (id TEXT PRIMARY KEY, seq INTEGER NOT NULL, amount_minor INTEGER NOT NULL)',
    );
    const started = Date.now();
    await db.withExclusiveTransactionAsync(async (tx) => {
      // withExclusiveTransactionAsync opens its own connection without our key, so key it
      // first; the deferred BEGIN it has already run does not read the file.
      await tx.execAsync(keyPragma(key));
      const insert = await tx.prepareAsync(
        'INSERT INTO ledger (id, seq, amount_minor) VALUES ($id, $seq, $amount)',
      );
      try {
        for (let i = 0; i < ROWS; i++) {
          await insert.executeAsync({
            $id: `row-${i}`,
            $seq: i,
            $amount: (i % 2 === 0 ? 1 : -1) * i * 137,
          });
        }
      } finally {
        await insert.finalizeAsync();
      }
    });
    insertMs = Date.now() - started;
  }
  const rowsAfterWrite = await countRows(db);
  await db.closeAsync();

  const wrongKeyError = await errorFrom(async () => {
    const wrong = await open('00'.repeat(32));
    try {
      await countRows(wrong);
    } finally {
      await wrong.closeAsync();
    }
  });
  const noKeyError = await errorFrom(async () => {
    const plain = await open(null);
    try {
      await countRows(plain);
    } finally {
      await plain.closeAsync();
    }
  });

  const again = await open(key);
  const rowsAfterReopen = await countRows(again);
  const sum = await again.getFirstAsync<{ s: number }>(
    'SELECT coalesce(sum(amount_minor), 0) AS s FROM ledger',
  );
  await again.closeAsync();

  return {
    launch: rowsAtLaunch === 0 ? 'first' : 'later',
    keyCreated: created,
    cipherVersion: cipher?.cipher_version ?? 'none (SQLCipher not linked)',
    rowsAtLaunch,
    insertMs,
    rowsAfterWrite,
    wrongKeyError,
    noKeyError,
    rowsAfterReopen,
    sumMinor: sum?.s ?? 0,
  };
}
