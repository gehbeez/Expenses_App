// EP-022: review and resolution of changes the server refused (ADR-007, ADR-020). The sync
// engine sets a refused change aside: its records show the synced copy and its entries are held
// out (D1, D2). Here the device classifies each one, merges the cases that need no question
// (D5, D6), and applies the user's choice (D4, D8) through the normal commands, so a resolution
// syncs like any other change and keeps both originals in the audit trail.
import {
  knownFieldsOf,
  HELD_IDS_META,
  parseHeldIds,
  isFinancialTable,
  type ConflictGroup,
  type ConflictReason,
  type ConflictRecord,
  type Movement,
  type Refund,
  type Asset,
  type Debt,
  type SyncTable,
  type Transaction,
  type Transfer,
  type Uuid,
} from '@expense-planner/contracts';
import {
  REFUND_FIELD_CLASSES,
  TRANSACTION_FIELD_CLASSES,
  TRANSFER_FIELD_CLASSES,
  fingerprint,
  type FieldClass,
} from '@expense-planner/domain';
import { ALL_ENTITIES } from './backup.ts';
import type { AppDeps, OpenProfile } from './onboarding.ts';
import { removePhotosOf } from './photos.ts';

export type ConflictProblem =
  /** The synced copy is voided, so this device's version can only be added as a new record. */
  | 'syncedVoided'
  /** The change cannot be applied again as it is (a refund's link, or a refused new record). */
  | 'notAvailable'
  | 'notFound';

export class ConflictError extends Error {
  constructor(
    readonly problem: ConflictProblem,
    message: string,
  ) {
    super(message);
    this.name = 'ConflictError';
  }
}

/** What differs between the synced copy and this device's version (ADR-020 field classes). */
export type ConflictKind =
  /** Amounts, wallets, dates, flags or a void: balances use the synced copy until resolved. */
  | 'ledger'
  /** The category: reports use the synced one; balances are unaffected (ADR-020). */
  | 'category'
  /** Note or priority, changed on both sides (D6). */
  | 'metadata'
  /** A wallet, category, budget or other settings record (ADR-007). */
  | 'settings'
  /** A new record the server refused (D8): it counts nowhere. */
  | 'created';

export interface ConflictField {
  field: string;
  fieldClass: FieldClass;
  synced: unknown;
  mine: unknown;
}

export interface ConflictRecordView {
  table: SyncTable;
  id: Uuid;
  /** The copy this device now shows; null when it was never synced. */
  synced: Record<string, unknown> | null;
  mine: Record<string, unknown>;
  fields: ConflictField[];
}

export interface ConflictView {
  key: string;
  reason: ConflictReason;
  code: string;
  kind: ConflictKind;
  /** The record the change is about: the first one it wrote. */
  primary: ConflictRecordView;
  records: ConflictRecordView[];
  /** "Use my version" is offered (D4); otherwise only "Keep" or "Discard". */
  canUseMine: boolean;
  /** The synced copy is voided: S04 can add this device's version as a new record (D4). */
  syncedVoided: boolean;
  setAsideAt: string;
}

export type ConflictChoice = 'keepSynced' | 'useMine';

const SYSTEM = new Set([
  'id',
  'ownerId',
  'createdAt',
  'updatedAt',
  'schemaVersion',
  'version',
  'deviceId',
]);

const MOVEMENT_METADATA = new Set(['note']);
/** EP-016: who, when it is due and the note change nothing in the ledger (`debt.annotate`). */
const DEBT_METADATA = new Set([
  'personId',
  'counterpartyName',
  'dueDate',
  // EP-033: a reminder posts nothing (ADR-043).
  'reminderDaysBefore',
  // EP-038 (Q3): a reminder choice, metadata like the reminder days.
  'overdueReminder',
  'note',
]);

/** EP-038 debt fields that only the debt's own commands change. */
const EP038_DEBT_FIELDS: ReadonlySet<string> = new Set([
  'sourceTransactionId',
  // EP-117 (ADR-054): the asset a debt financed.
  'sourceAssetId',
  'downPaymentSettlementId',
  'charges',
  'principalCorrections',
  'pastWriteOffs',
  // ADR-048: refunds off what is owed, forgiveness and charges on money lent.
  'refunds',
  'forgiveness',
  'lentCharges',
]);

