// EP-042 part 1: assets (ADR-019, ADR-023; Batch 12 plan, A1 to A7, Q1 to Q3).
import { describe, expect, it } from 'vitest';
import type {
  Asset,
  AssetOwnership,
  AssetValuation,
  LedgerCommand,
} from '@expense-planner/contracts';
import {
  applyLedgerCommand,
  assetFigures,
  assetValueOn,
  attributableMinor,
  cashFlow,
  countsInReports,
  DEFAULT_REPORTING,
  emptyLedger,
  formatBasisPoints,
  ownershipOn,
  parsePercentBasisPoints,
  walletBalance,
  type LedgerState,
} from '../src/index.ts';
import {
  DEVICE,
  ISSUED_AT,
  OWNER,
  WHEN,
  command,
  opening,
  sequentialIds,
  uuid,
  wallet,
} from './ledgerFixtures.ts';

const CASH = uuid(1);
const BANK = uuid(2);
const USD = uuid(3);
const ASSET = uuid(0x700);
const BUY = uuid(0x701);
const SELL = uuid(0x702);
const ids = sequentialIds();

function apply(state: LedgerState, c: LedgerCommand): LedgerState {
  const result = applyLedgerCommand(state, c, ids);
  if (!result.outcome.ok) throw new Error(result.outcome.message);
  return result.state;
}

function rejection(state: LedgerState, c: LedgerCommand): string {
  const result = applyLedgerCommand(state, c, ids);
  if (result.outcome.ok) throw new Error(`${c.type} was accepted`);
  return result.outcome.message;
}

const start = (): LedgerState =>
  apply(emptyLedger([wallet(1, 'SAR'), wallet(2, 'SAR'), wallet(3, 'USD')]), opening(1, 100000));

const acquire = (extra: Record<string, unknown> = {}, key?: string) =>
  command(
    'asset.acquire',
    {
      assetId: ASSET,
      name: 'Car',
      kind: 'vehicle',
      currency: 'SAR',
      valueMinor: 60000,
      ownershipBasisPoints: 10000,
      note: null,
      cash: { walletId: CASH, movementId: BUY, amountMinor: 62000 },
      ...WHEN,
      ...extra,
    } as never,
    key === undefined ? {} : { key },
  );

const LATER = {
  occurredAt: '2026-11-20T09:00:00.000Z',
  occurredTz: 'Asia/Riyadh',
  occurredLocalDate: '2026-11-20',
};

const sell = (amountMinor: number, version: number, extra: Record<string, unknown> = {}) =>
  command(
    'asset.dispose',
    {
      assetId: ASSET,
      kind: 'sold',
      sale: { walletId: BANK, movementId: SELL, amountMinor },
      note: null,
      ...LATER,
      ...extra,
    } as never,
    { expectedVersion: version },
  );

const assetOf = (s: LedgerState): Asset => s.assets.get(ASSET)!;
const cash = (s: LedgerState, id = CASH) => walletBalance(s.entries, id);

/** Income and expense as reports count them: asset movements never reach them (ADR-019). */
function reported(s: LedgerState): { income: number; expense: number } {
  let income = 0;
  let expense = 0;
  for (const t of s.transactions.values()) {
    if (t.status !== 'posted' || !countsInReports(t, DEFAULT_REPORTING)) continue;
    if (t.kind === 'income') income += t.amountMinor;
    else expense += t.amountMinor;
  }
  return { income, expense };
}

