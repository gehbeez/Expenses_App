// EP-021: pure checks for sync. The server uses them on history uploaded at linking (D2), and
// devices use the field merge on settings records (D5, ADR-007). No I/O.
import type {
  Asset,
  Debt,
  LedgerCommand,
  LedgerEntry,
  Movement,
  Refund,
  Transaction,
  Transfer,
  Uuid,
  Wallet,
} from '@expense-planner/contracts';
import { activeEntries } from './ledger/balance.ts';
import { applyLedgerCommand } from './ledger/apply.ts';
import { fingerprint } from './ledger/fingerprint.ts';
import { emptyLedger } from './ledger/state.ts';
import type { IdGenerator } from './ports.ts';

export type BaselineRecord =
  | { table: 'transactions'; record: Transaction }
  | { table: 'transfers'; record: Transfer }
  | { table: 'movements'; record: Movement }
  | { table: 'refunds'; record: Refund };

export interface BaselineContext {
  wallets: ReadonlyMap<Uuid, Wallet>;
  /** Expenses that linked refunds point at. */
  transactions: ReadonlyMap<Uuid, Transaction>;
  /** Debts that debt movements name (EP-100): in the same upload or already in the account. */
  debts?: ReadonlyMap<Uuid, Pick<Debt, 'id' | 'currency'>>;
  /** EP-042: assets that asset movements name, in the same upload or already in the account. */
  assets?: ReadonlyMap<Uuid, Pick<Asset, 'id' | 'currency'>>;
  /** EP-043: holdings that holding movements name, in the same upload or the account. */
  holdings?: ReadonlySet<Uuid>;
}

