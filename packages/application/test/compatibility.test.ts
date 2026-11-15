// ADR-018: use cases explain data from a newer app instead of failing silently.
import type { LedgerEntry, Wallet } from '@expense-planner/contracts';
import { describe, expect, it } from 'vitest';
import {
  BudgetError,
  ChangeEvents,
  CategoryError,
  TemplateError,
  TransactionError,
  WalletError,
  archiveBudget,
  deleteCategory,
  deleteTemplate,
  isUpgradeRequired,
  updateWallet,
  voidEntry,
  walletDetail,
  type AppDeps,
  type EntryDetail,
  type OpenProfile,
} from '../src/index.ts';

const uuid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const WALLET = uuid(1);
const upgrade = Object.assign(new Error('newer'), { code: 'UPGRADE_REQUIRED' });

const entry = (n: number, deltaMinor: number, over: object = {}): LedgerEntry =>
  ({
    id: uuid(n),
    walletId: WALLET,
    deltaMinor,
    entryType: 'POSTING',
    sourceType: 'transaction',
    sourceId: uuid(n + 0x100),
    affectsBalance: true,
    occurredAt: '2026-11-05T09:00:00.000Z',
    occurredLocalDate: '2026-11-05',
    ...over,
  }) as LedgerEntry;

const wallet = { id: WALLET, version: 0, currency: 'SAR', name: 'Cash', type: 'cash' } as Wallet;

function profileWith(session: object): OpenProfile {
  return { profile: {}, session } as unknown as OpenProfile;
}

describe('FC-08: wallet history with entries from a newer app', () => {
  const detailOf = (entries: LedgerEntry[]) =>
    walletDetail(
      profileWith({
        wallets: {
          get: () => Promise.resolve(wallet),
          entries: () => Promise.resolve(entries),
          inUse: () => Promise.resolve(false),
        },
        movements: { listForWallet: () => Promise.resolve([]) },
      }),
      WALLET,
    );

  it('marks an unknown type or source as other, with no link, and counts it', async () => {
    const detail = await detailOf([
      entry(1, 10000, { entryType: 'OPENING', sourceType: 'wallet' }),
      entry(2, -500, { entryType: 'ENTRY_FROM_THE_FUTURE' }),
      entry(3, -200, { sourceType: 'sourceFromTheFuture' }),
      entry(4, 200, { entryType: 'REVERSAL', sourceType: 'sourceFromTheFuture' }),
    ]);
    const items = [...detail.history].sort((a, b) => a.entry.id.localeCompare(b.entry.id));
    expect(items.map((h) => [h.kind, h.link])).toEqual([
      ['opening', null],
      ['other', null],
      ['other', null],
      ['other', null],
    ]);
    expect(detail.balanceMinor).toBe(9500);
  });

  it('labels each movement by purpose, with no link, and its reversal too (EP-035)', async () => {
    const purposes = [
      ['DEBT_LEND', 'debtLend'],
      ['DEBT_BORROW', 'debtBorrow'],
      ['DEBT_REPAYMENT_IN', 'debtRepaymentIn'],
      ['DEBT_REPAYMENT_OUT', 'debtRepaymentOut'],
      ['ASSET_BUY', 'assetBuy'],
      ['ASSET_SELL', 'assetSell'],
      ['HOLDING_BUY', 'holdingBuy'],
      ['HOLDING_SELL', 'holdingSell'],
    ] as const;
    const detail = await detailOf([
      ...purposes.map(([entryType], i) =>
        entry(i + 1, -100, { entryType, sourceType: 'movement' }),
      ),
      entry(9, 100, { entryType: 'REVERSAL', sourceType: 'movement' }),
    ]);
    const items = [...detail.history].sort((a, b) => a.entry.id.localeCompare(b.entry.id));
    expect(items.map((h) => [h.kind, h.link])).toEqual([
      ...purposes.map(([, kind]) => [kind, null]),
      ['reversal', null],
    ]);
    expect(detail.balanceMinor).toBe(-700);
  });

  it('keeps links for entries it knows', async () => {
    const detail = await detailOf([
      entry(1, -100),
      entry(2, -100, { sourceType: 'transfer' }),
      entry(3, 100, { entryType: 'REVERSAL' }),
    ]);
    const items = [...detail.history].sort((a, b) => a.entry.id.localeCompare(b.entry.id));
    expect(items.map((h) => [h.kind, h.link])).toEqual([
      ['posting', { type: 'transaction', id: uuid(0x101) }],
      ['posting', { type: 'transfer', id: uuid(0x102) }],
      ['reversal', { type: 'transaction', id: uuid(0x103) }],
    ]);
  });
});

describe('UPGRADE_REQUIRED reaches the screens as a problem', () => {
  const blocked = () => Promise.reject(upgrade);
  const deps = { events: new ChangeEvents() } as unknown as AppDeps;
  const failure = (work: Promise<unknown>) =>
    work.then(
      () => null,
      (e: unknown) => e,
    );

  it('for wallets', async () => {
    const error = await failure(
      updateWallet(deps, profileWith({ wallets: { update: blocked } }), wallet, {
        name: 'New',
        type: 'cash',
      }),
    );
    expect(error).toBeInstanceOf(WalletError);
    expect(error).toMatchObject({ problem: 'upgradeRequired' });
  });

  it('for transactions', async () => {
    const detail = {
      voided: false,
      type: 'transaction',
      feeOfTransferId: null,
      transaction: { id: uuid(9), version: 0 },
    };
    const error = await failure(
      voidEntry(
        deps,
        profileWith({ transactions: { void: blocked, voidTransfer: blocked } }),
        detail as unknown as EntryDetail,
        uuid(8),
      ),
    );
    expect(error).toBeInstanceOf(TransactionError);
    expect(error).toMatchObject({ problem: 'upgradeRequired' });
  });

  it('for budgets, categories and templates', async () => {
    const item = { id: uuid(7), version: 0 } as never;
    const budget = await failure(
      archiveBudget(deps, profileWith({ budgets: { archive: blocked } }), item),
    );
    expect(budget).toBeInstanceOf(BudgetError);
    expect(budget).toMatchObject({ problem: 'upgradeRequired' });
    const category = await failure(
      deleteCategory(deps, profileWith({ categories: { delete: blocked } }), item),
    );
    expect(category).toBeInstanceOf(CategoryError);
    expect(category).toMatchObject({ problem: 'upgradeRequired' });
    const template = await failure(
      deleteTemplate(deps, profileWith({ templates: { delete: blocked } }), item),
    );
    expect(template).toBeInstanceOf(TemplateError);
    expect(template).toMatchObject({ problem: 'upgradeRequired' });
  });

  it('isUpgradeRequired recognizes only that code', () => {
    expect(isUpgradeRequired(upgrade)).toBe(true);
    expect(isUpgradeRequired(new Error('other'))).toBe(false);
    expect(isUpgradeRequired({ code: 'NOT_FOUND' })).toBe(false);
    expect(isUpgradeRequired(null)).toBe(false);
  });
});