describe('acquiring an asset (ADR-019)', () => {
  it('bought with cash: the wallet falls by what was paid, with no income or expense', () => {
    const s = apply(start(), acquire());
    expect(cash(s)).toBe(100000 - 62000);
    expect(reported(s)).toEqual({ income: 0, expense: 0 });
    const asset = assetOf(s);
    expect(asset).toMatchObject({
      walletId: CASH,
      movementId: BUY,
      paidMinor: 62000,
      valueMinor: 60000,
      disposal: null,
      status: 'posted',
      version: 0,
    });
    expect(s.movements.get(BUY)).toMatchObject({
      purpose: 'ASSET_BUY',
      amountMinor: 62000,
      subject: { type: 'asset', id: ASSET },
    });
    const flow = cashFlow({
      entries: s.entries,
      walletIds: new Set([CASH]),
      currency: 'SAR',
      period: { from: '2026-11-01', to: '2026-11-30' },
    });
    expect(flow.classes.capitalAsset).toBe(-62000);
    expect(flow.classes.operating).toBe(0);
  });

  it('already owned: nothing posts', () => {
    const before = start();
    const s = apply(before, acquire({ cash: null }));
    expect(s.entries).toHaveLength(before.entries.length);
    expect(assetOf(s)).toMatchObject({ walletId: null, movementId: null, paidMinor: null });
  });

  it('a retry posts nothing more; the same key with other content is refused', () => {
    const key = uuid(0x7ff);
    const once = apply(start(), acquire({}, key));
    const again = applyLedgerCommand(once, acquire({}, key), ids);
    expect(again.replayed).toBe(true);
    expect(again.state.entries).toHaveLength(once.entries.length);
    const other = applyLedgerCommand(once, acquire({ name: 'Boat' }, key), ids);
    expect(other.outcome).toMatchObject({ ok: false, code: 'IDEMPOTENCY_REPLAY' });
  });

  it('refuses a wallet in another currency (A2) and an archived wallet', () => {
    expect(
      rejection(start(), acquire({ cash: { walletId: USD, movementId: BUY, amountMinor: 1 } })),
    ).toBe('asset:currency');
    const archived = apply(
      emptyLedger([wallet(1, 'SAR', true)]),
      acquire({ cash: null, assetId: uuid(0x7a0) }),
    );
    expect(rejection(archived, acquire())).toMatch(/archived/);
  });

  it('refuses an id in use', () => {
    const s = apply(start(), acquire({ cash: null }));
    expect(rejection(s, acquire({ cash: null }))).toMatch(/exists/);
  });
});

describe('an asset changes only through its own commands', () => {
  it('a plain movement command cannot post, change or void an asset movement', () => {
    const s = apply(start(), acquire());
    expect(
      rejection(
        s,
        command('movement.record', {
          movementId: uuid(0x7b0),
          walletId: CASH,
          purpose: 'ASSET_BUY',
          amountMinor: 1,
          subject: { type: 'asset', id: ASSET },
          note: null,
          ...WHEN,
        }),
      ),
    ).toBe('asset:movementProtected');
    expect(
      rejection(
        s,
        command(
          'movement.revise',
          {
            movementId: BUY,
            walletId: CASH,
            purpose: 'ASSET_BUY',
            amountMinor: 1,
            subject: { type: 'asset', id: ASSET },
            note: null,
            ...WHEN,
          },
          { expectedVersion: 0 },
        ),
      ),
    ).toBe('asset:movementProtected');
    expect(
      rejection(s, command('movement.void', { movementId: BUY }, { expectedVersion: 0 })),
    ).toBe('asset:movementProtected');
  });
});

describe('fixing an acquisition (A6)', () => {
  it('changes the amount and wallet: the movement keeps its id, the cash follows', () => {
    let s = apply(start(), acquire());
    s = apply(
      s,
      command(
        'asset.revise',
        {
          assetId: ASSET,
          cash: { walletId: BANK, movementId: BUY, amountMinor: 61000 },
          ...LATER,
        },
        { expectedVersion: 0 },
      ),
    );
    expect(cash(s)).toBe(100000);
    expect(cash(s, BANK)).toBe(-61000);
    expect(assetOf(s)).toMatchObject({
      walletId: BANK,
      paidMinor: 61000,
      occurredLocalDate: '2026-11-20',
      version: 1,
    });
    expect(s.movements.get(BUY)).toMatchObject({ version: 1, amountMinor: 61000 });
  });

  it('removing the cash voids the movement; adding it back posts a new one', () => {
    let s = apply(start(), acquire());
    s = apply(
      s,
      command('asset.revise', { assetId: ASSET, cash: null, ...WHEN }, { expectedVersion: 0 }),
    );
    expect(cash(s)).toBe(100000);
    expect(s.movements.get(BUY)?.status).toBe('void');
    expect(assetOf(s).movementId).toBeNull();
    const again = uuid(0x703);
    s = apply(
      s,
      command(
        'asset.revise',
        { assetId: ASSET, cash: { walletId: CASH, movementId: again, amountMinor: 500 }, ...WHEN },
        { expectedVersion: 1 },
      ),
    );
    expect(cash(s)).toBe(99500);
    expect(assetOf(s).movementId).toBe(again);
  });

  it('refuses a stale version, a new movement id over a live one, and a sold asset', () => {
    const s = apply(start(), acquire());
    expect(
      rejection(
        s,
        command('asset.revise', { assetId: ASSET, cash: null, ...WHEN }, { expectedVersion: 3 }),
      ),
    ).toMatch(/expected version/);
    expect(
      rejection(
        s,
        command(
          'asset.revise',
          {
            assetId: ASSET,
            cash: { walletId: CASH, movementId: uuid(0x7c0), amountMinor: 1 },
            ...WHEN,
          },
          { expectedVersion: 0 },
        ),
      ),
    ).toBe('asset:cashChanged');
    const sold = apply(s, sell(70000, 0));
    expect(
      rejection(
        sold,
        command('asset.revise', { assetId: ASSET, cash: null, ...WHEN }, { expectedVersion: 1 }),
      ),
    ).toBe('asset:disposed');
  });
});

