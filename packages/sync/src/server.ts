// EP-021: the server's check of a push (D2, ADR-007), run by the `sync-push` Edge Function in
// Deno, and by tests in Node. It reads the account's data through `CloudReader` and returns the
// rows to write; it writes nothing itself. Imports only files that run in Deno unchanged.
import {
  LedgerEntrySchema,
  RecordRevisionSchema,
  cloudTableOf,
  isFinancialTable,
  type ChangeResult,
  type ChangeSet,
  type LedgerEntry,
  type PushRequest,
  type RecordRevision,
  type Refund,
  type Asset,
  type AssetOwnership,
  type Holding,
  type HoldingTrade,
  type Movement,
  type Debt,
  type DebtSettlement,
  type SyncRejection,
  type SyncTable,
  type Transaction,
  type Uuid,
  type Wallet,
} from '@expense-planner/contracts';
import {
  applyLedgerCommand,
  checkBaselineRecord,
  checkBaselineWalletEntries,
  fingerprint,
  householdId,
  ownershipOn,
  walletDetailsId,
  type BaselineRecord,
  type IdGenerator,
  type WalletDayTotal,
} from '@expense-planner/domain';
import { loadScopedState } from '@expense-planner/data-access/scope';
import { TABLE_SCHEMAS, type Page, type StoreTx } from '@expense-planner/data-access/store';

type Row = Record<string, unknown> & { id: Uuid; version: number };

/** Read access to one account's cloud rows (the function implements it over PostgREST). */
export interface CloudReader {
  /** The account's record, or null. */
  get(table: SyncTable, id: Uuid): Promise<Row | null>;
  wallets(): Promise<Wallet[]>;
  entriesOf(sourceId: Uuid): Promise<LedgerEntry[]>;
  refundsOf(originalTransactionId: Uuid): Promise<Refund[]>;
  /** ADR-048 and ADR-049: refunds that name a debt. */
  refundsAgainstDebt(debtId: Uuid): Promise<Refund[]>;
  /** A debt's payments, voided ones included (EP-016). */
  settlementsOf(debtId: Uuid): Promise<DebtSettlement[]>;
  /** EP-017: a purchase's payments, voided ones included (ADR-022). */
  groupPayments(groupId: Uuid): Promise<Transaction[]>;
  /** EP-042 part 2: an asset's ownership rows, deleted ones included (ADR-029). */
  assetOwnership(assetId: Uuid): Promise<AssetOwnership[]>;
  /** EP-043: the account's holdings and every trade, deleted and voided ones included. */
  holdings(): Promise<Holding[]>;
  holdingTrades(): Promise<HoldingTrade[]>;
  /** Transactions with exactly this `occurredAt` (a transfer's fee, ADR-003). */
  transactionsAt(occurredAt: string): Promise<Transaction[]>;
  /** Balance per wallet: the sum of its balance-affecting entries. */
  balances(): Promise<Map<Uuid, number>>;
  /** The stored fingerprint of a processed key, or null. */
  processed(key: string): Promise<string | null>;
  /** For ids that exist in a cloud table under any account: whether they are this account's. */
  owners(cloudTable: string, ids: readonly Uuid[]): Promise<Map<Uuid, 'own' | 'other'>>;
}

/** Rows `apply_push` writes in one transaction. Tables are cloud table names. */
export interface PushWrites {
  records: { table: string; id: Uuid; version: number; baseVersion: number | null; data: Row }[];
  entries: LedgerEntry[];
  revisions: RecordRevision[];
  processed: { key: string; data: Record<string, unknown> }[];
}

export interface PushCheck {
  results: ChangeResult[];
  writes: PushWrites;
}

class Rejection extends Error {
  constructor(
    readonly code: SyncRejection,
    message: string,
    readonly ledgerCode?: string,
  ) {
    super(message);
  }
}

/** Ids a replay takes, in the order the device's run took them (ADR-027 for postings). */
function replayIds(ids: readonly Uuid[]): IdGenerator {
  let next = 0;
  return {
    newId: () => {
      const id = ids[next];
      next += 1;
      if (id === undefined) throw new Rejection('POSTING_MISMATCH', 'the replay needed more ids');
      return id;
    },
  };
}

