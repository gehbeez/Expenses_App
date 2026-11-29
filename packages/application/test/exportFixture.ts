// EP-027 and EP-066: a profile with every kind of record, in SAR, KWD and JPY.
import { createWallet } from '../src/index.ts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

let n = 0xc000;
const id = () => uuid(n++);

const at = (date: string, tz = 'Asia/Riyadh') => ({
  occurredAt: `${date}T09:00:00.000Z`,
  occurredTz: tz,
  occurredLocalDate: date,
});

/** A profile with every kind of record, in SAR, KWD and JPY. */
export async function richProfile() {
  const ctx = await onboardedProfile();
  const { deps, active } = ctx;
  const { session } = active;
  const wallet = (name: string, currency: string, opening: string, type = 'cash') =>
    createWallet(deps, active, { name, type, currency, openingBalance: opening }, id());
  const cash = await wallet('Cash, main', 'SAR', '1000');
  const kwd = await wallet('Kuwait', 'KWD', '5.125', 'bank');
  const yen = await wallet('Yen', 'JPY', '0');
  const card = await wallet('Card', 'SAR', '-250', 'credit');
  const categories = await session.categories.list();
  const groceries = categories.find((c) => c.seedKey === 'groceries')!;
  const salary = categories.find((c) => c.seedKey === 'salary')!;
  const sub = await session.categories.create({
    kind: 'expense',
    name: 'Bakery "fresh"',
    parentId: groceries.id,
  });
  const tx = (over: object) =>
    session.transactions.record(
      {
        transactionId: id(),
        kind: 'expense',
        walletId: cash.id,
        categoryId: groceries.id,
        amountMinor: 1000,
        note: null,
        priority: 'normal',
        affectsBalance: true,
        inReports: true,
        ...at('2026-11-02'),
        ...over,
      },
      id(),
    );
  const bread = await tx({ categoryId: sub.id, amountMinor: 4550, note: 'خبز, "طازج"\nسطر' });
  await tx({
    kind: 'income',
    categoryId: salary.id,
    amountMinor: 300000,
    priority: null,
    ...at('2026-11-01'),
  });
  await tx({ amountMinor: 999, affectsBalance: false, note: '=1+1', priority: 'discretionary' });
  const voided = await tx({ amountMinor: 777 });
  await session.transactions.void(voided.id, voided.version, id());
  await session.transactions.recordTransfer(
    {
      transferId: id(),
      sourceWalletId: cash.id,
      destinationWalletId: kwd.id,
      sourceAmountMinor: 12200,
      destinationAmountMinor: 10000,
      rate: '0.081967',
      note: 'to Kuwait',
      fee: {
        transactionId: id(),
        amountMinor: 500,
        categoryId: categories.find((c) => c.seedKey === 'fees')!.id,
      },
      ...at('2026-11-03'),
    },
    id(),
  );
  await session.transactions.recordTransfer(
    {
      transferId: id(),
      sourceWalletId: cash.id,
      destinationWalletId: card.id,
      sourceAmountMinor: 5000,
      destinationAmountMinor: 5000,
      rate: null,
      note: null,
      fee: null,
      ...at('2026-11-03'),
    },
    id(),
  );
  await session.refunds.record(
    {
      refundId: id(),
      walletId: cash.id,
      amountMinor: 550,
      originalTransactionId: bread.id,
      categoryId: null,
      appliedAmountMinor: null,
      rate: null,
      rateDate: null,
      note: 'stale',
      ...at('2026-11-04'),
    },
    id(),
  );
  await session.refunds.record(
    {
      refundId: id(),
      walletId: yen.id,
      amountMinor: 300,
      originalTransactionId: null,
      categoryId: groceries.id,
      appliedAmountMinor: null,
      rate: null,
      rateDate: null,
      note: null,
      ...at('2026-11-04'),
    },
    id(),
  );
  await session.movements.record(
    {
      movementId: id(),
      walletId: kwd.id,
      purpose: 'DEBT_BORROW',
      amountMinor: 2000,
      subject: null,
      note: 'loan',
      ...at('2026-11-05'),
    },
    id(),
  );
  await session.wallets.adjustBalance(cash.id, 200000, at('2026-11-06'), id());
  await session.wallets.correctOpening(yen.id, 1500, id());
  return ctx;
}