describe('details post nothing (ADR-020)', () => {
  it('a name or value change is a new version with no entry; no change writes nothing', () => {
    const before = apply(start(), acquire());
    const details = {
      assetId: ASSET,
      name: 'Family car',
      kind: 'vehicle' as const,
      valueMinor: 58000,
      ownershipBasisPoints: 5000,
      note: 'Shared',
    };
    const s = apply(before, command('asset.annotate', details, { expectedVersion: 0 }));
    expect(s.entries).toHaveLength(before.entries.length);
    expect(assetOf(s)).toMatchObject({
      name: 'Family car',
      version: 1,
      ownershipBasisPoints: 5000,
    });
    const result = applyLedgerCommand(
      s,
      command('asset.annotate', details, { expectedVersion: 1 }),
      ids,
    );
    expect(result.outcome).toMatchObject({ ok: true });
    expect(result.outcome.ok && result.outcome.assets).toBeUndefined();
  });
});

describe('selling, closing and reopening (A1, A3)', () => {
  it('a sale adds the proceeds to the wallet, never as income', () => {
    const s = apply(apply(start(), acquire()), sell(70000, 0));
    expect(cash(s, BANK)).toBe(70000);
    expect(reported(s)).toEqual({ income: 0, expense: 0 });
    expect(assetOf(s).disposal).toMatchObject({
      kind: 'sold',
      walletId: BANK,
      movementId: SELL,
      proceedsMinor: 70000,
      recordedAt: ISSUED_AT,
    });
    expect(s.movements.get(SELL)).toMatchObject({ purpose: 'ASSET_SELL', amountMinor: 70000 });
  });

  it('closing moves no cash', () => {
    const before = apply(start(), acquire());
    const s = apply(
      before,
      command(
        'asset.dispose',
        { assetId: ASSET, kind: 'closed', sale: null, note: 'Written off', ...LATER },
        { expectedVersion: 0 },
      ),
    );
    expect(s.entries).toHaveLength(before.entries.length);
    expect(assetOf(s).disposal).toMatchObject({ kind: 'closed', movementId: null });
  });

  it('refuses a sale dated before the acquisition, and a second disposal', () => {
    const s = apply(start(), acquire({ ...LATER }));
    expect(rejection(s, sell(1, 0, { ...WHEN }))).toBe('asset:beforeAcquired');
    const sold = apply(s, sell(1, 0));
    expect(
      rejection(
        sold,
        sell(1, 1, { sale: { walletId: BANK, movementId: uuid(0x7d0), amountMinor: 1 } }),
      ),
    ).toBe('asset:disposed');
  });

  it('reopening reverses the sale and keeps it in the history; a retry posts nothing', () => {
    const sold = apply(apply(start(), acquire()), sell(70000, 0));
    const key = uuid(0x7e0);
    const reopen = command('asset.reopen', { assetId: ASSET }, { expectedVersion: 1, key });
    const s = apply(sold, reopen);
    expect(cash(s, BANK)).toBe(0);
    expect(s.movements.get(SELL)?.status).toBe('void');
    expect(assetOf(s).disposal).toBeNull();
    expect(assetOf(s).pastDisposals).toEqual([
      expect.objectContaining({ kind: 'sold', proceedsMinor: 70000, reopenedAt: ISSUED_AT }),
    ]);
    expect(applyLedgerCommand(s, reopen, ids).replayed).toBe(true);
    expect(rejection(s, command('asset.reopen', { assetId: ASSET }, { expectedVersion: 2 }))).toBe(
      'asset:notDisposed',
    );
  });
});

describe('deleting an asset (Q1, A6)', () => {
  it('an asset with no cash is deleted; one with live cash is refused', () => {
    const owned = apply(start(), acquire({ cash: null }));
    const s = apply(owned, command('asset.void', { assetId: ASSET }, { expectedVersion: 0 }));
    expect(assetOf(s).status).toBe('void');
    const bought = apply(start(), acquire());
    expect(
      rejection(bought, command('asset.void', { assetId: ASSET }, { expectedVersion: 0 })),
    ).toBe('asset:hasCash');
  });

  it('a sold asset is reopened before it can be deleted', () => {
    const owned = apply(start(), acquire({ cash: null }));
    const sold = apply(owned, sell(100, 0));
    expect(rejection(sold, command('asset.void', { assetId: ASSET }, { expectedVersion: 1 }))).toBe(
      'asset:hasCash',
    );
  });
});