/** EP-042: what an asset holds without moving money (`asset.annotate`, ADR-020). */
const ASSET_METADATA: ReadonlySet<string> = new Set([
  'name',
  'kind',
  'valueMinor',
  'ownershipBasisPoints',
  'note',
]);

function classOf(table: SyncTable, field: string): FieldClass {
  if (field === 'status') return 'ledger';
  const classes: Record<string, FieldClass> | null =
    table === 'transactions'
      ? TRANSACTION_FIELD_CLASSES
      : table === 'transfers'
        ? TRANSFER_FIELD_CLASSES
        : table === 'refunds'
          ? REFUND_FIELD_CLASSES
          : null;
  if (classes) return classes[field] ?? 'ledger';
  if (table === 'movements') return MOVEMENT_METADATA.has(field) ? 'metadata' : 'ledger';
  if (table === 'debts') return DEBT_METADATA.has(field) ? 'metadata' : 'ledger';
  if (table === 'assets') return ASSET_METADATA.has(field) ? 'metadata' : 'ledger';
  if (table === 'debt_settlements') return MOVEMENT_METADATA.has(field) ? 'metadata' : 'ledger';
  return 'metadata';
}

/** Fields whose values differ, by class. A field new to one side counts as different. */
export function differences(
  table: SyncTable,
  a: Record<string, unknown> | null,
  b: Record<string, unknown>,
): ConflictField[] {
  const out: ConflictField[] = [];
  const fields = new Set([...Object.keys(a ?? {}), ...Object.keys(b)]);
  // ADR-051 (F3): fields a newer app added are not shown; both choices keep the synced values.
  const knownFields = knownFieldsOf(table);
  for (const field of fields) {
    if (SYSTEM.has(field) || !knownFields.has(field)) continue;
    const was = a?.[field] ?? null;
    const now = b[field] ?? null;
    if (fingerprint({ v: was }) === fingerprint({ v: now })) continue;
    // Fields the engine sets (status, link, currency, flags) still change what the record does.
    const known = classOf(table, field);
    const fieldClass = known === 'system' ? 'ledger' : known;
    out.push({ field, fieldClass, synced: was, mine: now });
  }
  return out;
}

const isGroup = (g: unknown): g is ConflictGroup =>
  typeof g === 'object' && g !== null && Array.isArray((g as ConflictGroup).records);