/** Changes earlier in the same push, seen by the ones after them. */
class Overlay {
  readonly records = new Map<string, Row>();
  readonly entries: LedgerEntry[] = [];
  readonly processed = new Map<string, string>();
}

const keyOf = (table: string, id: string) => `${table}:${id}`;

/**
 * A read-only StoreTx over the account's cloud rows and the overlay, for `loadScopedState`, so
 * the server scopes a command exactly as devices do (EP-037). Lists return a single page.
 */
function cloudView(reader: CloudReader, overlay: Overlay, pending: Overlay): StoreTx {
  const layered = (table: string, id: Uuid): Row | undefined =>
    pending.records.get(keyOf(table, id)) ?? overlay.records.get(keyOf(table, id));
  const overlaid = <T extends { id: Uuid }>(
    table: string,
    rows: T[],
    match: (r: Row) => boolean,
  ) => {
    const out = new Map(rows.map((r) => [r.id, r]));
    for (const layer of [overlay.records, pending.records]) {
      for (const [key, row] of layer) {
        if (key.startsWith(`${table}:`) && match(row)) out.set(row.id, row as unknown as T);
      }
    }
    return [...out.values()];
  };
  const entries = (sourceId: Uuid, rows: LedgerEntry[]) => [
    ...rows,
    ...overlay.entries.filter((e) => e.sourceId === sourceId),
    ...pending.entries.filter((e) => e.sourceId === sourceId),
  ];
  const unsupported = (): never => {
    throw new Error('not available on the server');
  };
  const single = <T>(items: T[]): Page<T> => ({ items, next: null });
  return {
    get: async (table, id) =>
      (layered(table, id) ?? (await reader.get(table as SyncTable, id))) as never,
    list: async (table) => {
      if (table === 'wallets') {
        return single(overlaid('wallets', await reader.wallets(), () => true)) as never;
      }
      // EP-043: a holding command reads the account's holdings and their trades (ADR-031).
      if (table === 'holdings') {
        return single(overlaid('holdings', await reader.holdings(), () => true)) as never;
      }
      if (table === 'holding_trades') {
        return single(
          overlaid('holding_trades', await reader.holdingTrades(), () => true),
        ) as never;
      }
      return unsupported();
    },
    listByOccurred: async (table, options) => {
      if (table !== 'transactions' || !options.fromAt) return unsupported();
      const at = options.fromAt;
      return single(
        overlaid('transactions', await reader.transactionsAt(at), (r) => r['occurredAt'] === at),
      ) as never;
    },
    listRefundsFor: async (lookup) => {
      if ('againstDebtId' in lookup) {
        const debtId = lookup.againstDebtId;
        return overlaid(
          'refunds',
          await reader.refundsAgainstDebt(debtId),
          (r) => r['againstDebtId'] === debtId,
        );
      }
      if (!('originalTransactionId' in lookup)) return unsupported();
      const id = lookup.originalTransactionId;
      return overlaid(
        'refunds',
        await reader.refundsOf(id),
        (r) => r['originalTransactionId'] === id,
      );
    },
    listSettlementsFor: async ({ debtId }) =>
      overlaid(
        'debt_settlements',
        await reader.settlementsOf(debtId),
        (r) => r['debtId'] === debtId,
      ),
    listAttachmentsFor: unsupported,
    listGroupPayments: async ({ subjectId }) =>
      overlaid(
        'transactions',
        await reader.groupPayments(subjectId),
        (r) => r['groupId'] === subjectId,
      ).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
    listReceiptsFor: unsupported,
    listEntries: async (options) => {
      if (!options.sourceId) return unsupported();
      return single(entries(options.sourceId, await reader.entriesOf(options.sourceId)));
    },
    countEntries: unsupported,
    listWalletDayTotals: unsupported,
    replaceWalletDayTotals: unsupported,
    put: unsupported,
    appendEntries: unsupported,
    appendRevisions: unsupported,
    listRevisions: unsupported,
    listLinks: unsupported,
    listOccurrences: unsupported,
    lastOccurrence: unsupported,
    getCommand: unsupported,
    putCommand: unsupported,
    getMeta: unsupported,
    setMeta: unsupported,
    listSyncItems: unsupported,
    getSyncItem: unsupported,
    putSyncItem: unsupported,
    clearSyncItems: unsupported,
  };
}