const row = (date: string, n: number) => ({
  id: uuid(0x900 + n),
  ownerId: OWNER,
  createdAt: `2026-11-0${n}T00:00:00.000Z`,
  updatedAt: ISSUED_AT,
  schemaVersion: 1,
  version: 0,
  deletedAt: null as string | null,
  deviceId: DEVICE,
  assetId: ASSET,
  date,
  note: null,
});

describe('value and share (ADR-023, A5)', () => {
  it('works out the share exactly, half away from zero', () => {
    expect(attributableMinor(60000, 10000)).toBe(60000);
    expect(attributableMinor(60000, 3333)).toBe(19998);
    expect(attributableMinor(1, 5000)).toBe(1);
    expect(attributableMinor(1, 4999)).toBe(0);
    expect(attributableMinor(Number.MAX_SAFE_INTEGER, 10000)).toBe(Number.MAX_SAFE_INTEGER);
    expect(attributableMinor(Number.MAX_SAFE_INTEGER, 5000)).toBe(4503599627370496);
  });

  it('uses the latest valuation on or before a date, else the value when acquired', () => {
    const asset = assetOf(apply(start(), acquire()));
    const valuations: AssetValuation[] = [
      { ...row('2026-11-10', 1), valueMinor: 55000 },
      { ...row('2026-11-10', 2), valueMinor: 54000 },
      { ...row('2026-11-15', 3), valueMinor: 50000, deletedAt: ISSUED_AT },
    ];
    expect(assetValueOn(asset, valuations, '2026-11-05').valueMinor).toBe(60000);
    expect(assetValueOn(asset, valuations, '2026-11-12')).toMatchObject({
      valueMinor: 54000,
      valuedOn: '2026-11-10',
    });
    expect(assetValueOn(asset, valuations, '2026-11-20').valueMinor).toBe(54000);
  });

  it('uses the latest ownership change on or before a date', () => {
    const asset = assetOf(apply(start(), acquire()));
    const changes: AssetOwnership[] = [{ ...row('2026-11-10', 1), basisPoints: 2500 }];
    expect(ownershipOn(asset, changes, '2026-11-09')).toBe(10000);
    expect(ownershipOn(asset, changes, '2026-11-10')).toBe(2500);
  });

  it('a sold asset shows its gain, valued on the day it left (A3)', () => {
    const sold = assetOf(apply(apply(start(), acquire()), sell(70000, 0)));
    const valuations: AssetValuation[] = [{ ...row('2026-11-25', 1), valueMinor: 99000 }];
    const figures = assetFigures(sold, valuations, [], '2026-12-01');
    expect(figures).toMatchObject({
      state: 'sold',
      valueMinor: 60000,
      paidMinor: 62000,
      proceedsMinor: 70000,
      gainMinor: 8000,
    });
  });

  it('a closed asset bought with cash shows a loss of what was paid; one received shows none', () => {
    const closing = (s: LedgerState) =>
      apply(
        s,
        command(
          'asset.dispose',
          { assetId: ASSET, kind: 'closed', sale: null, note: null, ...LATER },
          { expectedVersion: 0 },
        ),
      );
    expect(
      assetFigures(assetOf(closing(apply(start(), acquire()))), [], [], '2026-12-01').gainMinor,
    ).toBe(-62000);
    expect(
      assetFigures(assetOf(closing(apply(start(), acquire({ cash: null })))), [], [], '2026-12-01')
        .gainMinor,
    ).toBeNull();
  });
});

describe('percentages', () => {
  it('formats and parses basis points without floats', () => {
    expect(formatBasisPoints(10000)).toBe('100');
    expect(formatBasisPoints(3750)).toBe('37.5');
    expect(formatBasisPoints(1)).toBe('0.01');
    expect(parsePercentBasisPoints('37.5')).toBe(3750);
    expect(parsePercentBasisPoints('0,01')).toBe(1);
    expect(parsePercentBasisPoints('100')).toBe(10000);
    expect(parsePercentBasisPoints('0')).toBeNull();
    expect(parsePercentBasisPoints('100.01')).toBeNull();
    expect(parsePercentBasisPoints('1.234')).toBeNull();
  });
});
