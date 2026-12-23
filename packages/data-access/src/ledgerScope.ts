// EP-037: what one ledger command reads, so a save does not load the whole ledger.
import type {
  Asset,
  Debt,
  DebtSettlement,
  Holding,
  HoldingTrade,
  LedgerCommand,
  LedgerEntry,
  Movement,
  Refund,
  Transaction,
  TransactionGroup,
  Transfer,
  Uuid,
} from '@expense-planner/contracts';
import { balanceFromDayTotals, emptyLedger, type LedgerState } from '@expense-planner/domain';
import { readAll, type Page, type StoreTx } from './store.ts';

/** The records a command may read, by id. `refundsOf` also loads active-refund candidates. */
interface Scope {
  transactions: Uuid[];
  transfers: Uuid[];
  movements: Uuid[];
  refunds: Uuid[];
  /** Expenses whose refunds the command checks. */
  refundsOf: Uuid[];
  /** Records whose entries the command may reverse or read. */
  entriesOf: Uuid[];
  /** Debts the command reads, with all their payments (EP-016). */
  debts: Uuid[];
  /** Payments the command reads by id. */
  settlements: Uuid[];
  /** EP-017: purchases the command reads, with all their payments. */
  groups: Uuid[];
  /** EP-042: assets the command reads. */
  assets: Uuid[];
  /** EP-043: holdings the command reads, with every trade of each. */
  holdings: Uuid[];
  /** EP-043: a new holding is checked against every holding of the owner (ADR-031). */
  allHoldings: boolean;
}

const emptyScope = (): Scope => ({
  transactions: [],
  transfers: [],
  movements: [],
  refunds: [],
  refundsOf: [],
  entriesOf: [],
  debts: [],
  settlements: [],
  groups: [],
  assets: [],
  holdings: [],
  allHoldings: false,
});

/** The posted fee of a transfer: it always carries the transfer's date (ADR-003). */
async function feeOfTransfer(
  tx: StoreTx,
  ownerId: Uuid,
  transfer: Transfer,
): Promise<Transaction | null> {
  let after: string | null = null;
  do {
    const page: Page<Transaction> = await tx.listByOccurred('transactions', {
      ownerId,
      fromAt: transfer.occurredAt,
      toAt: transfer.occurredAt,
      after,
      limit: 50,
    });
    const fee = page.items.find((t) => t.transferId === transfer.id && t.status === 'posted');
    if (fee) return fee;
    after = page.next;
  } while (after !== null);
  return null;
}

/**
 * Every record `applyLedgerCommand` reads for this command. The switch is exhaustive, so a new
 * command does not compile until it states its scope. Comparison mode in `LedgerStore` runs each
 * commit against the full ledger too, and the test suites turn it on.
 */