/** Balances as one synthetic daily total per wallet, so `loadScopedState` reads them as usual. */
async function totalsWith(reader: CloudReader, overlay: Overlay): Promise<WalletDayTotal[]> {
  const balances = new Map(await reader.balances());
  for (const e of overlay.entries) {
    if (e.affectsBalance) balances.set(e.walletId, (balances.get(e.walletId) ?? 0) + e.deltaMinor);
  }
  return [...balances].map(([walletId, balanceDeltaMinor]) => ({
    walletId,
    localDate: '1970-01-01',
    balanceDeltaMinor,
    entryCount: 0,
  }));
}

function changePrint(change: ChangeSet): string {
  return change.command
    ? fingerprint(change.command)
    : fingerprint([change.kind, change.records, change.entries, change.revisions]);
}

/** Fields that differ between two devices making the same change: when and where it was made. */
const DEVICE_FIELDS = ['createdAt', 'updatedAt', 'deviceId'] as const;

function withoutDeviceFields(row: Record<string, unknown>): Record<string, unknown> {
  const rest = { ...row };
  for (const field of DEVICE_FIELDS) delete rest[field];
  return rest;
}

/**
 * True when the account already holds everything this change writes, the same in every field
 * but when and on which device it was made: two devices generated the same recurring occurrence
 * (ADR-027 gives it the same ids) before either synced. The change is then a replay, and the
 * server keeps the first device's rows (DECISIONS.md, 2026-11-14). A record is compared at the
 * latest version this push brings it to, so a change that a later one in the push supersedes
 * (an occurrence made pending, then posted) counts too. Revisions are never matched.
 */
async function alreadyHeld(
  change: ChangeSet,
  later: readonly ChangeSet[],
  reader: CloudReader,
  overlay: Overlay,
) {
  if (change.kind !== 'change' || change.revisions.length > 0) return false;
  if (change.records.length === 0 && change.entries.length === 0) return false;
  for (const { table, record: own } of change.records) {
    let record = own;
    for (const next of later) {
      const newer = next.records.find((r) => r.table === table && r.record.id === own.id);
      if (newer && newer.record.version > record.version) record = newer.record;
    }
    const current =
      overlay.records.get(keyOf(table, record.id)) ?? (await reader.get(table, record.id));
    if (
      !current ||
      fingerprint(withoutDeviceFields(current)) !== fingerprint(withoutDeviceFields(record))
    )
      return false;
  }
  const held = new Map<Uuid, Map<Uuid, string>>();
  for (const entry of change.entries) {
    const sourceId = String(entry['sourceId']);
    let prints = held.get(sourceId);
    if (!prints) {
      const rows = [
        ...(await reader.entriesOf(sourceId)),
        ...overlay.entries.filter((e) => e.sourceId === sourceId),
      ];
      prints = new Map(rows.map((e) => [e.id, fingerprint(withoutDeviceFields(e))]));
      held.set(sourceId, prints);
    }
    if (prints.get(entry.id) !== fingerprint(withoutDeviceFields(entry))) return false;
  }
  return true;
}

function parsedOrReject<T>(
  schema: { safeParse(v: unknown): { success: boolean; data?: unknown } },
  value: unknown,
  what: string,
): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new Rejection('VALIDATION_ERROR', `invalid ${what}`);
  return parsed.data as T;
}