async function viewOf(open: OpenProfile, group: ConflictGroup): Promise<ConflictView> {
  const records: ConflictRecordView[] = [];
  for (const r of group.records) {
    const current = await open.session.sync.read(r.table, r.id);
    // A refused new record is voided and hidden on this device: it was never synced.
    const synced = r.base === null ? null : current;
    records.push({
      table: r.table,
      id: r.id,
      synced,
      mine: r.mine,
      fields: differences(r.table, synced, r.mine),
    });
  }
  // EP-016: a debt command's movements and interest follow from its payment or debt, so the
  // payment, else the debt, is what the review shows and what "Use my version" applies.
  const primary =
    records.find((r) => r.table === 'debt_settlements') ??
    records.find((r) => r.table === 'debts') ??
    records[0]!;
  const financial = isFinancialTable(primary.table);
  const all = records.flatMap((r) => r.fields);
  const kind: ConflictKind =
    primary.synced === null
      ? 'created'
      : !financial
        ? 'settings'
        : all.some((f) => f.fieldClass === 'ledger')
          ? 'ledger'
          : all.some((f) => f.fieldClass === 'category')
            ? 'category'
            : 'metadata';
  const syncedVoided = financial && primary.synced?.['status'] === 'void';
  const linkChanged =
    primary.table === 'refunds' && primary.fields.some((f) => f.field === 'originalTransactionId');
  // EP-038: a financed purchase, a debt charge, a rebate, a correction or a write-off's history
  // changes only through its own debt command; "Use my version" cannot apply it again, and would
  // otherwise drop it unseen. "Keep the synced version" stays, and the user redoes the action.
  const financedChange = records.some(
    (r) =>
      (r.table === 'debts' && r.fields.some((f) => EP038_DEBT_FIELDS.has(f.field))) ||
      (r.table === 'transactions' &&
        (r.mine['financedByDebtId'] != null || r.mine['debtCharge'] != null) &&
        r.fields.some((f) => f.fieldClass === 'ledger')) ||
      // ADR-048: a part of a Return changes only by being voided and entered again.
      (r.table === 'refunds' &&
        r.mine['returnGroupId'] != null &&
        r.fields.some((f) => f.fieldClass === 'ledger')) ||
      // ADR-049 (EP-113): an income return changes only by being voided and entered again.
      (r.table === 'refunds' && r.mine['returnsIncome'] === true),
  );
  // EP-017: a purchase's group and its payments change together, only through the group
  // commands; applying one record of it again would split the purchase. The user redoes it.
  const groupChange =
    records.some((r) => r.table === 'transaction_groups') ||
    (group.changes ?? []).some((c) => c.command?.type.startsWith('group.') === true);
  // EP-042 (Q3): an asset's cash, date, sale or deletion changes only through its own command,
  // with its movement; "Use my version" would apply it without the movement. The user redoes it.
  // A name, kind, value, share or note change is re-applied as `asset.annotate`.
  const assetCashChange =
    records.some((r) => r.table === 'assets' && r.fields.some((f) => f.fieldClass === 'ledger')) ||
    // EP-117 (ADR-054): a financed asset and its debt change together, only through their own
    // commands; "Use my version" is never offered for them.
    (group.changes ?? []).some(
      (c) =>
        c.command?.type === 'asset.acquireFinanced' || c.command?.type === 'asset.correctFinanced',
    );
  // EP-043 (owner, 2026-12-21, section 8): a holding and its trades change only through the
  // holding commands, with their movement; applying one record again would break the position.
  const holdingChange =
    records.some((r) => r.table === 'holdings' || r.table === 'holding_trades') ||
    (group.changes ?? []).some((c) => c.command?.type.startsWith('holding.') === true);
  return {
    key: group.key,
    reason: group.reason,
    code: group.code,
    kind,
    primary,
    records,
    canUseMine:
      kind !== 'created' &&
      !syncedVoided &&
      !linkChanged &&
      !financedChange &&
      !groupChange &&
      !assetCashChange &&
      !holdingChange,
    syncedVoided,
    setAsideAt: group.setAsideAt,
  };
}

/** Changes waiting for review on this device, oldest first (D3). */
export async function listConflicts(open: OpenProfile): Promise<ConflictView[]> {
  const groups = (await open.session.sync.conflicts()).filter(isGroup);
  const views: ConflictView[] = [];
  for (const group of groups) views.push(await viewOf(open, group));
  return views;
}

/** The record ids that need review, for the S03 mark and the S05 comparison (D10). */
export async function conflictedRecordIds(open: OpenProfile): Promise<Set<Uuid>> {
  const groups = (await open.session.sync.conflicts()).filter(isGroup);
  return new Set(groups.flatMap((g) => g.records.map((r) => r.id)));
}

const newKey = (deps: AppDeps) => deps.ids.newId();

/**
 * The profile as S04 reads it for "Add as a new transaction" (D4): this device's version of the
 * conflict's records in place of the synced ones, so a duplicate starts from what the user
 * entered. Nothing is written.
 */
export async function conflictCopySource(open: OpenProfile, key: string): Promise<OpenProfile> {
  const group = (await open.session.sync.conflicts()).filter(isGroup).find((g) => g.key === key);
  if (!group) throw new ConflictError('notFound', `conflict ${key} not found`);
  const mine = new Map<Uuid, Record<string, unknown>>(
    group.records.map((r) => [r.id, { ...r.mine, status: 'posted', deletedAt: null }]),
  );
  const { transactions } = open.session;
  const get = async (id: Uuid) =>
    (mine.get(id) as unknown as Transaction | undefined) ?? transactions.get(id);
  return {
    ...open,
    session: {
      ...open.session,
      transactions: {
        ...transactions,
        get,
        getTransfer: async (id: Uuid) => {
          const transfer = mine.get(id) as unknown as Transfer | undefined;
          if (!transfer) return transactions.getTransfer(id);
          const fee = [...mine.values()].find((r) => r['transferId'] === id) as
            Transaction | undefined;
          const synced = await transactions.getTransfer(id);
          return { transfer, fee: fee ?? synced?.fee ?? null };
        },
      },
    },
  };
}

