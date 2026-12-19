// EP-042 part 1 (ADR-019, ADR-023): assets against SQLite. An asset's cash moves only through its
// own commands, as ASSET_BUY and ASSET_SELL movements: never income or expense. Valuations,
// ownership changes and the S04 asset field post nothing.
import { randomBytes } from 'node:crypto';
import type { Uuid } from '@expense-planner/contracts';
import { describe, expect, it } from 'vitest';
import {
  BACKUP_FORMAT,
  addAssetOwnership,
  addAssetValuation,
  assetDetail,
  assetIssueOf,
  assetOfTransaction,
  assetsView,
  bytesSource,
  createBackup,
  createWallet,
  dashboard,
  deleteAsset,
  deleteAssetValuation,
  disposeAsset,
  entryDetail,
  exportCsv,
  openAssetEditor,
  openBackup,
  openTransactionEditor,
  reopenAsset,
  resetData,
  restoreBackup,
  saveAsset,
  saveTransaction,
  walletOverview,
  type AssetDisposalForm,
  type AssetEditor,
  type AssetForm,
} from '../src/index.ts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

const PASS = 'correct horse battery';
const crypto = { randomBytes: (k: number) => new Uint8Array(randomBytes(k)), iterations: 10_000 };

let n = 0x420000;
const key = () => uuid(n++);

async function setup(firstId = 0x421000) {
  const ctx = await onboardedProfile('SAR', 'Asia/Riyadh', firstId); // 2026-11-04, Riyadh
  const cash = await createWallet(
    ctx.deps,
    ctx.active,
    { name: 'Cash', type: 'cash', currency: 'SAR', openingBalance: '100000' },
    key(),
  );
  return { ...ctx, cash };
}
type Setup = Awaited<ReturnType<typeof setup>>;

const balance = async (s: Setup) =>
  (await walletOverview(s.active)).active.find((w) => w.wallet.id === s.cash.id)!.balanceMinor;
const entryCount = async (s: Setup) => (await s.active.session.wallets.entries(s.cash.id)).length;
const monthSummary = async (s: Setup) =>
  (await dashboard(s.deps, s.active, { kind: 'month' }, 'SAR')).summary!;

async function addAsset(
  s: Setup,
  changes: Partial<AssetForm> = {},
): Promise<{ editor: AssetEditor; id: Uuid }> {
  const editor = await openAssetEditor(s.deps, s.active, null);
  const asset = await saveAsset(
    s.deps,
    s.active,
    editor,
    {
      ...editor.form,
      name: 'Car',
      value: '20000',
      date: '2026-11-01',
      walletId: s.cash.id,
      paid: '21000',
      ...changes,
    },
    key(),
  );
  return { editor, id: asset.id };
}

const sale = (s: Setup, changes: Partial<AssetDisposalForm> = {}): AssetDisposalForm => ({
  kind: 'sold',
  walletId: s.cash.id,
  proceeds: '23000',
  date: '2026-11-03',
  note: '',
  ...changes,
});