async function checkChange(
  change: ChangeSet,
  profileId: Uuid,
  reader: CloudReader,
  overlay: Overlay,
): Promise<PushWrites> {
  const writes: PushWrites = { records: [], entries: [], revisions: [], processed: [] };
  const print = changePrint(change);

  // Ownership and shape: every row belongs to this device's profile and parses.
  for (const { table, record } of change.records) {
    const owner = table === 'profile' ? record.id : record['ownerId'];
    if (owner !== profileId)
      throw new Rejection('VALIDATION_ERROR', `${table} ${record.id} is not this profile's`);
    parsedOrReject(TABLE_SCHEMAS[table], record, `${table} ${record.id}`);
  }
  const entries = change.entries.map((e) =>
    parsedOrReject<LedgerEntry>(LedgerEntrySchema, e, `entry ${e.id}`),
  );
  const revisions = change.revisions.map((r) =>
    parsedOrReject<RecordRevision>(RecordRevisionSchema, r, `revision ${r.id}`),
  );
  for (const row of [...entries, ...revisions]) {
    if (row.ownerId !== profileId)
      throw new Rejection('VALIDATION_ERROR', `${row.id} is not this profile's`);
  }

  // Ids that belong to another account (the same backup on two accounts, EP-019 plan 3d).
  const newRecords = change.records.filter((r) => r.baseVersion === null);
  const owned = new Map<string, Map<Uuid, 'own' | 'other'>>();
  const lookups: [string, Uuid[]][] = [
    ...[...new Set(newRecords.map((r) => cloudTableOf(r.table)))].map((t): [string, Uuid[]] => [
      t,
      newRecords.filter((r) => cloudTableOf(r.table) === t).map((r) => r.record.id),
    ]),
    ['ledger_entries', entries.map((e) => e.id)],
    ['record_revisions', revisions.map((r) => r.id)],
  ];
  for (const [table, ids] of lookups) {
    if (ids.length === 0) continue;
    const owners = await reader.owners(table, ids);
    if ([...owners.values()].includes('other'))
      throw new Rejection('ID_TAKEN', `an id in ${table} belongs to another account`);
    owned.set(table, owners);
  }
  const ownExisting = (table: string, id: Uuid) => owned.get(table)?.get(id) === 'own';

  // Versions (ADR-007): each change must be based on the version the server holds.
  const skipped = new Set<string>();
  for (const { table, baseVersion, record } of change.records) {
    const key = keyOf(table, record.id);
    const current = overlay.records.get(key) ?? (await reader.get(table, record.id));
    if (baseVersion === null) {
      if (current === null) continue;
      if (change.kind === 'baseline' && fingerprint(current) === fingerprint(record)) {
        skipped.add(key);
        continue;
      }
      throw new Rejection('VERSION_CONFLICT', `${table} ${record.id} already exists`);
    }
    if (current?.version !== baseVersion) {
      throw new Rejection(
        'VERSION_CONFLICT',
        `${table} ${record.id} is at version ${String(current?.version ?? 'none')}, not ${baseVersion}`,
      );
    }
    if (record.version !== baseVersion + 1) {
      throw new Rejection(
        'VALIDATION_ERROR',
        `${table} ${record.id} must move one version at a time`,
      );
    }
  }

  const pending = new Overlay();
  for (const { table, record } of change.records) {
    if (!isFinancialTable(table)) pending.records.set(keyOf(table, record.id), record);
  }

  // EP-039 (ADR-045): a live link to a tag or an event needs that tag or event in this account,
  // in this change or already synced; a deleted one still counts, as links follow its delete.
  for (const { table, record } of change.records) {
    if (table !== 'record_links' || record['deletedAt'] != null) continue;
    const ends: [unknown, unknown][] = [
      [record['sourceType'], record['sourceId']],
      [record['targetType'], record['targetId']],
    ];
    for (const [type, id] of ends) {
      const labelTable =
        type === 'tag'
          ? 'tags'
          : type === 'event'
            ? 'events'
            : // Batch 11: an attribution names a person (EP-040), "paid with" a card (EP-041).
              type === 'person'
              ? 'people'
              : type === 'paymentInstrument'
                ? 'payment_cards'
                : // EP-045 (ADR-053): "at merchant" names a merchant.
                  type === 'merchant'
                  ? 'merchants'
                  : // EP-042: "for asset" names an asset.
                    type === 'asset'
                    ? 'assets'
                    : null;
      if (labelTable === null || typeof id !== 'string') continue;
      const key = keyOf(labelTable, id);
      const found =
        pending.records.get(key) ?? overlay.records.get(key) ?? (await reader.get(labelTable, id));
      if (!found)
        throw new Rejection(
          'VALIDATION_ERROR',
          `link ${record.id}: ${String(type)} ${id} is missing`,
        );
    }
  }

  // Batch 11: a live member budget needs its person, a live card or wallet details its wallet, and
  // the household's self mark its person, in this account (option A: no orphans).
  for (const { table, record } of change.records) {
    if (record['deletedAt'] != null) continue;
    // One details record per wallet and one household per profile: their ids are derived.
    if (table === 'wallet_details' && record.id !== walletDetailsId(String(record['walletId']))) {
      throw new Rejection(
        'VALIDATION_ERROR',
        `wallet_details ${record.id}: id is not the wallet's`,
      );
    }
    if (table === 'household' && record.id !== householdId(profileId)) {
      throw new Rejection('VALIDATION_ERROR', `household ${record.id}: id is not the profile's`);
    }
    const parent =
      table === 'member_budgets'
        ? (['people', record['personId']] as const)
        : table === 'payment_cards' || table === 'wallet_details'
          ? (['wallets', record['walletId']] as const)
          : table === 'household'
            ? (['people', record['selfPersonId']] as const)
            : // EP-017: a receipt describes an expense or a purchase of this account.
              table === 'receipts'
              ? record['transactionId'] != null
                ? (['transactions', record['transactionId']] as const)
                : (['transaction_groups', record['groupId']] as const)
              : // EP-042: a valuation, ownership change or damage record belongs to an asset
                // of this account.
                table === 'asset_valuations' ||
                  table === 'asset_ownership' ||
                  table === 'asset_events'
                ? (['assets', record['assetId']] as const)
                : // EP-043: a trade belongs to a holding of this account.
                  table === 'holding_trades'
                  ? (['holdings', record['holdingId']] as const)
                  : null;
    if (parent === null || typeof parent[1] !== 'string') continue;
    const key = keyOf(parent[0], parent[1]);
    const found =
      change.records.find((r) => r.table === parent[0] && r.record.id === parent[1])?.record ??
      pending.records.get(key) ??
      overlay.records.get(key) ??
      (await reader.get(parent[0], parent[1]));
    if (!found) {
      throw new Rejection(
        'VALIDATION_ERROR',
        `${table} ${record.id}: ${parent[0]} ${parent[1]} is missing`,
      );
    }
  }

  // EP-045 (ADR-053): a live receipt's merchant and its items' products are in this account, in
  // this change or already synced; a deleted one still counts, as for tags.
  for (const { table, record } of change.records) {
    if (table !== 'receipts' || record['deletedAt'] != null) continue;
    const named: ['merchants' | 'products', unknown][] = [['merchants', record['merchantId']]];
    const lines = Array.isArray(record['lines']) ? (record['lines'] as unknown[]) : [];
    for (const line of lines) {
      if (line !== null && typeof line === 'object') {
        named.push(['products', (line as Record<string, unknown>)['productId']]);
      }
    }
    for (const [parentTable, id] of named) {
      if (typeof id !== 'string') continue;
      const key = keyOf(parentTable, id);
      const found =
        pending.records.get(key) ?? overlay.records.get(key) ?? (await reader.get(parentTable, id));
      if (!found) {
        throw new Rejection(
          'VALIDATION_ERROR',
          `receipt ${record.id}: ${parentTable} ${id} is missing`,
        );
      }
    }
  }

  // EP-042 part 2 (ADR-029): a co-owner's share names a person of this account.
  for (const { table, record } of change.records) {
    if (table !== 'asset_ownership' || typeof record['personId'] !== 'string') continue;
    const id = record['personId'];
    const key = keyOf('people', id);
    const found =
      change.records.find((r) => r.table === 'people' && r.record.id === id)?.record ??
      pending.records.get(key) ??
      overlay.records.get(key) ??
      (await reader.get('people', id));
    if (!found) {
      throw new Rejection(
        'VALIDATION_ERROR',
        `asset_ownership ${record.id}: people ${id} is missing`,
      );
    }
  }

  if (change.command) {
    const command = change.command;
    const state = await loadScopedState(
      cloudView(reader, overlay, pending),
      profileId,
      command,
      () => totalsWith(reader, overlay),
    );
    // ADR-029: a part sale names the share held on its date as its device saw it. The rows that
    // set it are not ledger state, so the server checks them here: when another device changed
    // the ownership history, the sale waits for review.
    if (command.type === 'asset.sellPart') {
      const asset = state.assets.get(command.payload.assetId);
      if (asset) {
        const rows = new Map<Uuid, AssetOwnership>(
          (await reader.assetOwnership(asset.id)).map((r) => [r.id, r]),
        );
        for (const layer of [overlay.records, pending.records]) {
          for (const [key, row] of layer) {
            if (key.startsWith('asset_ownership:') && row['assetId'] === asset.id) {
              rows.set(row.id, row as unknown as AssetOwnership);
            }
          }
        }
        const held = ownershipOn(asset, [...rows.values()], command.payload.occurredLocalDate);
        if (held !== command.payload.heldBasisPoints) {
          throw new Rejection(
            'VERSION_CONFLICT',
            `asset ${asset.id}: the share held on ${command.payload.occurredLocalDate} changed`,
          );
        }
      }
    }
    const replay = applyLedgerCommand(state, command, replayIds(change.ids));
    if (!replay.outcome.ok) {
      if (replay.outcome.code === 'VERSION_CONFLICT')
        throw new Rejection('VERSION_CONFLICT', replay.outcome.message);
      throw new Rejection('REJECTED', replay.outcome.message, replay.outcome.code);
    }
    const outcome = replay.outcome;
    const expected = new Map<string, string>();
    const add = (table: SyncTable, rows: readonly { id: Uuid }[]) => {
      for (const r of rows) expected.set(keyOf(table, r.id), fingerprint(r));
    };
    add('transactions', outcome.transactions);
    add('transfers', outcome.transfers);
    add('movements', outcome.movements);
    add('refunds', outcome.refunds ?? []);
    add('debts', outcome.debts ?? []);
    add('debt_settlements', outcome.debtSettlements ?? []);
    add('transaction_groups', outcome.transactionGroups ?? []);
    add('assets', outcome.assets ?? []);
    add('holdings', outcome.holdings ?? []);
    add('holding_trades', outcome.holdingTrades ?? []);
    const sent = new Map(
      change.records
        .filter((r) => isFinancialTable(r.table))
        .map((r) => [keyOf(r.table, r.record.id), fingerprint(r.record)]),
    );
    const same =
      sent.size === expected.size &&
      [...expected].every(([k, v]) => sent.get(k) === v) &&
      fingerprint(outcome.entries) === fingerprint(entries) &&
      fingerprint(outcome.revisions) === fingerprint(revisions);
    if (!same)
      throw new Rejection('POSTING_MISMATCH', `${command.type}: the server's posting differs`);
    writes.processed.push({
      key: command.idempotencyKey,
      data: { fingerprint: print, outcome: { ...outcome, warnings: [] } },
    });
  } else if (change.kind === 'change') {
    if (
      change.records.some((r) => isFinancialTable(r.table)) ||
      entries.length > 0 ||
      revisions.length > 0
    ) {
      throw new Rejection('VALIDATION_ERROR', 'financial rows need a ledger command');
    }
    writes.processed.push({ key: change.key, data: { fingerprint: print } });
  } else {
    await checkBaseline(change, entries, reader, overlay, pending);
    writes.processed.push({ key: change.key, data: { fingerprint: print } });
    for (const p of change.processed) {
      if ((await reader.processed(p.key)) === null && !overlay.processed.has(p.key)) {
        writes.processed.push({
          key: p.key,
          data: { fingerprint: p.fingerprint, outcome: p.outcome },
        });
      }
    }
  }

  for (const { table, baseVersion, record } of change.records) {
    if (skipped.has(keyOf(table, record.id))) continue;
    writes.records.push({
      table: cloudTableOf(table),
      id: record.id,
      version: record.version,
      baseVersion,
      data: record,
    });
  }
  writes.entries = entries.filter((e) => !ownExisting('ledger_entries', e.id));
  writes.revisions = revisions.filter((r) => !ownExisting('record_revisions', r.id));
  return writes;
}