/** Placeholder ids for a replay whose entry ids are not compared. */
function placeholderIds(): IdGenerator {
  let n = 0;
  return {
    newId: () => {
      n += 1;
      return `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
    },
  };
}

/** What an entry does, without its id, its creation time or the record that wrote it. */
function effectOf(e: LedgerEntry): string {
  return fingerprint([
    e.walletId,
    e.deltaMinor,
    e.currency,
    e.entryType,
    e.sourceType,
    e.affectsBalance,
    e.inReports,
    e.occurredAt,
    e.occurredTz,
    e.occurredLocalDate,
    e.adjustmentKind ?? null,
  ]);
}

function sameEffects(a: readonly LedgerEntry[], b: readonly LedgerEntry[]): boolean {
  const x = a.map(effectOf).sort();
  const y = b.map(effectOf).sort();
  return x.length === y.length && x.every((v, i) => v === y[i]);
}

/**
 * Every REVERSAL cancels exactly one earlier entry of the same record, with the opposite amount
 * and the same wallet and flags. Returns a reason, or null when the chain is well formed.
 */
function reversalProblem(entries: readonly LedgerEntry[]): string | null {
  const byId = new Map(entries.map((e) => [e.id, e]));
  const reversed = new Set<Uuid>();
  for (const e of entries) {
    if (e.entryType !== 'REVERSAL') continue;
    const target = e.reversesEntryId === null ? undefined : byId.get(e.reversesEntryId);
    if (!target || target.entryType === 'REVERSAL')
      return `reversal ${e.id} has no entry to cancel`;
    if (reversed.has(target.id)) return `entry ${target.id} is reversed twice`;
    reversed.add(target.id);
    if (
      target.walletId !== e.walletId ||
      target.deltaMinor !== -e.deltaMinor ||
      target.affectsBalance !== e.affectsBalance ||
      target.inReports !== e.inReports
    ) {
      return `reversal ${e.id} does not mirror entry ${target.id}`;
    }
  }
  return null;
}

/** The record command that would post this record's current values. */
function commandFor(item: BaselineRecord): LedgerCommand {
  const r = item.record;
  const envelope = {
    idempotencyKey: r.id,
    actorId: r.ownerId,
    deviceId: r.deviceId,
    issuedAt: r.createdAt,
  };
  const when = {
    occurredAt: r.occurredAt,
    occurredTz: r.occurredTz,
    occurredLocalDate: r.occurredLocalDate,
  };
  switch (item.table) {
    case 'transactions': {
      const t = item.record;
      return {
        ...envelope,
        type: 'transaction.record',
        payload: {
          transactionId: t.id,
          kind: t.kind,
          walletId: t.walletId,
          categoryId: t.categoryId,
          amountMinor: t.amountMinor,
          ...(t.allocations === undefined ? {} : { allocations: t.allocations }),
          note: t.note,
          priority: t.priority,
          affectsBalance: t.affectsBalance,
          inReports: t.inReports,
          ...when,
        },
      };
    }
    case 'transfers': {
      const t = item.record;
      return {
        ...envelope,
        type: 'transfer.record',
        payload: {
          transferId: t.id,
          sourceWalletId: t.sourceWalletId,
          destinationWalletId: t.destinationWalletId,
          sourceAmountMinor: t.sourceAmountMinor,
          destinationAmountMinor: t.destinationAmountMinor,
          rate: t.rate,
          note: t.note,
          // The fee is its own transaction record, checked on its own.
          fee: null,
          ...when,
        },
      };
    }
    case 'movements': {
      const m = item.record;
      return {
        ...envelope,
        type: 'movement.record',
        payload: {
          movementId: m.id,
          walletId: m.walletId,
          purpose: m.purpose,
          amountMinor: m.amountMinor,
          // EP-100: `movement.record` refuses a debt's movement, which only the debt's own
          // commands post (EP-016). The subject does not change the entry posted, so a debt's
          // movement is replayed without it; checkBaselineRecord checks the debt itself.
          // EP-042: likewise an asset's, which only the asset commands post.
          // EP-043: and a holding's, which only the holding commands post.
          subject:
            m.subject?.type === 'debt' ||
            m.subject?.type === 'asset' ||
            m.subject?.type === 'holding'
              ? null
              : m.subject,
          note: m.note,
          ...when,
        },
      };
    }
    case 'refunds': {
      const f = item.record;
      if (f.returnsIncome === true && f.originalTransactionId !== null) {
        return {
          ...envelope,
          type: 'income.return',
          payload: {
            refundId: f.id,
            transactionId: f.originalTransactionId,
            walletId: f.walletId,
            amountMinor: f.amountMinor,
            appliedAmountMinor: f.appliedCurrency === f.currency ? null : f.appliedAmountMinor,
            rate: f.rate,
            rateDate: f.rateDate,
            lines: f.returnLines ?? null,
            note: f.note,
            ...when,
          },
        };
      }
      return {
        ...envelope,
        type: 'refund.record',
        payload: {
          refundId: f.id,
          walletId: f.walletId,
          amountMinor: f.amountMinor,
          originalTransactionId: f.originalTransactionId,
          categoryId: f.originalTransactionId === null ? f.categoryId : null,
          appliedAmountMinor: f.appliedCurrency === f.currency ? null : f.appliedAmountMinor,
          rate: f.rate,
          rateDate: f.rateDate,
          note: f.note,
          ...when,
        },
      };
    }
  }
}

/**
 * Checks one uploaded financial record against its uploaded entries (EP-021, D2), for history
 * that has no stored command. The entries must all belong to the record and form a well-made
 * chain; a voided record must have no active entry; a posted one's active entries must have
 * exactly the effect of posting its current values with the ledger engine, into wallets that
 * are open (a record may predate its wallet's archive). Returns a reason, or null.
 */
export function checkBaselineRecord(
  item: BaselineRecord,
  entries: readonly LedgerEntry[],
  context: BaselineContext,
): string | null {
  const r = item.record;
  for (const e of entries) {
    if (e.sourceId !== r.id || e.ownerId !== r.ownerId) return `entry ${e.id} is not ${r.id}'s`;
  }
  const chain = reversalProblem(entries);
  if (chain !== null) return chain;
  const active = activeEntries(entries, r.id);
  if (r.status === 'void') return active.length === 0 ? null : `void ${r.id} has active entries`;
  if (item.table === 'movements' && item.record.subject?.type === 'debt') {
    const debt = context.debts?.get(item.record.subject.id);
    if (!debt) return `movement ${r.id}: its debt is missing`;
    // Batch 6 D7: a debt moves cash only in its own currency.
    if (debt.currency !== item.record.currency)
      return `movement ${r.id}: not in its debt's currency`;
  }
  if (item.table === 'movements' && item.record.subject?.type === 'asset') {
    const asset = context.assets?.get(item.record.subject.id);
    if (!asset) return `movement ${r.id}: its asset is missing`;
    // A2: an asset moves cash only in its own currency.
    if (asset.currency !== item.record.currency)
      return `movement ${r.id}: not in its asset's currency`;
  }
  if (item.table === 'movements' && item.record.subject?.type === 'holding') {
    if (!context.holdings?.has(item.record.subject.id)) {
      return `movement ${r.id}: its holding is missing`;
    }
  }

  // ADR-049 (EP-113): an income return posts through `debt.returnCharge`, whose limits read the
  // debt's payments; as for other debt records, those derived figures are not rechecked here.
  // Its one active entry must be the cash it took out of its wallet, in its debt's currency.
  if (
    item.table === 'refunds' &&
    item.record.returnsIncome === true &&
    item.record.originalTransactionId === null
  ) {
    const refund = item.record;
    const debt =
      refund.againstDebtId === undefined ? undefined : context.debts?.get(refund.againstDebtId);
    if (!debt) return `refund ${r.id}: its debt is missing`;
    if (debt.currency !== refund.currency) return `refund ${r.id}: not in its debt's currency`;
    const wallet = context.wallets.get(refund.walletId);
    if (!wallet || wallet.currency !== refund.currency) return `refund ${r.id}: wallet mismatch`;
    const [entry, ...more] = active;
    const fits =
      entry !== undefined &&
      more.length === 0 &&
      entry.entryType === 'INCOME_RETURN' &&
      entry.walletId === refund.walletId &&
      entry.currency === refund.currency &&
      entry.deltaMinor === -refund.amountMinor &&
      entry.affectsBalance &&
      entry.inReports &&
      entry.occurredLocalDate === refund.occurredLocalDate;
    return fits ? null : `${r.id}: entries do not match its values`;
  }

  const open = new Map(
    [...context.wallets].map(([id, w]) => [id, { ...w, archivedAt: null, deletedAt: null }]),
  );
  const transactions = new Map<Uuid, Transaction>();
  if (item.table === 'refunds' && item.record.originalTransactionId !== null) {
    const refund = item.record;
    const original = context.transactions.get(refund.originalTransactionId!);
    if (!original) return `refund ${r.id}: its expense is missing`;
    if (refund.returnsIncome === true) {
      // ADR-050: a return of income. Whether it returns a payment's charge income (P2) was
      // checked when it was made; the payment is not part of this upload's context.
      if (refund.againstDebtId !== undefined)
        return `refund ${r.id}: a return of income names a debt`;
      const plain: Transaction = { ...original };
      delete plain.settlementId;
      transactions.set(original.id, plain);
    } else if (
      refund.againstDebtId !== undefined &&
      original.financedByDebtId !== refund.againstDebtId
    ) {
      return `refund ${r.id}: not off its purchase's debt`;
    }
    if (original.financedByDebtId !== undefined && original.debtCharge === undefined) {
      // ADR-048: a refund of a financed purchase came from a Return, which `refund.record` refuses.
      // Its one entry is the same as a plain refund's of an expense whose flags it takes: cash
      // counts in the wallet's balance; a part off what is owed sits in the purchase's wallet with
      // no balance effect. Both always count in reports.
      if (refund.againstDebtId !== undefined && refund.walletId !== original.walletId) {
        return `refund ${r.id}: off what is owed, but not in the purchase's wallet`;
      }
      const plain: Transaction = { ...original };
      delete plain.financedByDebtId;
      transactions.set(original.id, {
        ...plain,
        affectsBalance: refund.againstDebtId === undefined,
        inReports: true,
      });
    } else {
      if (refund.againstDebtId !== undefined) return `refund ${r.id}: its expense is not financed`;
      transactions.set(original.id, original);
    }
  }
  const replay = applyLedgerCommand(
    { ...emptyLedger(open.values()), transactions },
    commandFor(item),
    placeholderIds(),
  );
  if (!replay.outcome.ok) return `${r.id} cannot be posted: ${replay.outcome.message}`;
  const expected = replay.outcome.entries.filter((e) => e.sourceId === r.id);
  return sameEffects(active, expected) ? null : `${r.id}: entries do not match its values`;
}

/**
 * A wallet's own entries (OPENING, ADJUSTMENT and their reversals) uploaded at linking: they must
 * belong to the wallet and form a well-made chain. Their amounts are the user's to choose.
 */
export function checkBaselineWalletEntries(
  wallet: Wallet,
  entries: readonly LedgerEntry[],
): string | null {
  for (const e of entries) {
    if (
      e.sourceType !== 'wallet' ||
      e.sourceId !== wallet.id ||
      e.walletId !== wallet.id ||
      e.ownerId !== wallet.ownerId ||
      !['OPENING', 'ADJUSTMENT', 'REVERSAL'].includes(e.entryType)
    ) {
      return `entry ${e.id} is not wallet ${wallet.id}'s`;
    }
  }
  return reversalProblem(entries);
}

/** Fields a merge never compares: they change with every write. */
const SYSTEM_FIELDS = new Set(['version', 'updatedAt', 'deviceId']);

export type FieldMerge =
  { ok: true; merged: Record<string, unknown> } | { ok: false; fields: string[] };

/**
 * Three-way field merge of a settings record (ADR-007, D5): a field one side changed takes that
 * side's value; a field both changed to different values is a clash, and nothing is merged.
 * `merged` keeps the server's system fields; the caller sets the new version.
 */
export function mergeFields(
  base: Record<string, unknown>,
  local: Record<string, unknown>,
  server: Record<string, unknown>,
  /** Settles a clash instead of failing: which side's value the field takes (Batch 8, D5). */
  onClash?: (field: string) => 'local' | 'server',
): FieldMerge {
  const merged: Record<string, unknown> = { ...server };
  const clashes: string[] = [];
  const fields = new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(server)]);
  for (const field of fields) {
    if (SYSTEM_FIELDS.has(field)) continue;
    const b = fingerprint(base[field] ?? null);
    const l = fingerprint(local[field] ?? null);
    const s = fingerprint(server[field] ?? null);
    if (l === b || l === s) continue;
    if (s === b) {
      if (local[field] === undefined) delete merged[field];
      else merged[field] = local[field];
      continue;
    }
    if (onClash?.(field) === 'local') {
      if (local[field] === undefined) delete merged[field];
      else merged[field] = local[field];
      continue;
    }
    if (onClash) continue;
    clashes.push(field);
  }
  return clashes.length > 0 ? { ok: false, fields: clashes.sort() } : { ok: true, merged };
}
