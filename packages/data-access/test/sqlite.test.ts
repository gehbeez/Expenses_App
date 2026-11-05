import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { SQLITE_MIGRATIONS, migrate, openSqliteStore } from '../src/sqlite/index.ts';
import {
  runCompatibilityConformance,
  runConformance,
  sqliteRawAccess,
  writeSqliteV1Records,
} from '../src/testing/index.ts';
import { nodeSqliteDriver } from './nodeSqliteDriver.ts';

const dir = mkdtempSync(join(tmpdir(), 'ep005-sqlite-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const file = (name: string) => join(dir, `${name}.db`);

describe('SQLite adapter on node:sqlite', () => {
  it('passes the adapter conformance suite', async () => {
    const results = await runConformance(
      (name) => openSqliteStore(nodeSqliteDriver(file(name))),
      'conformance',
      (name, records) => writeSqliteV1Records(nodeSqliteDriver(file(name)), records),
    );
    expect(results.filter((r) => !r.ok)).toEqual([]);
    expect(results.length).toBe(33);
  });

  it('passes the forward compatibility suite (ADR-018)', async () => {
    const results = await runCompatibilityConformance(
      (name) => openSqliteStore(nodeSqliteDriver(file(name))),
      'compatibility',
      sqliteRawAccess((name) => nodeSqliteDriver(file(name))),
    );
    expect(results.filter((r) => !r.ok)).toEqual([]);
    expect(results.length).toBe(8);
  });

  it('migrates to the latest schema once and records it in user_version', async () => {
    const driver = nodeSqliteDriver(file('migrate'));
    expect(await migrate(driver, SQLITE_MIGRATIONS)).toEqual({ from: 0, to: 7 });
    expect(await migrate(driver, SQLITE_MIGRATIONS)).toEqual({ from: 7, to: 7 });
    await driver.close();
  });

  it('keeps data through a later migration, and rolls back a failing one', async () => {
    const path = file('upgrade');
    const store = await openSqliteStore(nodeSqliteDriver(path));
    await store.transaction((tx) => tx.setMeta('kept', 'yes'));
    await store.close();

    const next = { version: 8, sql: 'ALTER TABLE wallets ADD COLUMN color TEXT;' };
    const broken = { version: 9, sql: 'CREATE TABLE extra (x); SELECT no_such_function();' };
    const driver = nodeSqliteDriver(path);
    await expect(migrate(driver, [...SQLITE_MIGRATIONS, next, broken])).rejects.toThrow();
    const [row] = await driver.all<{ user_version: number }>('PRAGMA user_version');
    expect(row?.user_version).toBe(8);
    expect(await driver.all("SELECT name FROM sqlite_master WHERE name = 'extra'")).toEqual([]);
    expect(await driver.all("SELECT value FROM meta WHERE key = 'kept'")).toEqual([
      { value: 'yes' },
    ]);
    await driver.close();
  });

  it('blocks UPDATE and DELETE on ledger entries at the database level', async () => {
    const driver = nodeSqliteDriver(file('immutable'));
    await migrate(driver, SQLITE_MIGRATIONS);
    await driver.run(
      "INSERT INTO ledger_entries (id, owner_id, wallet_id, source_id, occurred_at, data) VALUES ('e1', 'o', 'w', 's', 't', '{}')",
    );
    await expect(driver.run('UPDATE ledger_entries SET data = \'{"x":1}\'')).rejects.toThrow(
      /immutable/,
    );
    await expect(driver.run('DELETE FROM ledger_entries')).rejects.toThrow(/immutable/);
    await driver.close();
  });
});