/** History uploaded at linking: every financial record against its own entries (D2). */
async function checkBaseline(
  change: ChangeSet,
  entries: readonly LedgerEntry[],
  reader: CloudReader,
  overlay: Overlay,
  pending: Overlay,
): Promise<void> {
  const view = cloudView(reader, overlay, pending);
  const wallets = new Map(
    (await view.list('wallets', { ownerId: '' })).items.map((w) => [w.id, w]),
  );
  const bySource = new Map<Uuid, LedgerEntry[]>();
  for (const e of entries) bySource.set(e.sourceId, [...(bySource.get(e.sourceId) ?? []), e]);
  const sources = new Set<Uuid>();
  for (const { table, record } of change.records) {
    sources.add(record.id);
    const own = bySource.get(record.id) ?? [];
    let problem: string | null = null;
    if (table === 'wallets') {
      problem = checkBaselineWalletEntries(record as unknown as Wallet, own);
    } else if (
      table === 'debts' ||
      table === 'debt_settlements' ||
      table === 'transaction_groups' ||
      table === 'assets' ||
      table === 'holdings'
    ) {
      // A debt and its payments post through their movements and interest, checked on their own;
      // a purchase's group holds no money (EP-017).
      problem = own.length === 0 ? null : `${record.id}: a debt record has no entries of its own`;
      // EP-117 (ADR-054): a financed asset and its debt name each other, in this upload or the
      // account, in one currency.
      const pair =
        table === 'assets' && record['financing'] != null
          ? (['debts', (record['financing'] as { debtId: Uuid }).debtId, 'sourceAssetId'] as const)
          : table === 'debts' && typeof record['sourceAssetId'] === 'string'
            ? (['assets', record['sourceAssetId'], null] as const)
            : null;
      if (problem === null && pair !== null) {
        const [other, otherId, backField] = pair;
        const found =
          change.records.find((r) => r.table === other && r.record.id === otherId)?.record ??
          (await view.get(other, otherId));
        const partner = found as Record<string, unknown> | null | undefined;
        problem = !partner
          ? `${record.id}: its ${other === 'debts' ? 'debt' : 'asset'} is missing`
          : partner['currency'] !== record['currency'] ||
              (backField !== null && partner[backField] !== record.id) ||
              (backField === null &&
                (partner['financing'] as { debtId?: Uuid } | undefined)?.debtId !== record.id)
            ? `${record.id}: its financing does not match`
            : null;
      }
    } else if (table === 'holding_trades') {
      // EP-043: a trade has no entries of its own; its cash is its movement, which must be in this
      // upload or the account with the trade's wallet, amount and holding, as its command posts it.
      const trade = record as unknown as HoldingTrade;
      const uploaded = change.records.find(
        (r) => r.table === 'movements' && r.record.id === trade.movementId,
      )?.record;
      const stored = uploaded ?? (await view.get('movements', trade.movementId));
      const movement: Movement | undefined =
        stored === null || stored === undefined ? undefined : (stored as unknown as Movement);
      const holdingKnown =
        change.records.some((r) => r.table === 'holdings' && r.record.id === trade.holdingId) ||
        (await view.get('holdings', trade.holdingId)) !== null;
      problem =
        own.length > 0
          ? `${record.id}: a trade has no entries of its own`
          : !holdingKnown
            ? `${record.id}: its holding is missing`
            : !movement ||
                movement.walletId !== trade.walletId ||
                movement.amountMinor !== trade.amountMinor ||
                movement.purpose !== (trade.side === 'buy' ? 'HOLDING_BUY' : 'HOLDING_SELL') ||
                movement.subject?.type !== 'holding' ||
                movement.subject.id !== trade.holdingId ||
                (movement.status === 'void') !== (trade.status === 'void')
              ? `${record.id}: its movement does not match`
              : null;
    } else if (isFinancialTable(table)) {
      const item = { table, record } as unknown as BaselineRecord;
      const transactions = new Map<Uuid, Transaction>();
      if (item.table === 'refunds' && item.record.originalTransactionId !== null) {
        const id = item.record.originalTransactionId;
        const original =
          (change.records.find((r) => r.table === 'transactions' && r.record.id === id)
            ?.record as unknown as Transaction | undefined) ?? (await view.get('transactions', id));
        if (original) transactions.set(id, original);
      }
      // EP-100: a debt's movement names its debt, from this upload or already in the account.
      const debts = new Map<Uuid, Debt>();
      // ADR-049: an income return names its debt, from this upload or already in the account.
      const debtId =
        item.table === 'movements' && item.record.subject?.type === 'debt'
          ? item.record.subject.id
          : item.table === 'refunds' && item.record.returnsIncome === true
            ? (item.record.againstDebtId ?? null)
            : null;
      if (debtId !== null) {
        const id = debtId;
        const debt =
          (change.records.find((r) => r.table === 'debts' && r.record.id === id)
            ?.record as unknown as Debt | undefined) ?? (await view.get('debts', id));
        if (debt) debts.set(id, debt);
      }
      // EP-042: an asset's movement names its asset, from this upload or already in the account.
      const assets = new Map<Uuid, Asset>();
      if (item.table === 'movements' && item.record.subject?.type === 'asset') {
        const id = item.record.subject.id;
        const asset =
          (change.records.find((r) => r.table === 'assets' && r.record.id === id)
            ?.record as unknown as Asset | undefined) ?? (await view.get('assets', id));
        if (asset) assets.set(id, asset);
      }
      // EP-043: a holding's movement names its holding, from this upload or the account.
      const holdings = new Set<Uuid>();
      if (item.table === 'movements' && item.record.subject?.type === 'holding') {
        const id = item.record.subject.id;
        if (
          change.records.some((r) => r.table === 'holdings' && r.record.id === id) ||
          (await view.get('holdings', id))
        ) {
          holdings.add(id);
        }
      }
      problem = checkBaselineRecord(item, own, { wallets, transactions, debts, assets, holdings });
      // EP-017: a payment names its purchase, from this upload or already in the account.
      const groupId = table === 'transactions' ? record['groupId'] : undefined;
      if (problem === null && typeof groupId === 'string') {
        const inUpload = change.records.some(
          (r) => r.table === 'transaction_groups' && r.record.id === groupId,
        );
        if (!inUpload && !(await view.get('transaction_groups', groupId))) {
          problem = `${record.id}: purchase ${groupId} is missing`;
        }
      }
    }
    if (problem !== null) throw new Rejection('POSTING_MISMATCH', problem);
  }
  for (const e of entries) {
    if (!sources.has(e.sourceId))
      throw new Rejection('VALIDATION_ERROR', `entry ${e.id} came without its record`);
  }
}

