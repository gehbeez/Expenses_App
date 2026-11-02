// Test-only SqlDriver on Node's built-in node:sqlite (Node 22; experimental there).
import { DatabaseSync } from 'node:sqlite';
import type { SqlDriver, SqlValue } from '../src/sqlite/index.ts';

export function nodeSqliteDriver(path: string): SqlDriver & { raw: DatabaseSync } {
  const db = new DatabaseSync(path);
  // Like real drivers, SQL errors become rejected promises rather than sync throws.
  const later = <T>(work: () => T): Promise<T> => new Promise((resolve) => resolve(work()));
  return {
    raw: db,
    exec: (sql) => later(() => db.exec(sql)),
    run: (sql, params: readonly SqlValue[] = []) =>
      later(() => Number(db.prepare(sql).run(...params).changes)),
    all: <T>(sql: string, params: readonly SqlValue[] = []) =>
      later(() => db.prepare(sql).all(...params) as T[]),
    close: () => later(() => db.close()),
  };
}
