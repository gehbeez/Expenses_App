import { describe, expect, it } from 'vitest';
import { UuidSchema } from '@expense-planner/contracts';
import { exportReminder, uuidV7Generator, webCryptoRandom } from '../src/index.ts';
import { requestPersistentStorage } from '../src/indexeddb/storageHealth.ts';

describe('UUID v7 generator', () => {
  it('produces valid version-7 UUIDs that sort by time', () => {
    let clock = Date.UTC(2026, 10, 2, 9, 0, 0);
    const ids = uuidV7Generator(webCryptoRandom(), () => clock);
    const made: string[] = [];
    for (let i = 0; i < 50; i++) {
      clock += 1;
      made.push(ids.newId());
    }
    for (const id of made) {
      expect(UuidSchema.safeParse(id).success).toBe(true);
      expect(id[14]).toBe('7');
      expect('89ab').toContain(id[19]);
    }
    expect([...made].sort()).toEqual(made);
    expect(new Set(made).size).toBe(50);
  });

  it('encodes the timestamp in the first 48 bits', () => {
    const ms = Date.UTC(2026, 10, 2, 9, 0, 0);
    const id = uuidV7Generator(
      () => new Uint8Array(16),
      () => ms,
    ).newId();
    expect(Number.parseInt(id.replaceAll('-', '').slice(0, 12), 16)).toBe(ms);
  });
});

describe('export reminder policy (DECISIONS.md, EP-005)', () => {
  const base = {
    persisted: false,
    lastExportAt: null,
    firstUseAt: '2026-10-01T00:00:00.000Z',
    transactionsSinceExport: 0,
  };
  it('reminds after 30 days or 50 transactions when storage is not persistent', () => {
    expect(exportReminder({ ...base, now: '2026-10-30T23:00:00.000Z' })).toEqual({ due: false });
    expect(exportReminder({ ...base, now: '2026-10-31T00:00:00.000Z' })).toMatchObject({
      due: true,
      reason: 'days',
      daysSinceExport: 30,
    });
    expect(
      exportReminder({ ...base, transactionsSinceExport: 50, now: '2026-10-05T00:00:00.000Z' }),
    ).toMatchObject({ due: true, reason: 'transactions' });
    expect(
      exportReminder({
        ...base,
        lastExportAt: '2026-10-20T00:00:00.000Z',
        transactionsSinceExport: 49,
        now: '2026-11-01T00:00:00.000Z',
      }),
    ).toEqual({ due: false });
  });

  it('reminds every 90 days when storage is persistent, regardless of volume', () => {
    const persisted = { ...base, persisted: true, transactionsSinceExport: 500 };
    expect(exportReminder({ ...persisted, now: '2026-12-29T00:00:00.000Z' })).toEqual({
      due: false,
    });
    expect(exportReminder({ ...persisted, now: '2026-12-30T00:00:00.000Z' })).toMatchObject({
      due: true,
      reason: 'days',
    });
  });
});

describe('storage health', () => {
  it('reports granted, denied, prompt timeouts and missing support', async () => {
    const manager = (persisted: boolean, answer: Promise<boolean>) => ({
      persisted: () => Promise.resolve(persisted),
      persist: () => answer,
      estimate: () => Promise.resolve({ usage: 2048, quota: 1048576 }),
    });
    expect(await requestPersistentStorage(manager(true, Promise.resolve(true)))).toMatchObject({
      request: 'granted',
      persisted: true,
      quotaBytes: 1048576,
    });
    expect(await requestPersistentStorage(manager(false, Promise.resolve(false)))).toMatchObject({
      request: 'denied',
      persisted: false,
    });
    const pending = new Promise<boolean>(() => undefined);
    expect(await requestPersistentStorage(manager(false, pending), 20)).toMatchObject({
      request: 'timeout',
    });
    expect(await requestPersistentStorage(undefined)).toMatchObject({
      supported: false,
      request: 'unsupported',
    });
  });
});

describe('IndexedDB schema version', () => {
  it('the newer-database check uses the highest version the schema declares', async () => {
    const { ExpenseDb, INDEXEDDB_SCHEMA_VERSION } = await import('../src/indexeddb/dexieStore.ts');
    // A stale constant makes every reload refuse the app's own database as "newer" (EP-042 part 2).
    expect(new ExpenseDb('verno-check').verno).toBe(INDEXEDDB_SCHEMA_VERSION);
  });
});
