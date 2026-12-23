// EP-117 (ADR-054): financed asset use cases against SQLite. The price is never an expense; the
// asset's cost is the down payment plus the financed principal; a correction moves no cash and
// carries the principal repaid as this device sees it.
import { describe, expect, it } from 'vitest';
import { costBasisOf, outstandingOf } from '@expense-planner/domain';
import {
  assetIssueOf,
  buyAssetFinanced,
  correctFinancedAssetPrice,
  createWallet,
  walletOverview,
} from '../src/index.ts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

let n = 0x4a0000;
const key = () => uuid(n++);

async function setup() {
  const ctx = await onboardedProfile('SAR', 'Asia/Riyadh', 0x4a1000); // 2026-11-04, Riyadh
  const cash = await createWallet(
    ctx.deps,
    ctx.active,
    { name: 'Cash', type: 'cash', currency: 'SAR', openingBalance: '100000' },
    key(),
  );
  return { ...ctx, cash };
}

describe('EP-117: financed assets', () => {
  it('buys with a down payment, corrects the price with no cash, and refuses a stale correction', async () => {
    const s = await setup();
    const balance = async () =>
      (await walletOverview(s.active)).active.find((w) => w.wallet.id === s.cash.id)!.balanceMinor;
    const assetId = key();
    const debtId = key();
    const asset = await buyAssetFinanced(
      s.deps,
      s.active,
      {
        assetId,
        debtId,
        name: 'Car',
        kind: 'vehicle',
        valueMinor: 5_000_000,
        ownershipBasisPoints: 10_000,
        note: null,
        currency: 'SAR',
        priceMinor: 5_000_000,
        downPayment: { walletId: s.cash.id, movementId: key(), amountMinor: 1_000_000 },
        personId: null,
        counterpartyName: 'Dealer',
        dueDate: null,
        debtNote: null,
        charges: [],
        occurredAt: '2026-11-04T09:00:00.000Z',
        occurredTz: 'Asia/Riyadh',
        occurredLocalDate: '2026-11-04',
      },
      key(),
    );
    expect(await balance()).toBe(10_000_000 - 1_000_000);
    expect(costBasisOf(asset)).toEqual({ known: true, costMinor: 5_000_000 });

    const corrected = await correctFinancedAssetPrice(s.deps, s.active, asset, 4_500_000, key());
    expect(costBasisOf(corrected)).toEqual({ known: true, costMinor: 4_500_000 });
    expect(await balance()).toBe(9_000_000);
    const debt = (await s.active.session.debts.get(debtId))!;
    expect(outstandingOf(debt, [])).toBe(3_500_000);

    // The old asset version is refused as a conflict; nothing changes.
    const stale = await correctFinancedAssetPrice(s.deps, s.active, asset, 4_000_000, key()).then(
      () => null,
      (e: unknown) => assetIssueOf(e),
    );
    expect(stale).toBe('conflict');
    // A price at the down payment leaves nothing financed.
    const tooLow = await correctFinancedAssetPrice(
      s.deps,
      s.active,
      corrected,
      1_000_000,
      key(),
    ).then(
      () => null,
      (e: unknown) => assetIssueOf(e),
    );
    expect(tooLow).toBe('downPaymentTooLarge');
    expect((await s.active.session.debts.get(debtId))!.principalMinor).toBe(3_500_000);
  });
});