/** Applies this device's version of a financial record on top of the synced copy (D4). */
async function applyMine(deps: AppDeps, open: OpenProfile, view: ConflictView): Promise<void> {
  const { session } = open;
  const { primary } = view;
  const synced = primary.synced!;
  const mine = primary.mine;
  const version = Number(synced['version']);
  const ledger = primary.fields.some((f) => f.fieldClass === 'ledger');
  const changed = view.records.some((r) => r.fields.length > 0);
  if (!changed) return;
  const minedVoid = mine['status'] === 'void';
  switch (primary.table) {
    case 'transactions': {
      const t = mine as unknown as Transaction;
      // EP-048: a merged copy holds null for lines neither side has; absent means not split.
      const lines = t.allocations ?? undefined;
      const split = lines === undefined ? {} : { allocations: lines };
      if (minedVoid) {
        await session.transactions.void(t.id, version, newKey(deps));
      } else if (ledger) {
        await session.transactions.revise(
          {
            transactionId: t.id,
            kind: t.kind,
            walletId: t.walletId,
            categoryId: t.categoryId,
            ...split,
            amountMinor: t.amountMinor,
            note: t.note,
            priority: t.priority,
            affectsBalance: t.affectsBalance,
            inReports: t.inReports,
            occurredAt: t.occurredAt,
            occurredTz: t.occurredTz,
            occurredLocalDate: t.occurredLocalDate,
          },
          version,
          newKey(deps),
        );
      } else {
        await session.transactions.annotate(
          {
            transactionId: t.id,
            categoryId: t.categoryId,
            ...split,
            note: t.note,
            priority: t.priority,
          },
          version,
          newKey(deps),
        );
      }
      return;
    }
    case 'transfers': {
      const t = mine as unknown as Transfer;
      const feeChanged = view.records.some(
        (r) => r.table === 'transactions' && r.fields.length > 0,
      );
      if (minedVoid) {
        await session.transactions.voidTransfer(t.id, version, newKey(deps));
      } else if (ledger || feeChanged) {
        const mineFee = view.records.find(
          (r) => r.table === 'transactions' && r.mine['transferId'] === t.id,
        )?.mine as unknown as Transaction | undefined;
        const syncedFee = (await session.transactions.getTransfer(t.id))?.fee ?? null;
        const fee = mineFee ?? syncedFee;
        await session.transactions.reviseTransfer(
          {
            transferId: t.id,
            sourceWalletId: t.sourceWalletId,
            destinationWalletId: t.destinationWalletId,
            sourceAmountMinor: t.sourceAmountMinor,
            destinationAmountMinor: t.destinationAmountMinor,
            rate: t.rate,
            note: t.note,
            fee:
              fee && fee.status === 'posted' && fee.categoryId !== null
                ? {
                    transactionId: fee.id,
                    amountMinor: fee.amountMinor,
                    categoryId: fee.categoryId,
                  }
                : null,
            occurredAt: t.occurredAt,
            occurredTz: t.occurredTz,
            occurredLocalDate: t.occurredLocalDate,
          },
          version,
          newKey(deps),
        );
      } else {
        await session.transactions.annotateTransfer(
          { transferId: t.id, note: t.note },
          version,
          newKey(deps),
        );
      }
      return;
    }
    case 'movements': {
      const m = mine as unknown as Movement;
      if (minedVoid) {
        await session.movements.void(m.id, version, newKey(deps));
        return;
      }
      await session.movements.revise(
        {
          movementId: m.id,
          walletId: m.walletId,
          purpose: m.purpose,
          amountMinor: m.amountMinor,
          subject: m.subject,
          note: m.note,
          occurredAt: m.occurredAt,
          occurredTz: m.occurredTz,
          occurredLocalDate: m.occurredLocalDate,
        },
        version,
        newKey(deps),
      );
      return;
    }
    case 'refunds': {
      const r = mine as unknown as Refund;
      if (minedVoid) {
        await session.refunds.void(r.id, version, newKey(deps));
      } else if (ledger) {
        await session.refunds.revise(
          {
            refundId: r.id,
            walletId: r.walletId,
            amountMinor: r.amountMinor,
            originalTransactionId: r.originalTransactionId,
            categoryId: r.categoryId,
            appliedAmountMinor: r.appliedCurrency === r.currency ? null : r.appliedAmountMinor,
            rate: r.rate,
            rateDate: r.rateDate,
            note: r.note,
            occurredAt: r.occurredAt,
            occurredTz: r.occurredTz,
            occurredLocalDate: r.occurredLocalDate,
          },
          version,
          newKey(deps),
        );
      } else {
        await session.refunds.annotate(
          { refundId: r.id, categoryId: r.categoryId, note: r.note },
          version,
          newKey(deps),
        );
      }
      return;
    }
    case 'debt_settlements': {
      // A payment changes only by being voided (ADR-021).
      if (!minedVoid) throw new ConflictError('notAvailable', 'a payment changes only by a void');
      await session.debts.voidSettlement(primary.id, version, newKey(deps));
      return;
    }
    case 'debts': {
      const d = mine as unknown as Debt;
      const s = synced as unknown as Debt;
      if (minedVoid) {
        await session.debts.void(d.id, version, newKey(deps));
        return;
      }
      let current = s;
      const ledgerFields = primary.fields.filter(
        (f) => f.fieldClass === 'ledger' && f.field !== 'writeOff',
      );
      if (ledgerFields.length > 0) {
        current = await session.debts.revise(
          {
            debtId: d.id,
            principalMinor: d.principalMinor,
            cash:
              d.walletId === null || d.movementId === null
                ? null
                : { walletId: d.walletId, movementId: d.movementId },
            occurredAt: d.occurredAt,
            occurredTz: d.occurredTz,
            occurredLocalDate: d.occurredLocalDate,
          },
          current.version,
          newKey(deps),
        );
      }
      if (primary.fields.some((f) => f.fieldClass === 'metadata')) {
        current = await session.debts.annotate(
          {
            debtId: d.id,
            personId: d.personId,
            counterpartyName: d.counterpartyName,
            dueDate: d.dueDate,
            reminderDaysBefore: d.reminderDaysBefore ?? null,
            note: d.note,
          },
          current.version,
          newKey(deps),
        );
      }
      if (d.writeOff !== null && current.writeOff === null) {
        const { occurredAt, occurredTz, occurredLocalDate } = d.writeOff;
        await session.debts.writeOff(
          d.id,
          // EP-038 (Q4): the reason goes with it.
          { occurredAt, occurredTz, occurredLocalDate, reason: d.writeOff.reason ?? null },
          current.version,
          newKey(deps),
        );
      } else if (d.writeOff === null && current.writeOff !== null) {
        await session.debts.reopen(d.id, current.version, newKey(deps));
      }
      return;
    }
    case 'assets': {
      // EP-042 (Q3): only details reach here; a change of cash is not re-applied.
      if (ledger) throw new ConflictError('notAvailable', 'an asset change with cash');
      const a = mine as unknown as Asset;
      await session.assets.annotate(
        {
          assetId: a.id,
          name: a.name,
          kind: a.kind,
          valueMinor: a.valueMinor,
          ownershipBasisPoints: a.ownershipBasisPoints,
          note: a.note,
        },
        version,
        newKey(deps),
      );
      return;
    }
    default:
      throw new ConflictError('notAvailable', `${primary.table} needs a settings write`);
  }
}