async function scopeOf(tx: StoreTx, ownerId: Uuid, command: LedgerCommand): Promise<Scope> {
  const scope = emptyScope();
  const ownedGet = async <
    N extends 'transactions' | 'transfers' | 'refunds' | 'debts' | 'debt_settlements' | 'assets',
  >(
    table: N,
    id: Uuid,
  ) => {
    const record = await tx.get(table, id);
    return record && record.ownerId === ownerId ? record : null;
  };
  const addTransfer = async (transferId: Uuid, feeId: Uuid | null) => {
    scope.transfers.push(transferId);
    scope.entriesOf.push(transferId);
    if (feeId !== null) scope.transactions.push(feeId);
    const transfer = await ownedGet('transfers', transferId);
    const fee = transfer && (await feeOfTransfer(tx, ownerId, transfer));
    if (!fee) return;
    scope.transactions.push(fee.id);
    scope.entriesOf.push(fee.id);
    scope.refundsOf.push(fee.id);
  };
  // EP-038: a debt with every charge's expense and its entries, which its commands may reverse.
  const addDebtWithCharges = async (debtId: Uuid) => {
    scope.debts.push(debtId);
    const debt = await ownedGet('debts', debtId);
    for (const charge of debt?.charges ?? []) {
      scope.transactions.push(charge.transactionId);
      scope.entriesOf.push(charge.transactionId);
      // ADR-048: a charge paid now that was refunded cannot be voided.
      scope.refundsOf.push(charge.transactionId);
    }
  };
  // EP-038: a transaction tied to a debt brings the debt (and for a purchase, its charges).
  const addTransactionDebt = async (transactionId: Uuid) => {
    const t = await ownedGet('transactions', transactionId);
    const debtId = t?.financedByDebtId ?? t?.debtCharge?.debtId;
    if (debtId !== undefined) await addDebtWithCharges(debtId);
  };
  // EP-042: an asset with its live cash movements and their entries, which its commands reverse.
  const addAsset = async (assetId: Uuid) => {
    scope.assets.push(assetId);
    const asset = await ownedGet('assets', assetId);
    const partSaleMovements = (asset?.partSales ?? [])
      .filter((sale) => sale.undoneAt === null)
      .map((sale) => sale.movementId);
    for (const id of [asset?.movementId, asset?.disposal?.movementId, ...partSaleMovements]) {
      if (id == null) continue;
      scope.movements.push(id);
      scope.entriesOf.push(id);
    }
  };
  const addOriginal = (id: Uuid | null) => {
    if (id === null) return;
    scope.transactions.push(id);
    scope.refundsOf.push(id);
  };
  switch (command.type) {
    case 'group.record':
      scope.groups.push(command.payload.groupId);
      for (const p of command.payload.payments) scope.transactions.push(p.transactionId);
      return scope;
    case 'group.annotate':
      scope.groups.push(command.payload.groupId);
      return scope;
    case 'group.void':
      scope.groups.push(command.payload.groupId);
      return scope;
    case 'wallet.postOpening':
    case 'wallet.correctOpening':
      // A wallet's OPENING and ADJUSTMENT entries have the wallet as their source.
      scope.entriesOf.push(command.payload.walletId);
      return scope;
    case 'wallet.adjustBalance':
      return scope;
    case 'transaction.record':
      scope.transactions.push(command.payload.transactionId);
      return scope;
    case 'transaction.annotate':
      scope.transactions.push(command.payload.transactionId);
      // ADR-050: split lines may not leave a return above what its line received.
      scope.refundsOf.push(command.payload.transactionId);
      await addTransactionDebt(command.payload.transactionId);
      return scope;
    case 'transaction.revise':
    case 'transaction.void':
      scope.transactions.push(command.payload.transactionId);
      scope.entriesOf.push(command.payload.transactionId);
      scope.refundsOf.push(command.payload.transactionId);
      await addTransactionDebt(command.payload.transactionId);
      return scope;
    case 'transfer.record':
      scope.transfers.push(command.payload.transferId);
      if (command.payload.fee) scope.transactions.push(command.payload.fee.transactionId);
      return scope;
    case 'transfer.annotate':
      scope.transfers.push(command.payload.transferId);
      return scope;
    case 'transfer.revise':
      await addTransfer(command.payload.transferId, command.payload.fee?.transactionId ?? null);
      return scope;
    case 'transfer.void':
    case 'transfer.voidWithFeeRefunds':
      await addTransfer(command.payload.transferId, null);
      return scope;
    case 'movement.record':
      scope.movements.push(command.payload.movementId);
      return scope;
    case 'movement.revise':
    case 'movement.void':
      scope.movements.push(command.payload.movementId);
      scope.entriesOf.push(command.payload.movementId);
      return scope;
    case 'refund.record':
      scope.refunds.push(command.payload.refundId);
      addOriginal(command.payload.originalTransactionId);
      return scope;
    case 'refund.revise':
    case 'refund.void': {
      scope.refunds.push(command.payload.refundId);
      scope.entriesOf.push(command.payload.refundId);
      const refund = await ownedGet('refunds', command.payload.refundId);
      addOriginal(refund?.originalTransactionId ?? null);
      // ADR-048: voiding a refund off what is owed updates its debt.
      if (refund?.againstDebtId !== undefined) scope.debts.push(refund.againstDebtId);
      return scope;
    }
    case 'refund.annotate':
      scope.refunds.push(command.payload.refundId);
      return scope;
    case 'refund.link':
      scope.refunds.push(command.payload.refundId);
      addOriginal(command.payload.originalTransactionId);
      return scope;
    case 'debt.open':
      scope.debts.push(command.payload.debtId);
      if (command.payload.cash) scope.movements.push(command.payload.cash.movementId);
      return scope;
    case 'debt.annotate':
    case 'debt.writeOff':
    case 'debt.reopen':
      scope.debts.push(command.payload.debtId);
      return scope;
    case 'debt.revise':
    case 'debt.void': {
      await addDebtWithCharges(command.payload.debtId);
      if ('cash' in command.payload && command.payload.cash) {
        scope.movements.push(command.payload.cash.movementId);
      }
      const debt = await ownedGet('debts', command.payload.debtId);
      if (debt?.movementId) {
        scope.movements.push(debt.movementId);
        scope.entriesOf.push(debt.movementId);
      }
      return scope;
    }
    case 'debt.settle': {
      const { payload } = command;
      scope.debts.push(payload.debtId);
      scope.settlements.push(payload.settlementId);
      if (payload.movementId !== null) scope.movements.push(payload.movementId);
      if (payload.interest) scope.transactions.push(payload.interest.transactionId);
      if (payload.charge) scope.transactions.push(payload.charge.transactionId);
      if (payload.excess) {
        scope.debts.push(payload.excess.debtId);
        scope.movements.push(payload.excess.movementId);
      }
      return scope;
    }
    case 'debt.voidSettlement': {
      scope.settlements.push(command.payload.settlementId);
      const settlement = await ownedGet('debt_settlements', command.payload.settlementId);
      if (settlement) {
        scope.debts.push(settlement.debtId);
        if (settlement.movementId !== null) {
          scope.movements.push(settlement.movementId);
          scope.entriesOf.push(settlement.movementId);
        }
        if (settlement.interestTransactionId !== null) {
          scope.transactions.push(settlement.interestTransactionId);
          scope.entriesOf.push(settlement.interestTransactionId);
          // ADR-048 (D4): a payment whose interest was refunded cannot be voided.
          scope.refundsOf.push(settlement.interestTransactionId);
        }
        if (settlement.chargeTransactionId !== undefined) {
          scope.transactions.push(settlement.chargeTransactionId);
          scope.entriesOf.push(settlement.chargeTransactionId);
        }
      }
      return scope;
    }
    case 'financedPurchase.create': {
      const { payload } = command;
      scope.transactions.push(payload.transactionId);
      scope.debts.push(payload.debtId);
      for (const charge of payload.charges) scope.transactions.push(charge.transactionId);
      if (payload.downPayment) {
        scope.settlements.push(payload.downPayment.settlementId);
        scope.movements.push(payload.downPayment.movementId);
      }
      return scope;
    }
    case 'financedPurchase.correct':
      scope.transactions.push(command.payload.transactionId);
      scope.entriesOf.push(command.payload.transactionId);
      // ADR-048: never below what was refunded.
      scope.refundsOf.push(command.payload.transactionId);
      await addTransactionDebt(command.payload.transactionId);
      return scope;
    case 'financedPurchase.return': {
      const { payload } = command;
      scope.transactions.push(payload.transactionId);
      scope.refundsOf.push(payload.transactionId);
      if (payload.wallet) scope.refunds.push(payload.wallet.refundId);
      if (payload.debt) scope.refunds.push(payload.debt.refundId);
      await addTransactionDebt(payload.transactionId);
      return scope;
    }
    case 'debt.returnCharge':
      scope.debts.push(command.payload.debtId);
      scope.refunds.push(command.payload.refundId);
      return scope;
    case 'income.return': {
      // ADR-050: the income with its returns, and a payment's income with its payment (P2).
      scope.refunds.push(command.payload.refundId);
      addOriginal(command.payload.transactionId);
      const income = await ownedGet('transactions', command.payload.transactionId);
      if (income?.settlementId !== undefined) scope.settlements.push(income.settlementId);
      return scope;
    }
    case 'debt.forgive':
    case 'debt.cancelForgiveness':
    case 'debt.addLentCharge':
    case 'debt.correctLentCharge':
    case 'debt.waiveLentCharge':
    case 'debt.voidLentCharge':
      scope.debts.push(command.payload.debtId);
      return scope;
    case 'debt.addCharge':
      scope.debts.push(command.payload.debtId);
      scope.transactions.push(command.payload.charge.transactionId);
      return scope;
    case 'debt.voidCharge':
    case 'debt.rebateCharge':
      await addDebtWithCharges(command.payload.debtId);
      return scope;
    case 'debt.settleEarly': {
      const { payload } = command;
      await addDebtWithCharges(payload.debtId);
      scope.settlements.push(payload.settlementId);
      scope.movements.push(payload.movementId);
      if (payload.interest) scope.transactions.push(payload.interest.transactionId);
      return scope;
    }
    case 'asset.acquire':
      scope.assets.push(command.payload.assetId);
      if (command.payload.cash) scope.movements.push(command.payload.cash.movementId);
      return scope;
    case 'asset.acquireFinanced': {
      // EP-117 (ADR-054): the asset, its debt, the down payment and any charges.
      const { payload } = command;
      scope.assets.push(payload.assetId);
      scope.debts.push(payload.debtId);
      if (payload.downPayment) scope.movements.push(payload.downPayment.movementId);
      for (const charge of payload.charges) scope.transactions.push(charge.transactionId);
      return scope;
    }
    case 'asset.correctFinanced': {
      await addAsset(command.payload.assetId);
      const asset = await ownedGet('assets', command.payload.assetId);
      if (asset?.financing) await addDebtWithCharges(asset.financing.debtId);
      return scope;
    }
    case 'asset.revise':
      await addAsset(command.payload.assetId);
      if (command.payload.cash) scope.movements.push(command.payload.cash.movementId);
      return scope;
    case 'asset.dispose':
      await addAsset(command.payload.assetId);
      if (command.payload.sale) scope.movements.push(command.payload.sale.movementId);
      return scope;
    case 'asset.sellAll':
      await addAsset(command.payload.assetId);
      scope.movements.push(command.payload.sale.movementId);
      return scope;
    case 'asset.setDetails':
      await addAsset(command.payload.assetId);
      return scope;
    case 'asset.sellPart':
      await addAsset(command.payload.assetId);
      scope.movements.push(command.payload.sale.movementId);
      return scope;
    case 'asset.void': {
      await addAsset(command.payload.assetId);
      // EP-117: a financed asset is voided with its debt and charges, once no payment is active.
      const asset = await ownedGet('assets', command.payload.assetId);
      if (asset?.financing) await addDebtWithCharges(asset.financing.debtId);
      return scope;
    }
    case 'asset.undoPartSale':
    case 'asset.annotate':
    case 'asset.reopen':
      await addAsset(command.payload.assetId);
      return scope;
    case 'holding.buy':
      scope.holdings.push(command.payload.holdingId);
      scope.movements.push(command.payload.cash.movementId);
      if (command.payload.holding !== null) scope.allHoldings = true;
      return scope;
    case 'holding.sell':
      scope.holdings.push(command.payload.holdingId);
      scope.movements.push(command.payload.cash.movementId);
      return scope;
    case 'holding.voidTrade': {
      scope.holdings.push(command.payload.holdingId);
      const trade = await tx.get('holding_trades', command.payload.tradeId);
      if (trade && trade.ownerId === ownerId) {
        scope.movements.push(trade.movementId);
        scope.entriesOf.push(trade.movementId);
      }
      return scope;
    }
    case 'holding.annotate':
    case 'holding.void':
      scope.holdings.push(command.payload.holdingId);
      return scope;
  }
}

