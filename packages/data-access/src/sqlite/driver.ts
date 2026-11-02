export type SqlValue = string | number | null;

/**
 * The few SQLite operations the store needs. Implemented by expo-sqlite on mobile
 * (`@expense-planner/data-access/sqlite/expo`) and by node:sqlite in tests.
 */
export interface SqlDriver {
  /** Runs one or more statements without parameters. */
  exec(sql: string): Promise<void>;
  /** Runs one statement; returns the number of changed rows. */
  run(sql: string, params?: readonly SqlValue[]): Promise<number>;
  all<T>(sql: string, params?: readonly SqlValue[]): Promise<T[]>;
  close(): Promise<void>;
}

export interface SqlMigration {
  version: number;
  sql: string;
}

/**
 * Applies pending migrations in order, each in its own transaction, recording the
 * schema version in PRAGMA user_version (tracked separately from IndexedDB).
 */
export async function migrate(
  driver: SqlDriver,
  migrations: readonly SqlMigration[],
): Promise<{ from: number; to: number }> {
  const [row] = await driver.all<{ user_version: number }>('PRAGMA user_version');
  const from = row?.user_version ?? 0;
  let to = from;
  for (const migration of [...migrations].sort((a, b) => a.version - b.version)) {
    if (migration.version <= to) continue;
    await driver.exec('BEGIN IMMEDIATE');
    try {
      await driver.exec(migration.sql);
      await driver.exec(`PRAGMA user_version = ${String(migration.version)}`);
      await driver.exec('COMMIT');
    } catch (error) {
      await driver.exec('ROLLBACK');
      throw error;
    }
    to = migration.version;
  }
  return { from, to };
}
