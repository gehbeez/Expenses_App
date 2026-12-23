// EP-037: repeatable benchmark data. Rows come from the real ledger engine, one small batch at a
// time, then go straight to the store: committing 50,000 entries one by one would take hours.
// Names and amounts are invented. Not for production use.
import type { Category, LedgerCommand, Uuid, Wallet } from '@expense-planner/contracts';
import {
  applyLedgerCommand,
  emptyLedger,
  localDateOf,
  type LedgerState,
} from '@expense-planner/domain';
import { LedgerStore } from '../ledgerStore.ts';
import {
  BudgetRepository,
  CategoryRepository,
  MovementRepository,
  ProfileRepository,
  RecordLinkRepository,
  AttachmentRepository,
  GoalRepository,
  ReceiptRepository,
  MerchantRepository,
  AssetRepository,
  HoldingRepository,
  ProductRepository,
  MemberBudgetRepository,
  PaymentCardRepository,
  WalletDetailsRepository,
  HouseholdRepository,
  TagRepository,
  EventRepository,
  DashboardPreferencesRepository,
  ProfileSettingsRepository,
  DebtScheduleRepository,
  RefundRepository,
  PersonRepository,
  DebtRepository,
  SettingsRepository,
  CloudStateRepository,
  TemplateRepository,
  ExchangeRateRepository,
  RecurringRepository,
  TransactionRepository,
  WalletRepository,
} from '../repositories/index.ts';
import { MemoryPhotoFiles } from '../photoFiles.ts';
import type { RepositoryContext } from '../repositories/context.ts';
import { readAll, type LocalStore, type StoreSnapshot } from '../store.ts';

const TZ = 'Asia/Riyadh';
const DAY_MS = 86_400_000;
const BATCH = 200;
const YEARS = 3;

/** A small seeded generator, so every run builds the same data. */
function random(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface BenchmarkSeed {
  ownerId: Uuid;
  deviceId: Uuid;
  ids: { newId(): Uuid };
  /** ISO time the data ends at; it reaches back three years. */
  endAt: string;
  entries: number;
  wallets: readonly Wallet[];
  categories: readonly Category[];
}

export interface BenchmarkSeeded {
  entries: number;
  transactions: number;
  transfers: number;
  refunds: number;
}

/**
 * Writes at least `entries` ledger rows: about 77% expenses, 5% income, 8% transfers (a quarter
 * with a fee), 6% edited, 2% voided and 2% with a refund. Wallets in SAR take transfers.
 */
export async function seedBenchmarkLedger(
  store: LocalStore,
  seed: BenchmarkSeed,
): Promise<BenchmarkSeeded> {
  const next = random(0xe9037);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)] as T;
  const expenses = seed.categories.filter((c) => c.kind === 'expense' && c.archivedAt === null);
  const incomes = seed.categories.filter((c) => c.kind === 'income' && c.archivedAt === null);
  const sar = seed.wallets.filter((w) => w.currency === 'SAR');
  const end = Date.parse(seed.endAt);
  const span = YEARS * 365 * DAY_MS;
  const totals: BenchmarkSeeded = { entries: 0, transactions: 0, transfers: 0, refunds: 0 };

  const when = () => {
    const occurredAt = new Date(end - Math.floor(next() * span)).toISOString();
    return { occurredAt, occurredTz: TZ, occurredLocalDate: localDateOf(occurredAt, TZ) };
  };
  const amount = () => 100 + Math.floor(next() * 50_000);

  while (totals.entries < seed.entries) {
    let state: LedgerState = emptyLedger([...seed.wallets]);
    const run = (
      command: Pick<LedgerCommand, 'type' | 'payload'> & { expectedVersion?: number },
    ) => {
      const result = applyLedgerCommand(
        state,
        {
          ...command,
          idempotencyKey: seed.ids.newId(),
          actorId: seed.ownerId,
          deviceId: seed.deviceId,
          issuedAt: seed.endAt,
        } as LedgerCommand,
        seed.ids,
      );
      if (!result.outcome.ok) throw new Error(`benchmark seed: ${result.outcome.message}`);
      state = result.state;
    };
    for (let i = 0; i < BATCH && state.entries.length + totals.entries < seed.entries; i += 1) {
      const roll = next();
      if (roll < 0.08 && sar.length > 1) {
        const source = pick(sar);
        const destination = sar.find((w) => w.id !== source.id) as Wallet;
        const value = amount();
        run({
          type: 'transfer.record',
          payload: {
            transferId: seed.ids.newId(),
            sourceWalletId: source.id,
            destinationWalletId: destination.id,
            sourceAmountMinor: value,
            destinationAmountMinor: value,
            rate: null,
            note: null,
            fee:
              next() < 0.25
                ? {
                    transactionId: seed.ids.newId(),
                    amountMinor: 500,
                    categoryId: pick(expenses).id,
                  }
                : null,
            ...when(),
          },
        } as never);
        continue;
      }
      const income = roll < 0.13;
      // Most entries in one wallet, the hard case for anything scoped by wallet (ADR-037).
      const wallet = next() < 0.9 ? (seed.wallets[0] as Wallet) : pick(seed.wallets);
      const value = amount();
      const input = {
        transactionId: seed.ids.newId(),
        kind: income ? ('income' as const) : ('expense' as const),
        walletId: wallet.id,
        categoryId: pick(income ? incomes : expenses).id,
        amountMinor: value,
        note: next() < 0.2 ? `Benchmark note ${String(i)}` : null,
        priority: income ? null : pick(['essential', 'normal', 'discretionary', null] as const),
        affectsBalance: true,
        inReports: true,
        ...when(),
      };
      run({ type: 'transaction.record', payload: input } as never);
      if (income) continue;
      const then = next();
      if (then < 0.06) {
        run({
          type: 'transaction.revise',
          payload: { ...input, amountMinor: value + 100 },
          expectedVersion: 0,
        } as never);
      } else if (then < 0.08) {
        run({
          type: 'transaction.void',
          payload: { transactionId: input.transactionId },
          expectedVersion: 0,
        } as never);
      } else if (then < 0.1) {
        run({
          type: 'refund.record',
          payload: {
            refundId: seed.ids.newId(),
            walletId: wallet.id,
            amountMinor: Math.max(1, Math.floor(value / 2)),
            originalTransactionId: input.transactionId,
            categoryId: null,
            appliedAmountMinor: null,
            rate: null,
            rateDate: null,
            note: null,
            occurredAt: input.occurredAt,
            occurredTz: input.occurredTz,
            occurredLocalDate: input.occurredLocalDate,
          },
        } as never);
      }
    }
    const batch = state;
    await store.transaction(async (tx) => {
      for (const t of batch.transactions.values()) await tx.put('transactions', t, null);
      for (const t of batch.transfers.values()) await tx.put('transfers', t, null);
      for (const r of batch.refunds.values()) await tx.put('refunds', r, null);
      await tx.appendEntries(batch.entries);
    });
    totals.entries += batch.entries.length;
    totals.transactions += batch.transactions.size;
    totals.transfers += batch.transfers.size;
    totals.refunds += batch.refunds.size;
  }
  return totals;
}