async function writeSettings(open: OpenProfile, view: ConflictView, merged?: ConflictRecord[]) {
  for (const r of merged ?? view.records.map((v) => ({ ...v, base: null }))) {
    const current = await open.session.sync.read(r.table, r.id);
    if (current === null) continue;
    if (differences(r.table, current, r.mine).length === 0) continue;
    await open.session.sync.writeRecord(r.table, r.mine, Number(current['version']));
  }
}

/**
 * Applies the user's choice and closes the conflict (D4). "Keep the synced version" posts
 * nothing; "Use my version" posts this device's values on top of the synced copy with a new key.
 * Resolving again after a crash finds nothing left to change and only closes it.
 */
export async function resolveConflict(
  deps: AppDeps,
  open: OpenProfile,
  key: string,
  choice: ConflictChoice,
): Promise<void> {
  const view = (await listConflicts(open)).find((v) => v.key === key);
  if (!view) return;
  if (choice === 'useMine') {
    if (view.kind === 'created') throw new ConflictError('notAvailable', 'never synced');
    if (view.syncedVoided) throw new ConflictError('syncedVoided', 'the synced copy is voided');
    if (!view.canUseMine) throw new ConflictError('notAvailable', 'cannot apply again');
    if (isFinancialTable(view.primary.table)) await applyMine(deps, open, view);
    else await writeSettings(open, view);
  }
  // EP-094: a refused new record that is discarded takes its photos with it (D4).
  if (choice !== 'useMine' && view.kind === 'created') {
    await removePhotosOf(
      deps,
      open,
      view.records.map((r) => r.id),
    );
  }
  await open.session.sync.dismiss(key);
  deps.events.emit(ALL_ENTITIES);
}

