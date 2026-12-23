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
    expect(results.length).toBe(66);
    // The whole suite runs in one test, and slow CI runners passed the 5 s default.
  }, 60_000);

  it('passes the forward compatibility suite (ADR-018)', async () => {
    const results = await runCompatibilityConformance(
      (name) => openSqliteStore(nodeSqliteDriver(file(name))),
      'compatibility',
      sqliteRawAccess((name) => nodeSqliteDriver(file(name))),
    );
    expect(results.filter((r) => !r.ok)).toEqual([]);
    expect(results.length).toBe(14);
  });

  it('migrates to the latest schema once and records it in user_version', async () => {
    const driver = nodeSqliteDriver(file('migrate'));
    expect(await migrate(driver, SQLITE_MIGRATIONS)).toEqual({ from: 0, to: 26 });
    expect(await migrate(driver, SQLITE_MIGRATIONS)).toEqual({ from: 26, to: 26 });
    await driver.close();
  });

  it('keeps data through a later migration, and rolls back a failing one', async () => {
    const path = file('upgrade');
    const store = await openSqliteStore(nodeSqliteDriver(path));
    await store.transaction((tx) => tx.setMeta('kept', 'yes'));
    await store.close();

    const next = { version: 27, sql: 'ALTER TABLE wallets ADD COLUMN color TEXT;' };
    const broken = { version: 28, sql: 'CREATE TABLE extra (x); SELECT no_such_function();' };
    const driver = nodeSqliteDriver(path);
    await expect(migrate(driver, [...SQLITE_MIGRATIONS, next, broken])).rejects.toThrow();
    const [row] = await driver.all<{ user_version: number }>('PRAGMA user_version');
    expect(row?.user_version).toBe(27);
    expect(await driver.all("SELECT name FROM sqlite_master WHERE name = 'extra'")).toEqual([]);
    expect(await driver.all("SELECT value FROM meta WHERE key = 'kept'")).toEqual([
      { value: 'yes' },
    ]);
    await driver.close();
  });

  it('migration 8 adds only its tables to a database at version 7', async () => {
    const driver = nodeSqliteDriver(file('from-7'));
    await migrate(
      driver,
      SQLITE_MIGRATIONS.filter((m) => m.version <= 7),
    );
    await driver.run(
      "INSERT INTO ledger_entries (id, owner_id, wallet_id, source_id, occurred_at, data) VALUES ('e1', 'o', 'w', 's', 't', '{\"deltaMinor\":5}')",
    );
    const dump = () => driver.all('SELECT * FROM ledger_entries');
    const before = await dump();
    expect(
      await migrate(
        driver,
        SQLITE_MIGRATIONS.filter((m) => m.version <= 9),
      ),
    ).toEqual({ from: 7, to: 9 });
    expect(await dump()).toEqual(before);
    expect(await driver.all('SELECT * FROM record_links')).toEqual([]);
    expect(await driver.all('SELECT * FROM record_revisions')).toEqual([]);
    await driver.close();
  });

  it('migration 14 adds only the empty people and debt tables (EP-016)', async () => {
    const driver = nodeSqliteDriver(file('from-13'));
    await migrate(
      driver,
      SQLITE_MIGRATIONS.filter((m) => m.version <= 13),
    );
    const upTo14 = SQLITE_MIGRATIONS.filter((m) => m.version <= 14);
    await driver.run(
      "INSERT INTO ledger_entries (id, owner_id, wallet_id, source_id, occurred_at, data) VALUES ('e1', 'o', 'w', 's', '2026-01-01T00:00:00.000Z', '{}')",
    );
    const dump = () => driver.all('SELECT * FROM ledger_entries');
    const tables = () => driver.all("SELECT name FROM sqlite_master WHERE type = 'table'");
    const before = await dump();
    const known = (await tables()) as { name: string }[];
    expect(await migrate(driver, upTo14)).toEqual({ from: 13, to: 14 });
    expect(await dump()).toEqual(before);
    const added = ((await tables()) as { name: string }[])
      .map((t) => t.name)
      .filter((name) => !known.some((k) => k.name === name));
    expect(added.sort()).toEqual(['debt_settlements', 'debts', 'people']);
    for (const table of added) expect(await driver.all(`SELECT * FROM ${table}`)).toEqual([]);
    await driver.close();
  });

  it('migration 15 adds only the empty attachments table (EP-094)', async () => {
    const driver = nodeSqliteDriver(file('from-14'));
    await migrate(
      driver,
      SQLITE_MIGRATIONS.filter((m) => m.version <= 14),
    );
    await driver.run(
      "INSERT INTO ledger_entries (id, owner_id, wallet_id, source_id, occurred_at, data) VALUES ('e1', 'o', 'w', 's', '2026-01-01T00:00:00.000Z', '{}')",
    );
    const dump = () => driver.all('SELECT * FROM ledger_entries');
    const tables = () => driver.all("SELECT name FROM sqlite_master WHERE type = 'table'");
    const before = await dump();
    const known = (await tables()) as { name: string }[];
    expect(
      await migrate(
        driver,
        SQLITE_MIGRATIONS.filter((m) => m.version <= 15),
      ),
    ).toEqual({
      from: 14,
      to: 15,
    });
    expect(await dump()).toEqual(before);
    const added = ((await tables()) as { name: string }[])
      .map((t) => t.name)
      .filter((name) => !known.some((k) => k.name === name));
    expect(added).toEqual(['attachments']);
    expect(await driver.all('SELECT * FROM attachments')).toEqual([]);
    await driver.close();
  });

  it('migration 16 adds only the empty goal tables (EP-095)', async () => {
    const driver = nodeSqliteDriver(file('from-15'));
    await migrate(
      driver,
      SQLITE_MIGRATIONS.filter((m) => m.version <= 15),
    );
    await driver.run(
      "INSERT INTO ledger_entries (id, owner_id, wallet_id, source_id, occurred_at, data) VALUES ('e1', 'o', 'w', 's', '2026-01-01T00:00:00.000Z', '{}')",
    );
    const dump = () => driver.all('SELECT * FROM ledger_entries');
    const tables = () => driver.all("SELECT name FROM sqlite_master WHERE type = 'table'");
    const before = await dump();
    const known = (await tables()) as { name: string }[];
    expect(
      await migrate(
        driver,
        SQLITE_MIGRATIONS.filter((m) => m.version <= 16),
      ),
    ).toEqual({ from: 15, to: 16 });
    expect(await dump()).toEqual(before);
    const added = ((await tables()) as { name: string }[])
      .map((t) => t.name)
      .filter((name) => !known.some((k) => k.name === name));
    expect(added).toEqual(['goals', 'goal_entries']);
    expect(await driver.all('SELECT * FROM goals')).toEqual([]);
    expect(await driver.all('SELECT * FROM goal_entries')).toEqual([]);
    await driver.close();
  });

  it('migration 17 adds only the empty tag and event tables (EP-039)', async () => {
    const driver = nodeSqliteDriver(file('from-16'));
    await migrate(
      driver,
      SQLITE_MIGRATIONS.filter((m) => m.version <= 16),
    );
    await driver.run(
      "INSERT INTO ledger_entries (id, owner_id, wallet_id, source_id, occurred_at, data) VALUES ('e1', 'o', 'w', 's', '2026-01-01T00:00:00.000Z', '{}')",
    );
    await driver.run(
      "INSERT INTO record_links (id, owner_id, source_id, target_id, version, data) VALUES ('l1', 'o', 's', 't', 0, '{}')",
    );
    const dump = async () => [
      await driver.all('SELECT * FROM ledger_entries'),
      await driver.all('SELECT * FROM record_links'),
    ];
    const tables = () => driver.all("SELECT name FROM sqlite_master WHERE type = 'table'");
    const before = await dump();
    const known = (await tables()) as { name: string }[];
    expect(
      await migrate(
        driver,
        SQLITE_MIGRATIONS.filter((m) => m.version <= 17),
      ),
    ).toEqual({ from: 16, to: 17 });
    expect(await dump()).toEqual(before);
    const added = ((await tables()) as { name: string }[])
      .map((t) => t.name)
      .filter((name) => !known.some((k) => k.name === name));
    expect(added).toEqual(['tags', 'events']);
    expect(await driver.all('SELECT * FROM tags')).toEqual([]);
    expect(await driver.all('SELECT * FROM events')).toEqual([]);
    await driver.close();
  });

  it('migration 19 adds only the two empty schedule tables (EP-038 PR B)', async () => {
    const driver = nodeSqliteDriver(file('from-18'));
    await migrate(
      driver,
      SQLITE_MIGRATIONS.filter((m) => m.version <= 18),
    );
    await driver.run(
      "INSERT INTO ledger_entries (id, owner_id, wallet_id, source_id, occurred_at, data) VALUES ('e1', 'o', 'w', 's', '2026-01-01T00:00:00.000Z', '{}')",
    );
    await driver.run(
      "INSERT INTO debts (id, owner_id, version, deleted_at, data) VALUES ('d1', 'o', 0, NULL, '{}')",
    );
    const dump = async () => [
      await driver.all('SELECT * FROM ledger_entries'),
      await driver.all('SELECT * FROM debts'),
    ];
    const tables = () => driver.all("SELECT name FROM sqlite_master WHERE type = 'table'");
    const before = await dump();
    const known = (await tables()) as { name: string }[];
    expect(
      await migrate(
        driver,
        SQLITE_MIGRATIONS.filter((m) => m.version <= 19),
      ),
    ).toEqual({ from: 18, to: 19 });
    expect(await dump()).toEqual(before);
    const added = ((await tables()) as { name: string }[])
      .map((t) => t.name)
      .filter((name) => !known.some((k) => k.name === name));
    expect(added).toEqual(['debt_schedule_versions', 'debt_schedule_items']);
    expect(await driver.all('SELECT * FROM debt_schedule_items')).toEqual([]);
    await driver.close();
  });

  it('migration 25 adds only the empty EP-043 tables, keeping wallets as they were', async () => {
    const driver = nodeSqliteDriver(file('from-24'));
    await migrate(
      driver,
      SQLITE_MIGRATIONS.filter((m) => m.version <= 24),
    );
    const dump = () => driver.all('SELECT * FROM wallets ORDER BY id');
    const tables = () => driver.all("SELECT name FROM sqlite_master WHERE type = 'table'");
    const before = await dump();
    const known = (await tables()) as { name: string }[];
    expect(
      await migrate(
        driver,
        SQLITE_MIGRATIONS.filter((m) => m.version <= 25),
      ),
    ).toEqual({ from: 24, to: 25 });
    expect(await dump()).toEqual(before);
    const added = ((await tables()) as { name: string }[])
      .map((t) => t.name)
      .filter((name) => !known.some((k) => k.name === name));
    expect(added).toEqual(['holdings', 'holding_trades', 'holding_prices']);
    expect(await driver.all('SELECT * FROM holding_trades')).toEqual([]);
    await driver.close();
  });

  it('migration 26 adds only the empty EP-103 profile settings table, keeping meta as it was', async () => {
    const driver = nodeSqliteDriver(file('from-25'));
    await migrate(
      driver,
      SQLITE_MIGRATIONS.filter((m) => m.version <= 25),
    );
    const dump = () => driver.all('SELECT * FROM meta ORDER BY key');
    const tables = () => driver.all("SELECT name FROM sqlite_master WHERE type = 'table'");
    const before = await dump();
    const known = (await tables()) as { name: string }[];
    expect(await migrate(driver, SQLITE_MIGRATIONS)).toEqual({ from: 25, to: 26 });
    expect(await dump()).toEqual(before);
    const added = ((await tables()) as { name: string }[])
      .map((t) => t.name)
      .filter((name) => !known.some((k) => k.name === name));
    expect(added).toEqual(['profile_settings']);
    expect(await driver.all('SELECT * FROM profile_settings')).toEqual([]);
    await driver.close();
  });

  it('migration 24 adds only the empty damage records table, keeping assets as they were', async () => {
    const driver = nodeSqliteDriver(file('from-23'));
    await migrate(
      driver,
      SQLITE_MIGRATIONS.filter((m) => m.version <= 23),
    );
    await driver.run(
      "INSERT INTO assets (id, owner_id, version, deleted_at, data) VALUES ('a1', 'o', 0, NULL, '{\"name\":\"Car\"}')",
    );
    const dump = () => driver.all('SELECT * FROM assets ORDER BY id');
    const tables = () => driver.all("SELECT name FROM sqlite_master WHERE type = 'table'");
    const before = await dump();
    const known = (await tables()) as { name: string }[];
    expect(
      await migrate(
        driver,
        SQLITE_MIGRATIONS.filter((m) => m.version <= 24),
      ),
    ).toEqual({ from: 23, to: 24 });
    expect(await dump()).toEqual(before);
    const added = ((await tables()) as { name: string }[])
      .map((t) => t.name)
      .filter((name) => !known.some((k) => k.name === name));
    expect(added).toEqual(['asset_events']);
    expect(await driver.all('SELECT * FROM asset_events')).toEqual([]);
    await driver.close();
  });

  it('migration 23 adds only the empty EP-042 tables, keeping movements as they were', async () => {
    const driver = nodeSqliteDriver(file('from-22'));
    const upTo23 = SQLITE_MIGRATIONS.filter((m) => m.version <= 23);
    await migrate(
      driver,
      SQLITE_MIGRATIONS.filter((m) => m.version <= 22),
    );
    await driver.run(
      'INSERT INTO movements (id, owner_id, version, deleted_at, wallet_id, occurred_at, data) VALUES (\'m1\', \'o\', 0, NULL, \'w\', \'2026-01-01T00:00:00.000Z\', \'{"subject":{"type":"asset","id":"a1"}}\')',
    );
    const dump = () => driver.all('SELECT * FROM movements ORDER BY id');
    const tables = () => driver.all("SELECT name FROM sqlite_master WHERE type = 'table'");
    const before = await dump();
    const known = (await tables()) as { name: string }[];
    expect(await migrate(driver, upTo23)).toEqual({ from: 22, to: 23 });
    expect(await dump()).toEqual(before);
    const added = ((await tables()) as { name: string }[])
      .map((t) => t.name)
      .filter((name) => !known.some((k) => k.name === name))
      .sort();
    expect(added).toEqual(['asset_ownership', 'asset_valuations', 'assets']);
    for (const table of added) expect(await driver.all(`SELECT * FROM ${table}`)).toEqual([]);
    expect(await migrate(driver, upTo23)).toEqual({ from: 23, to: 23 });
    await driver.close();
  });

  it('migration 22 adds only the empty EP-045 tables, keeping receipts as they were', async () => {
    const driver = nodeSqliteDriver(file('from-21'));
    const upTo22 = SQLITE_MIGRATIONS.filter((m) => m.version <= 22);
    await migrate(
      driver,
      SQLITE_MIGRATIONS.filter((m) => m.version <= 21),
    );
    await driver.run(
      "INSERT INTO receipts (id, owner_id, version, deleted_at, subject_id, data) VALUES ('r1', 'o', 0, NULL, 't1', '{\"merchantName\":\"Shop\"}')",
    );
    const dump = () => driver.all('SELECT * FROM receipts ORDER BY id');
    const tables = () => driver.all("SELECT name FROM sqlite_master WHERE type = 'table'");
    const before = await dump();
    const known = (await tables()) as { name: string }[];
    expect(await migrate(driver, upTo22)).toEqual({ from: 21, to: 22 });
    expect(await dump()).toEqual(before);
    const added = ((await tables()) as { name: string }[])
      .map((t) => t.name)
      .filter((name) => !known.some((k) => k.name === name))
      .sort();
    expect(added).toEqual(['merchants', 'products']);
    for (const table of added) expect(await driver.all(`SELECT * FROM ${table}`)).toEqual([]);
    expect(await migrate(driver, upTo22)).toEqual({ from: 22, to: 22 });
    await driver.close();
  });

  it('migration 21 adds only the empty EP-017 tables and an index, keeping transactions as they were', async () => {
    const driver = nodeSqliteDriver(file('from-20'));
    const upTo21 = SQLITE_MIGRATIONS.filter((m) => m.version <= 21);
    await migrate(
      driver,
      SQLITE_MIGRATIONS.filter((m) => m.version <= 20),
    );
    await driver.run(
      "INSERT INTO transactions (id, owner_id, version, deleted_at, wallet_id, occurred_at, occurred_local_date, data) VALUES ('t1', 'o', 0, NULL, 'w', '2026-01-01T00:00:00.000Z', '2026-01-01', '{\"groupId\":\"g1\"}')",
    );
    await driver.run(
      "INSERT INTO transactions (id, owner_id, version, deleted_at, wallet_id, occurred_at, occurred_local_date, data) VALUES ('t2', 'o', 0, NULL, 'w', '2026-01-01T00:00:00.000Z', '2026-01-01', '{}')",
    );
    const dump = () => driver.all('SELECT * FROM transactions ORDER BY id');
    const tables = () => driver.all("SELECT name FROM sqlite_master WHERE type = 'table'");
    const before = await dump();
    const known = (await tables()) as { name: string }[];
    expect(await migrate(driver, upTo21)).toEqual({ from: 20, to: 21 });
    expect(await dump()).toEqual(before);
    const added = ((await tables()) as { name: string }[])
      .map((t) => t.name)
      .filter((name) => !known.some((k) => k.name === name))
      .sort();
    expect(added).toEqual(['receipts', 'transaction_groups']);
    for (const table of added) expect(await driver.all(`SELECT * FROM ${table}`)).toEqual([]);
    // A purchase's payments are read through the partial index.
    const plan = await driver.all<{ detail: string }>(
      "EXPLAIN QUERY PLAN SELECT data FROM transactions WHERE json_extract(data, '$.groupId') = 'g1' AND owner_id = 'o'",
    );
    expect(plan.map((p) => p.detail).join(' ')).toContain('transactions_group');
    expect(await migrate(driver, upTo21)).toEqual({ from: 21, to: 21 });
    await driver.close();
  });

  it('migration 20 adds only the four empty Batch 11 tables and keeps wallets and people as they were', async () => {
    const driver = nodeSqliteDriver(file('from-19'));
    const upTo20 = SQLITE_MIGRATIONS.filter((m) => m.version <= 20);
    await migrate(
      driver,
      SQLITE_MIGRATIONS.filter((m) => m.version <= 19),
    );
    await driver.run(
      "INSERT INTO ledger_entries (id, owner_id, wallet_id, source_id, occurred_at, data) VALUES ('e1', 'o', 'w', 's', '2026-01-01T00:00:00.000Z', '{}')",
    );
    await driver.run(
      "INSERT INTO people (id, owner_id, version, deleted_at, data) VALUES ('p1', 'o', 0, NULL, '{}')",
    );
    await driver.run(
      "INSERT INTO wallets (id, owner_id, version, deleted_at, data) VALUES ('w1', 'o', 0, NULL, '{}')",
    );
    const dump = async () => [
      await driver.all('SELECT * FROM ledger_entries'),
      await driver.all('SELECT * FROM people'),
      await driver.all('SELECT * FROM wallets'),
    ];
    const tables = () => driver.all("SELECT name FROM sqlite_master WHERE type = 'table'");
    const before = await dump();
    const known = (await tables()) as { name: string }[];
    expect(await migrate(driver, upTo20)).toEqual({ from: 19, to: 20 });
    expect(await dump()).toEqual(before);
    const added = ((await tables()) as { name: string }[])
      .map((t) => t.name)
      .filter((name) => !known.some((k) => k.name === name))
      .sort();
    expect(added).toEqual(['household', 'member_budgets', 'payment_cards', 'wallet_details']);
    for (const table of added) expect(await driver.all(`SELECT * FROM ${table}`)).toEqual([]);
    // One details record per wallet (option A).
    await driver.run(
      "INSERT INTO wallet_details (id, owner_id, version, deleted_at, wallet_id, data) VALUES ('d1', 'o', 0, NULL, 'w1', '{}')",
    );
    await expect(
      driver.run(
        "INSERT INTO wallet_details (id, owner_id, version, deleted_at, wallet_id, data) VALUES ('d2', 'o', 0, NULL, 'w1', '{}')",
      ),
    ).rejects.toThrow();
    // Running the migrations again changes nothing.
    expect(await migrate(driver, upTo20)).toEqual({ from: 20, to: 20 });
    await driver.close();
  });

  it('migration 18 adds only the empty Home preferences table (EP-053)', async () => {
    const driver = nodeSqliteDriver(file('from-17'));
    await migrate(
      driver,
      SQLITE_MIGRATIONS.filter((m) => m.version <= 17),
    );
    await driver.run(
      "INSERT INTO ledger_entries (id, owner_id, wallet_id, source_id, occurred_at, data) VALUES ('e1', 'o', 'w', 's', '2026-01-01T00:00:00.000Z', '{}')",
    );
    const dump = () => driver.all('SELECT * FROM ledger_entries');
    const tables = () => driver.all("SELECT name FROM sqlite_master WHERE type = 'table'");
    const before = await dump();
    const known = (await tables()) as { name: string }[];
    expect(
      await migrate(
        driver,
        SQLITE_MIGRATIONS.filter((m) => m.version <= 18),
      ),
    ).toEqual({
      from: 17,
      to: 18,
    });
    expect(await dump()).toEqual(before);
    const added = ((await tables()) as { name: string }[])
      .map((t) => t.name)
      .filter((name) => !known.some((k) => k.name === name));
    expect(added).toEqual(['dashboard_preferences']);
    expect(await driver.all('SELECT * FROM dashboard_preferences')).toEqual([]);
    await driver.close();
  });

  it('migration 9 adds only the refunds table to a database at version 8', async () => {
    const driver = nodeSqliteDriver(file('from-8'));
    await migrate(
      driver,
      SQLITE_MIGRATIONS.filter((m) => m.version <= 8),
    );
    await driver.run(
      "INSERT INTO ledger_entries (id, owner_id, wallet_id, source_id, occurred_at, data) VALUES ('e1', 'o', 'w', 's', '2026-01-01', '{\"deltaMinor\":1}')",
    );
    const dump = () => driver.all('SELECT * FROM ledger_entries');
    const tables = () => driver.all("SELECT name FROM sqlite_master WHERE type = 'table'");
    const before = await dump();
    const known = (await tables()) as { name: string }[];
    expect(
      await migrate(
        driver,
        SQLITE_MIGRATIONS.filter((m) => m.version <= 9),
      ),
    ).toEqual({ from: 8, to: 9 });
    expect(await dump()).toEqual(before);
    expect(await driver.all('SELECT * FROM refunds')).toEqual([]);
    const added = ((await tables()) as { name: string }[])
      .map((t) => t.name)
      .filter((name) => !known.some((k) => k.name === name));
    expect(added).toEqual(['refunds']);
    await driver.close();
  });

  it('migration 10 adds only an empty totals table, and leaves the ledger alone', async () => {
    const driver = nodeSqliteDriver(file('from-9'));
    await migrate(
      driver,
      SQLITE_MIGRATIONS.filter((m) => m.version <= 9),
    );
    await driver.run(
      "INSERT INTO ledger_entries (id, owner_id, wallet_id, source_id, occurred_at, data) VALUES ('e1', 'o', 'w', 's', '2026-01-01T00:00:00.000Z', '{}')",
    );
    const dump = () => driver.all('SELECT * FROM ledger_entries');
    const tables = () => driver.all("SELECT name FROM sqlite_master WHERE type = 'table'");
    const before = await dump();
    const known = (await tables()) as { name: string }[];
    expect(
      await migrate(
        driver,
        SQLITE_MIGRATIONS.filter((m) => m.version <= 10),
      ),
    ).toEqual({ from: 9, to: 10 });
    expect(await dump()).toEqual(before);
    expect(await driver.all('SELECT * FROM wallet_day_totals')).toEqual([]);
    const added = ((await tables()) as { name: string }[])
      .map((t) => t.name)
      .filter((name) => !known.some((k) => k.name === name));
    expect(added).toEqual(['wallet_day_totals']);
    await driver.close();
  });

  it('migration 11 adds only empty recurring tables, and leaves every row alone (EP-018)', async () => {
    const driver = nodeSqliteDriver(file('from-10'));
    await migrate(
      driver,
      SQLITE_MIGRATIONS.filter((m) => m.version <= 10),
    );
    await driver.run(
      "INSERT INTO ledger_entries (id, owner_id, wallet_id, source_id, occurred_at, data) VALUES ('e1', 'o', 'w', 's', '2026-01-01T00:00:00.000Z', '{}')",
    );
    await driver.run(
      "INSERT INTO templates (id, owner_id, version, deleted_at, data) VALUES ('t1', 'o', 0, NULL, '{}')",
    );
    const tables = () => driver.all("SELECT name FROM sqlite_master WHERE type = 'table'");
    const dump = async () => [
      await driver.all('SELECT * FROM ledger_entries'),
      await driver.all('SELECT * FROM templates'),
    ];
    const before = await dump();
    const known = (await tables()) as { name: string }[];
    expect(
      await migrate(
        driver,
        SQLITE_MIGRATIONS.filter((m) => m.version <= 11),
      ),
    ).toEqual({ from: 10, to: 11 });
    expect(await dump()).toEqual(before);
    const added = ((await tables()) as { name: string }[])
      .map((t) => t.name)
      .filter((name) => !known.some((k) => k.name === name));
    expect(added).toEqual(['recurring_rules', 'recurring_rule_versions', 'recurring_occurrences']);
    for (const name of added) expect(await driver.all(`SELECT * FROM ${name}`)).toEqual([]);
    // One occurrence per rule and date, enforced by the database too.
    const insert = (id: string) =>
      driver.run(
        `INSERT INTO recurring_occurrences (id, owner_id, version, rule_id, scheduled_date, status, data) VALUES ('${id}', 'o', 0, 'r', '2026-11-01', 'pending', '{}')`,
      );
    await insert('a');
    await expect(insert('b')).rejects.toThrow(/UNIQUE/);
    await driver.close();
  });

  it('migrations 12 and 13 add only empty tables (exchange rates, EP-030; sync, EP-021), and leave every row alone', async () => {
    const driver = nodeSqliteDriver(file('from-11'));
    await migrate(
      driver,
      SQLITE_MIGRATIONS.filter((m) => m.version <= 11),
    );
    await driver.run(
      "INSERT INTO ledger_entries (id, owner_id, wallet_id, source_id, occurred_at, data) VALUES ('e1', 'o', 'w', 's', '2026-01-01T00:00:00.000Z', '{}')",
    );
    await driver.run(
      "INSERT INTO wallets (id, owner_id, version, deleted_at, data) VALUES ('w1', 'o', 0, NULL, '{}')",
    );
    const tables = () => driver.all("SELECT name FROM sqlite_master WHERE type = 'table'");
    const dump = async () => [
      await driver.all('SELECT * FROM ledger_entries'),
      await driver.all('SELECT * FROM wallets'),
    ];
    const before = await dump();
    const known = (await tables()) as { name: string }[];
    const upTo = (version: number) => SQLITE_MIGRATIONS.filter((m) => m.version <= version);
    const added = async () =>
      ((await tables()) as { name: string }[])
        .map((t) => t.name)
        .filter((name) => !known.some((k) => k.name === name));
    expect(await migrate(driver, upTo(12))).toEqual({ from: 11, to: 12 });
    expect(await dump()).toEqual(before);
    expect(await added()).toEqual(['exchange_rates']);
    expect(await driver.all('SELECT * FROM exchange_rates')).toEqual([]);
    // EP-021: migration 13 adds only the empty device-only sync table.
    expect(await migrate(driver, upTo(13))).toEqual({ from: 12, to: 13 });
    expect(await dump()).toEqual(before);
    expect(await added()).toEqual(['exchange_rates', 'sync_items']);
    expect(await driver.all('SELECT * FROM sync_items')).toEqual([]);
    await driver.close();
  });

  it('blocks UPDATE and DELETE on record revisions at the database level', async () => {
    const driver = nodeSqliteDriver(file('revisions-immutable'));
    await migrate(driver, SQLITE_MIGRATIONS);
    await driver.run(
      "INSERT INTO record_revisions (id, owner_id, record_id, data) VALUES ('r1', 'o', 'x', '{}')",
    );
    await expect(driver.run('UPDATE record_revisions SET data = \'{"x":1}\'')).rejects.toThrow(
      /immutable/,
    );
    await expect(driver.run('DELETE FROM record_revisions')).rejects.toThrow(/immutable/);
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
