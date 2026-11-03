import { SQLITE_MIGRATIONS, migrate, type SqlDriver } from '../sqlite/index.ts';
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
  await driver.close();
}