/** A state holding only what `command` reads, with wallet balances from the daily totals. */
export async function loadScopedState(
  tx: StoreTx,
  ownerId: Uuid,
  command: LedgerCommand,
  readTotals: (tx: StoreTx, ownerId: Uuid) => ReturnType<StoreTx['listWalletDayTotals']>,
): Promise<LedgerState> {
  const scope = await scopeOf(tx, ownerId, command);
  // EP-017: a purchase comes with every payment, its entries and its refunds, which annotating or
  // voiding the purchase reads.
  const transactionGroups = new Map<Uuid, TransactionGroup>();
  for (const groupId of new Set(scope.groups)) {
    const group = await tx.get('transaction_groups', groupId);
    if (group && group.ownerId === ownerId) transactionGroups.set(group.id, group);
    for (const payment of await tx.listGroupPayments({ ownerId, subjectId: groupId })) {
      scope.transactions.push(payment.id);
      scope.entriesOf.push(payment.id);
      scope.refundsOf.push(payment.id);
    }
  }
  const load = async <R extends { id: Uuid; ownerId: Uuid }>(
    ids: readonly Uuid[],
    get: (id: Uuid) => Promise<R | null>,
  ): Promise<Map<Uuid, R>> => {
    const found = new Map<Uuid, R>();
    for (const id of new Set(ids)) {
      const record = await get(id);
      if (record && record.ownerId === ownerId) found.set(id, record);
    }
    return found;
  };

  const wallets = await readAll(tx, 'wallets', ownerId);
  const totals = await readTotals(tx, ownerId);
  const refunds = await load<Refund>(scope.refunds, (id) => tx.get('refunds', id));
  const entriesOf = [...scope.entriesOf];
  for (const originalTransactionId of new Set(scope.refundsOf)) {
    for (const refund of await tx.listRefundsFor({ ownerId, originalTransactionId })) {
      refunds.set(refund.id, refund);
      // Voiding a transfer with its fee's refunds reverses those refunds too.
      if (command.type === 'transfer.voidWithFeeRefunds') entriesOf.push(refund.id);
    }
  }
  const entries: LedgerEntry[] = [];
  for (const sourceId of new Set(entriesOf)) {
    let after: string | null = null;
    do {
      const page: Page<LedgerEntry> = await tx.listEntries({
        ownerId,
        sourceId,
        after,
        limit: 500,
      });
      entries.push(...page.items);
      after = page.next;
    } while (after !== null);
  }
  const debts = await load<Debt>(scope.debts, (id) => tx.get('debts', id));
  const debtSettlements = await load<DebtSettlement>(scope.settlements, (id) =>
    tx.get('debt_settlements', id),
  );
  for (const debtId of debts.keys()) {
    for (const s of await tx.listSettlementsFor({ ownerId, debtId })) debtSettlements.set(s.id, s);
  }
  // ADR-049 (EP-113): a debt with charges on money lent comes with its income returns, so a
  // command never leaves one above what its payment paid of the charge (P2).
  for (const debt of debts.values()) {
    if ((debt.lentCharges?.length ?? 0) === 0) continue;
    for (const r of await tx.listRefundsFor({ ownerId, againstDebtId: debt.id })) {
      if (r.returnsIncome === true) refunds.set(r.id, r);
    }
  }
  // EP-043: a holding comes with every trade, voided ones included, so a sale or a void is checked
  // against all of them in trade order (ADR-031).
  const holdings = new Map<Uuid, Holding>();
  const holdingTrades = new Map<Uuid, HoldingTrade>();
  if (scope.holdings.length > 0) {
    const wanted = new Set(scope.holdings);
    for (const h of await readAll(tx, 'holdings', ownerId)) {
      if (scope.allHoldings || wanted.has(h.id)) holdings.set(h.id, h);
    }
    for (const t of await readAll(tx, 'holding_trades', ownerId)) {
      if (wanted.has(t.holdingId)) holdingTrades.set(t.id, t);
    }
  }
  return {
    ...emptyLedger(wallets),
    holdings,
    holdingTrades,
    transactionGroups,
    assets: await load<Asset>(scope.assets, (id) => tx.get('assets', id)),
    debts,
    debtSettlements,
    transactions: await load<Transaction>(scope.transactions, (id) => tx.get('transactions', id)),
    transfers: await load<Transfer>(scope.transfers, (id) => tx.get('transfers', id)),
    movements: await load<Movement>(scope.movements, (id) => tx.get('movements', id)),
    refunds,
    entries,
    walletBalances: new Map(wallets.map((w) => [w.id, balanceFromDayTotals(totals, w.id)])),
  };
}