/** Fields one side changed from the base. */
function changedFrom(
  table: SyncTable,
  base: Record<string, unknown> | null,
  side: Record<string, unknown>,
): Set<string> {
  return new Set(differences(table, base, side).map((f) => f.field));
}

/**
 * Closes the conflicts that need no question (D5, D6): both sides agree in every ledger field,
 * and they changed different metadata fields (or the same ones to the same values). This
 * device's metadata changes are applied on top of the synced copy. A category changed on both
 * sides to different values, or the same metadata field, stays for review (D6, D7). Returns how
 * many it closed.
 */
export async function autoResolveConflicts(deps: AppDeps, open: OpenProfile): Promise<number> {
  let closed = 0;
  for (const view of await listConflicts(open)) {
    if (view.reason !== 'conflict' || view.kind === 'created' || view.kind === 'ledger') continue;
    const groups = (await open.session.sync.conflicts()).filter(isGroup);
    const group = groups.find((g) => g.key === view.key);
    if (!group) continue;
    let clash = false;
    const merged: ConflictRecord[] = [];
    for (const record of group.records) {
      const v = view.records.find((r) => r.id === record.id)!;
      if (v.synced === null) {
        clash = true;
        break;
      }
      const mine = changedFrom(record.table, record.base, record.mine);
      const theirs = changedFrom(record.table, record.base, v.synced);
      const both = [...mine].filter((f) => theirs.has(f));
      const sameValues = both.every(
        (f) =>
          fingerprint({ v: record.mine[f] ?? null }) === fingerprint({ v: v.synced![f] ?? null }),
      );
      if (!sameValues) {
        clash = true;
        break;
      }
      const result: Record<string, unknown> = { ...v.synced };
      for (const f of mine) result[f] = record.mine[f] ?? null;
      merged.push({ ...record, mine: result });
    }
    if (clash) continue;
    if (isFinancialTable(view.primary.table)) {
      const primary = merged[0]!;
      const synced = view.primary.synced!;
      await applyMine(deps, open, {
        ...view,
        primary: {
          ...view.primary,
          mine: primary.mine,
          fields: differences(primary.table, synced, primary.mine),
        },
        records: view.records.map((r) => {
          const m = merged.find((x) => x.id === r.id)!;
          return { ...r, mine: m.mine, fields: differences(r.table, r.synced, m.mine) };
        }),
      });
    } else {
      await writeSettings(open, view, merged);
    }
    await open.session.sync.dismiss(view.key);
    closed += 1;
  }
  if (closed > 0) deps.events.emit(ALL_ENTITIES);
  return closed;
}

/**
 * True when this device holds a newer app's copy of the record (ADR-051): its own copy is
 * read-only until an app update can store the newer one, and its screen says so.
 */
export async function heldForUpdate(open: OpenProfile, id: string): Promise<boolean> {
  return parseHeldIds(await open.session.settings.syncMeta(HELD_IDS_META)).has(id);
}