describe('EP-042: assets (ADR-019, ADR-023)', () => {
  it('a purchase moves cash once and is never an expense; a retry posts nothing more', async () => {
    const s = await setup();
    const before = await monthSummary(s);
    const editor = await openAssetEditor(s.deps, s.active, null);
    const form = {
      ...editor.form,
      name: 'Car',
      value: '20000',
      date: '2026-11-01',
      walletId: s.cash.id,
      paid: '21000',
    };
    const k = key();
    const asset = await saveAsset(s.deps, s.active, editor, form, k);
    await saveAsset(s.deps, s.active, editor, form, k);
    expect(await balance(s)).toBe(10_000_000 - 2_100_000);
    expect((await s.active.session.assets.list()).length).toBe(1);
    // Only the closing balance changes: no income, expense or category figure (ADR-019).
    expect(await monthSummary(s)).toEqual({
      ...before,
      closingMinor: before.closingMinor - 2_100_000,
    });
    const movement = await s.active.session.movements.get(asset.movementId!);
    expect(movement).toMatchObject({
      purpose: 'ASSET_BUY',
      subject: { type: 'asset', id: asset.id },
    });
  });

  it('an asset already owned posts nothing; its figures use value × ownership', async () => {
    const s = await setup();
    const entries = await entryCount(s);
    const { id } = await addAsset(s, {
      name: 'Land',
      kind: 'land',
      acquisition: 'owned',
      value: '100000.01',
      ownership: '37.5',
    });
    expect(await entryCount(s)).toBe(entries);
    const view = await assetsView(s.active, '2026-11-04');
    expect(view.active[0]!.figures).toMatchObject({
      valueMinor: 10_000_001,
      basisPoints: 3_750,
      // 10,000,001 × 0.375 = 3,750,000.375, rounded half away from zero.
      shareMinor: 3_750_000,
      paidMinor: null,
    });
    expect(view.totals).toEqual([
      { currency: 'SAR', valueMinor: 10_000_001, shareMinor: 3_750_000, count: 1 },
    ]);
    expect((await assetDetail(s.active, id, '2026-11-04'))?.canDelete).toBe(true);
  });

  it('fixing the acquisition revises its movement; a details edit posts nothing', async () => {
    const s = await setup();
    const { id } = await addAsset(s);
    let editor = await openAssetEditor(s.deps, s.active, id);
    await saveAsset(s.deps, s.active, editor, { ...editor.form, paid: '20500' }, key());
    expect(await balance(s)).toBe(10_000_000 - 2_050_000);
    const entries = await entryCount(s);
    editor = await openAssetEditor(s.deps, s.active, id);
    await saveAsset(s.deps, s.active, editor, { ...editor.form, name: 'Family car' }, key());
    expect(await entryCount(s)).toBe(entries);
    expect((await s.active.session.assets.get(id))?.name).toBe('Family car');
    // Removing the cash voids the movement: the wallet is as before the purchase.
    editor = await openAssetEditor(s.deps, s.active, id);
    await saveAsset(s.deps, s.active, editor, { ...editor.form, acquisition: 'owned' }, key());
    expect(await balance(s)).toBe(10_000_000);
  });

  it('valuations and ownership changes post nothing and follow their dates', async () => {
    const s = await setup();
    const { id } = await addAsset(s);
    const asset = (await s.active.session.assets.get(id))!;
    const entries = await entryCount(s);
    await addAssetValuation(s.deps, s.active, asset, key(), {
      date: '2026-11-02',
      amount: '18000',
      note: '',
    });
    await addAssetOwnership(s.deps, s.active, asset, key(), {
      date: '2026-11-03',
      amount: '50',
      note: 'Sold half to my brother',
    });
    expect(await entryCount(s)).toBe(entries);
    const detail = (await assetDetail(s.active, id, '2026-11-04'))!;
    expect(detail.figures).toMatchObject({
      valueMinor: 1_800_000,
      valuedOn: '2026-11-02',
      basisPoints: 5_000,
      shareMinor: 900_000,
    });
    // A row before the acquisition is refused; the acquisition cannot move past its rows.
    await expect(
      addAssetValuation(s.deps, s.active, asset, key(), {
        date: '2026-10-30',
        amount: '1',
        note: '',
      }),
    ).rejects.toMatchObject({ issue: 'beforeAcquired' });
    const editor = await openAssetEditor(s.deps, s.active, id);
    await expect(
      saveAsset(s.deps, s.active, editor, { ...editor.form, date: '2026-11-04' }, key()),
    ).rejects.toMatchObject({ issue: 'rowsBefore' });
    // Deleting a valuation brings back the value at acquisition.
    await deleteAssetValuation(s.deps, s.active, detail.valuations[0]!);
    expect((await assetDetail(s.active, id, '2026-11-04'))!.figures.valueMinor).toBe(2_000_000);
  });

  it('a sale brings cash back as a movement, never income; the gain is shown only; reopen undoes it', async () => {
    const s = await setup();
    const { id } = await addAsset(s);
    const before = await monthSummary(s);
    let asset = (await s.active.session.assets.get(id))!;
    const saleId = key();
    const k = key();
    const sold = await disposeAsset(s.deps, s.active, asset, [s.cash], saleId, sale(s), k);
    // A retried sale posts nothing more.
    await disposeAsset(s.deps, s.active, asset, [s.cash], saleId, sale(s), k);
    expect(await balance(s)).toBe(10_000_000 - 2_100_000 + 2_300_000);
    expect(await monthSummary(s)).toEqual({
      ...before,
      closingMinor: before.closingMinor + 2_300_000,
    });
    const detail = (await assetDetail(s.active, id, '2026-11-04'))!;
    expect(detail.figures).toMatchObject({
      state: 'sold',
      proceedsMinor: 2_300_000,
      gainMinor: 200_000,
    });
    expect(detail.canDelete).toBe(false);
    // Sold: no valuation, and the acquisition's cash is fixed until reopened.
    await expect(
      addAssetValuation(s.deps, s.active, sold, key(), {
        date: '2026-11-04',
        amount: '1',
        note: '',
      }),
    ).rejects.toMatchObject({ issue: 'disposed' });
    asset = await reopenAsset(s.deps, s.active, sold, key());
    expect(asset.disposal).toBeNull();
    expect(asset.pastDisposals).toHaveLength(1);
    expect(await balance(s)).toBe(10_000_000 - 2_100_000);
    expect(
      (await assetDetail(s.active, id, '2026-11-04'))!.movements.map((m) => m.movement.status),
    ).toEqual(['void', 'posted']);
  });

  it('closing moves no cash, and a sale before the acquisition is refused', async () => {
    const s = await setup();
    const { id } = await addAsset(s);
    const asset = (await s.active.session.assets.get(id))!;
    await expect(
      disposeAsset(
        s.deps,
        s.active,
        asset,
        [s.cash],
        key(),
        sale(s, { date: '2026-10-31' }),
        key(),
      ),
    ).rejects.toMatchObject({ issue: 'beforeAcquired' });
    const entries = await entryCount(s);
    await disposeAsset(
      s.deps,
      s.active,
      asset,
      [s.cash],
      key(),
      sale(s, { kind: 'closed', walletId: '', proceeds: '' }),
      key(),
    );
    expect(await entryCount(s)).toBe(entries);
    expect((await assetDetail(s.active, id, '2026-11-04'))!.figures).toMatchObject({
      state: 'closed',
      gainMinor: -2_100_000,
    });
  });

  it('deletes only an asset with no cash, taking its rows and links (Q1, A6)', async () => {
    const s = await setup();
    const bought = await addAsset(s);
    const boughtAsset = (await s.active.session.assets.get(bought.id))!;
    let issue = '';
    await deleteAsset(s.deps, s.active, boughtAsset, key()).catch((e: unknown) => {
      issue = assetIssueOf(e);
    });
    expect(issue).toBe('hasCash');

    const owned = await addAsset(s, { name: 'Watch', acquisition: 'owned' });
    const ownedAsset = (await s.active.session.assets.get(owned.id))!;
    await addAssetValuation(s.deps, s.active, ownedAsset, key(), {
      date: '2026-11-02',
      amount: '500',
      note: '',
    });
    const editor = await openTransactionEditor(s.deps, s.active, { action: 'create' });
    const category = editor.categories.expense[0]!.category.id;
    const ref = await saveTransaction(
      s.deps,
      s.active,
      editor,
      {
        ...editor.form,
        walletId: s.cash.id,
        categoryId: category,
        amount: '30',
        assetId: owned.id,
      },
      key(),
    );
    expect(await assetOfTransaction(s.active, ref.id)).toBe(owned.id);
    await deleteAsset(s.deps, s.active, ownedAsset, key());
    expect(await assetOfTransaction(s.active, ref.id)).toBeNull();
    expect(await s.active.session.assets.listValuations()).toEqual([]);
    expect((await assetsView(s.active, '2026-11-04')).active.map((a) => a.asset.id)).toEqual([
      bought.id,
    ]);
  });

  it('the S04 asset field is metadata: nothing posts, an edit shows Edited, the asset lists it', async () => {
    const s = await setup();
    const { id } = await addAsset(s);
    const editor = await openTransactionEditor(s.deps, s.active, { action: 'create' });
    expect(editor.assets?.map((a) => a.id)).toEqual([id]);
    const category = editor.categories.expense[0]!.category.id;
    const ref = await saveTransaction(
      s.deps,
      s.active,
      editor,
      { ...editor.form, walletId: s.cash.id, categoryId: category, amount: '300' },
      key(),
    );
    const entries = await entryCount(s);
    const edit = await openTransactionEditor(s.deps, s.active, { action: 'edit', ref });
    expect(edit.form.assetId).toBe('');
    await saveTransaction(s.deps, s.active, edit, { ...edit.form, assetId: id }, key());
    expect(await entryCount(s)).toBe(entries);
    const detail = await entryDetail(s.active, ref);
    expect(detail.type === 'transaction' && detail.asset?.id).toBe(id);
    expect(detail.type === 'transaction' && detail.edited).toBe(true);
    expect((await assetDetail(s.active, id, '2026-11-04'))!.linked.map((t) => t.id)).toEqual([
      ref.id,
    ]);
  });
});

