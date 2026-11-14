// EP-022, D2: held-out entries count nowhere, and a server entry of the same id is read in place
// of a held-out one. The stored rows never change (ADR-002).
import type { LedgerEntry } from '@expense-planner/contracts';
import { balanceFromDayTotals, walletBalance } from '@expense-planner/domain';
import { describe, expect, it } from 'vitest';
import {
  heldOutStore,
  holdOutEntries,
  readWalletDayTotals,
  rebuildWalletDayTotals,
  replaceHeldOutEntry,
} from '../src/index.ts';
import { openSqliteStore } from '../src/sqlite/index.ts';
import { nodeSqliteDriver } from './nodeSqliteDriver.ts';

const uuid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const OWNER = uuid(0xa0);
const A = uuid(1);
const B = uuid(2);
const SOURCE = uuid(0x50);

const entry = (n: number, walletId: string, deltaMinor: number): LedgerEntry => ({
  id: uuid(0x100 + n),
  ownerId: OWNER,
  createdAt: '2026-11-02T09:00:00.000Z',
  schemaVersion: 1,
  deviceId: uuid(0xd0),
  occurredAt: '2026-11-02T09:00:00.000Z',
  occurredTz: 'Asia/Riyadh',
  occurredLocalDate: '2026-11-02',
  walletId,
  deltaMinor,
  currency: 'SAR',
  entryType: n === 0 ? 'OPENING' : 'POSTING',
  sourceType: n === 0 ? 'wallet' : 'transaction',
  sourceId: n === 0 ? A : SOURCE,
  reversesEntryId: null,
  affectsBalance: true,
  inReports: true,
});

async function setup() {
  const raw = await openSqliteStore(nodeSqliteDriver(':memory:'));
  await raw.transaction((tx) =>
    tx.appendEntries([entry(0, A, 100_000), entry(1, A, -3_000), entry(2, A, -500)]),
  );
  return { raw, store: heldOutStore(raw) };
}

const read = (store: Awaited<ReturnType<typeof setup>>['store'], walletId?: string) =>
  store.transaction(async (tx) => ({
    items: (
      await tx.listEntries(
        walletId === undefined
          ? { ownerId: OWNER, limit: 1000 }
          : { ownerId: OWNER, walletId, limit: 1000 },
      )
    ).items,
    count: await tx.countEntries(OWNER),
    totals: await readWalletDayTotals(tx, OWNER),
  }));

describe('held-out entries (EP-022, D2)', () => {
  it('leave every read, the count and the daily totals, and stay stored', async () => {
    const { raw, store } = await setup();
    await store.transaction((tx) => holdOutEntries(tx, [uuid(0x102)]));
    const { items, count, totals } = await read(store);
    expect(items.map((e) => e.id)).toEqual([uuid(0x100), uuid(0x101)]);
    expect(count).toBe(2);
    expect(balanceFromDayTotals(totals, A)).toBe(97_000);
    expect(await raw.transaction((tx) => tx.countEntries(OWNER))).toBe(3);
    expect((await raw.snapshot()).entries).toHaveLength(3);
  });

  it("read the server's entry in place of a held-out one, also in another wallet", async () => {
    const { store } = await setup();
    await store.transaction(async (tx) => {
      await holdOutEntries(tx, [uuid(0x101)]);
      await replaceHeldOutEntry(tx, entry(1, B, -2_500));
      await rebuildWalletDayTotals(tx, OWNER);
    });
    const all = await read(store);
    expect(all.items.find((e) => e.id === uuid(0x101))).toMatchObject({ walletId: B });
    expect(all.count).toBe(3);
    expect(balanceFromDayTotals(all.totals, A)).toBe(99_500);
    expect(balanceFromDayTotals(all.totals, B)).toBe(-2_500);
    expect(walletBalance((await read(store, A)).items, A)).toBe(99_500);
    expect((await read(store, B)).items.map((e) => e.id)).toEqual([uuid(0x101)]);
  });

  it('change nothing while the list is empty', async () => {
    const { store } = await setup();
    const { items, count } = await read(store);
    expect(items).toHaveLength(3);
    expect(count).toBe(3);
  });
});
