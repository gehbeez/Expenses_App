import { SQLITE_MIGRATIONS, migrate, type SqlDriver } from '../sqlite/index.ts';
import type { RawAccess } from './compatibility.ts';
import type { V1Records } from './conformance.ts';

/** Writes v1-era records the way the EP-005 build did, at schema v1 (migration tests). */
export async function writeSqliteV1Records(driver: SqlDriver, records: V1Records): Promise<void> {
  await migrate(
    driver,
    SQLITE_MIGRATIONS.filter((m) => m.version === 1),
  );
  for (const [table, rows] of [
    ['wallets', records.wallets],
    ['categories', records.categories],
    ['profile', records.profile ?? []],
  ] as const) {
    for (const row of rows) {
      await driver.run(
        `INSERT INTO ${table} (id, owner_id, version, deleted_at, data) VALUES (?, ?, ?, ?, ?)`,
        [
          String(row['id']),
          String(row['ownerId']),
          Number(row['version']),
          (row['deletedAt'] as string | null) ?? null,
          JSON.stringify(row),
        ],
      );
    }
  }
  for (const row of records.transactions ?? []) {
    await driver.run(
      `INSERT INTO transactions (id, owner_id, version, deleted_at, wallet_id, occurred_at, occurred_local_date, data)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        String(row['id']),
        String(row['ownerId']),
        Number(row['version']),
        null,
        String(row['walletId']),
        String(row['occurredAt']),
        String(row['occurredLocalDate']),
        JSON.stringify(row),
      ],
    );
  }
  for (const row of records.entries ?? []) {
    await driver.run(
      `INSERT INTO ledger_entries (id, owner_id, wallet_id, source_id, occurred_at, data)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        String(row['id']),
        String(row['ownerId']),
        String(row['walletId']),
        String(row['sourceId']),
        String(row['occurredAt']),
        JSON.stringify(row),
      ],
    );
  }
  await driver.close();
}

/** Test helpers (ADR-018): change stored data directly, as a newer app or sync would. */
export function sqliteRawAccess(driverFor: (name: string) => SqlDriver): RawAccess {
  return {
    async replaceRecord(name, table, record) {
      const driver = driverFor(name);
      const row = record as { id: string };
      await driver.run(`UPDATE ${table} SET data = ? WHERE id = ?`, [
        JSON.stringify(record),
        row.id,
      ]);
      await driver.close();
    },
    async appendEntry(name, entry) {
      const driver = driverFor(name);
      const e = entry as Record<string, string>;
      await driver.run(
        'INSERT INTO ledger_entries (id, owner_id, wallet_id, source_id, occurred_at, data) VALUES (?, ?, ?, ?, ?, ?)',
        [
          String(e['id']),
          String(e['ownerId']),
          String(e['walletId']),
          String(e['sourceId']),
          String(e['occurredAt']),
          JSON.stringify(entry),
        ],
      );
      await driver.close();
    },
    async makeNewer(name) {
      const driver = driverFor(name);
      const newest = Math.max(...SQLITE_MIGRATIONS.map((m) => m.version));
      await migrate(driver, SQLITE_MIGRATIONS);
      await driver.exec(`PRAGMA user_version = ${String(newest + 1)}`);
      await driver.close();
    },
  };
}