/** The repositories of one benchmark profile, as each app's service layer builds them. */
export function benchmarkSession(
  store: LocalStore,
  profileId: Uuid,
  deviceId: Uuid,
  ids: { newId(): Uuid },
  now: () => string,
) {
  const ctx: RepositoryContext = { ownerId: profileId, deviceId, ids, now };
  const ledger = new LedgerStore(store, profileId, ids);
  return {
    profileId,
    profiles: new ProfileRepository(store, ctx),
    wallets: new WalletRepository(store, ledger, ctx),
    transactions: new TransactionRepository(store, ledger, ctx),
    movements: new MovementRepository(store, ledger, ctx),
    refunds: new RefundRepository(store, ledger, ctx),
    people: new PersonRepository(store, ctx),
    debts: new DebtRepository(store, ledger, ctx),
    links: new RecordLinkRepository(store, ctx),
    attachments: new AttachmentRepository(store, ctx),
    goals: new GoalRepository(store, ctx),
    receipts: new ReceiptRepository(store, ctx),
    merchants: new MerchantRepository(store, ctx),
    assets: new AssetRepository(store, ledger, ctx),
    holdings: new HoldingRepository(store, ledger, ctx),
    products: new ProductRepository(store, ctx),
    memberBudgets: new MemberBudgetRepository(store, ctx),
    cards: new PaymentCardRepository(store, ctx),
    walletDetails: new WalletDetailsRepository(store, ctx),
    household: new HouseholdRepository(store, ctx),
    tags: new TagRepository(store, ctx),
    events: new EventRepository(store, ctx),
    dashboardPreferences: new DashboardPreferencesRepository(store, ctx),
    profileSettings: new ProfileSettingsRepository(store, ctx),
    debtSchedules: new DebtScheduleRepository(store, ctx),
    photoFiles: new MemoryPhotoFiles(),
    templates: new TemplateRepository(store, ctx),
    rates: new ExchangeRateRepository(store, ctx),
    recurring: new RecurringRepository(store, ledger, ctx),
    settings: new SettingsRepository(store),
    cloud: new CloudStateRepository(store),
    sync: {
      status: () =>
        Promise.resolve({ paused: null, lastSyncedAt: null, waiting: 0, needsReview: 0 }),
      run: () => Promise.resolve({ status: 'notLinked' as const }),
      conflicts: () => Promise.resolve([]),
      dismiss: () => Promise.resolve(),
      read: () => Promise.resolve(null),
      writeRecord: () => Promise.resolve(),
    },
    budgets: new BudgetRepository(store, ctx),
    categories: new CategoryRepository(store, ctx),
    snapshot: () => store.snapshot(),
    replaceAll: (snapshot: StoreSnapshot) => store.replaceAll(snapshot),
    close: () => Promise.resolve(),
  };
}

/** The old way to look a record up, kept only to compare against the indexed reads. */
/** Empties the daily totals, as the migration leaves them (ADR-037). */
export function clearDayTotals(store: LocalStore, ownerId: Uuid): Promise<void> {
  return store.transaction((tx) => tx.replaceWalletDayTotals(ownerId, []));
}

export async function fullTableScan(store: LocalStore, ownerId: Uuid): Promise<number> {
  const all = await store.transaction((tx) => readAll(tx, 'transactions', ownerId));
  return all.filter((t) => t.transferId !== null).length;
}