describe('EP-042: CSV and backups (format 11)', () => {
  it('names the asset on its movement rows; the asset itself is not exported', async () => {
    const s = await setup();
    await addAsset(s);
    const file = await exportCsv(s.deps, s.active);
    const [header, ...rows] = file.text.trim().split(/\r?\n/);
    const assetColumn = header!.split(',').indexOf('asset');
    expect(assetColumn).toBeGreaterThan(0);
    const movementRows = rows.filter((r) => r.includes('ASSET_BUY'));
    expect(movementRows).toHaveLength(1);
    expect(movementRows[0]!.split(',')[assetColumn]).toBe('Car');
  });

  it('a backup carries assets, valuations and ownership changes', async () => {
    const a = await setup();
    expect(BACKUP_FORMAT).toBeGreaterThanOrEqual(11);
    const { id } = await addAsset(a);
    const asset = (await a.active.session.assets.get(id))!;
    await addAssetOwnership(a.deps, a.active, asset, key(), {
      date: '2026-11-02',
      amount: '60',
      note: '',
    });
    const opened = await openBackup(
      bytesSource((await createBackup(a.deps, a.active, PASS, crypto)).parts),
      PASS,
    );
    const b = await onboardedProfile('SAR', 'Asia/Riyadh', 0x423000);
    await resetData(b.deps, b.active);
    const restored = await restoreBackup(b.deps, null, opened);
    expect(await restored.session.assets.list()).toEqual(await a.active.session.assets.list());
    expect(await restored.session.assets.listOwnership()).toEqual(
      await a.active.session.assets.listOwnership(),
    );
  });
});