/**
 * Checks a push in order and returns what to write. It stops at the first rejected change; the
 * changes after it get no result and are sent again later. A change already applied with the same
 * content is `replayed` and writes nothing (IDEMPOTENCY_REPLAY, ADR-007), and so is a change
 * whose rows the account already holds, made the same on another device (`alreadyHeld`).
 */
export async function checkPush(request: PushRequest, reader: CloudReader): Promise<PushCheck> {
  const overlay = new Overlay();
  const results: ChangeResult[] = [];
  const writes: PushWrites = { records: [], entries: [], revisions: [], processed: [] };
  for (const [index, change] of request.changes.entries()) {
    const later = request.changes.slice(index + 1);
    const stored = overlay.processed.get(change.key) ?? (await reader.processed(change.key));
    if (stored !== null) {
      if (stored === changePrint(change) || (await alreadyHeld(change, later, reader, overlay))) {
        results.push({ key: change.key, status: 'replayed' });
        continue;
      }
      results.push({
        key: change.key,
        status: 'rejected',
        code: 'REJECTED',
        message: 'idempotency key reused with a different change',
        ledgerCode: 'IDEMPOTENCY_REPLAY',
      });
      break;
    }
    try {
      const w = await checkChange(change, request.profileId, reader, overlay);
      for (const r of w.records)
        overlay.records.set(keyOf(r.table === 'profiles' ? 'profile' : r.table, r.id), r.data);
      overlay.entries.push(...w.entries);
      for (const p of w.processed) overlay.processed.set(p.key, String(p.data['fingerprint']));
      writes.records.push(...w.records);
      writes.entries.push(...w.entries);
      writes.revisions.push(...w.revisions);
      writes.processed.push(...w.processed);
      results.push({ key: change.key, status: 'applied' });
    } catch (error) {
      if (!(error instanceof Rejection)) throw error;
      if (
        error.code === 'VERSION_CONFLICT' &&
        (await alreadyHeld(change, later, reader, overlay))
      ) {
        results.push({ key: change.key, status: 'replayed' });
        continue;
      }
      results.push({
        key: change.key,
        status: 'rejected',
        code: error.code,
        message: error.message,
        ...(error.ledgerCode ? { ledgerCode: error.ledgerCode } : {}),
      });
      break;
    }
  }
  return { results, writes };
}
