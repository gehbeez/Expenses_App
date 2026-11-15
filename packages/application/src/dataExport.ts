// EP-027 CSV export (FR-013): one row per record, in the documented columns
// (docs/architecture/csv-format.md). Reads only; never posts. The export reminder and the S02
// "Export a backup" step read the last export date this records.
import type {
  Category,
  Debt,
  Person,
  CurrencyCode,
  LedgerEntry,
  Movement,
  Refund,
  Transaction,
  Transfer,
  Uuid,
  Wallet,
} from '@expense-planner/contracts';
import { encodeCsv } from './csv.ts';
import type { AppDeps, OpenProfile } from './onboarding.ts';
import { amountText, categoryOptionOf } from './transactions.ts';

/** Column names, in order. Never rename one: older files must keep importing. */
export const CSV_COLUMNS = [
  'id',
  'type',
  'status',
  'date_utc',
  'local_date',
  'time_zone',
  'wallet',
  'wallet_type',
  'currency',
  'amount',
  'to_wallet',
  'to_currency',
  'to_amount',
  'rate',
  'fee',
  'category',
  'priority',
  'note',
  'excluded_from_balance',
  'in_reports',
  'original_id',
  'applied_amount',
  'applied_currency',
  'adjustment_kind',
  'purpose',
  // EP-016 (D10): the debt a movement belongs to, and who it is with.
  'debt_id',
  'counterparty',
] as const;

export type CsvColumn = (typeof CSV_COLUMNS)[number];
export type CsvRow = Partial<Record<CsvColumn, string>>;

/** Row types: records, plus each wallet's opening balance and adjustments. */
export type CsvRowType =
  'opening' | 'adjustment' | 'income' | 'expense' | 'transfer' | 'refund' | 'movement';

/** Signed amount text: "-12.50" for a negative balance change. */
function signedText(minor: number, currency: CurrencyCode): string {
  return minor < 0 ? `-${amountText(-minor, currency)}` : amountText(minor, currency);
}

const yesNo = (value: boolean) => (value ? 'yes' : 'no');

/** "posted" or "voided" in the file. */
const statusText = (status: 'posted' | 'void') => (status === 'void' ? 'voided' : 'posted');

const when = (r: { occurredAt: string; occurredLocalDate: string; occurredTz: string }) => ({
  date_utc: r.occurredAt,
  local_date: r.occurredLocalDate,
  time_zone: r.occurredTz,
});

async function allPages<T>(
  read: (after: string | null) => Promise<{ items: T[]; next: string | null }>,
): Promise<T[]> {
  const items: T[] = [];
  let after: string | null = null;
  do {
    const page = await read(after);
    items.push(...page.items);
    after = page.next;
  } while (after !== null);
  return items;
}

export interface ExportData {
  wallets: Wallet[];
  entries: LedgerEntry[];
  transactions: Transaction[];
  transfers: Transfer[];
  refunds: Refund[];
  movements: Movement[];
  categories: Category[];
  /** EP-016: names the debt movements' counterparty. Absent in older callers. */
  debts?: Debt[];
  people?: Person[];
}

/** Everything an export writes, read once. */
export async function readExportData({ session }: OpenProfile): Promise<ExportData> {
  const wallets = [
    ...(await session.wallets.list({ includeArchived: true })),
    ...(await session.wallets.listDeleted()),
  ];
  const [transactions, transfers, refunds, categories] = await Promise.all([
    allPages((after) => session.transactions.listByOccurred({ after, limit: 500 })),
    allPages((after) => session.transactions.listTransfersByOccurred({ after, limit: 500 })),
    session.refunds.list(),
    session.categories.list({ includeArchived: true }),
  ]);
  const entries: LedgerEntry[] = [];
  const movements: Movement[] = [];
  for (const wallet of wallets) {
    entries.push(...(await session.wallets.entries(wallet.id)));
    movements.push(...(await session.movements.listForWallet(wallet.id)));
  }
  const [debts, people] = await Promise.all([session.debts.list(), session.people.list()]);
  return {
    wallets,
    entries,
    transactions,
    transfers,
    refunds,
    movements,
    categories,
    debts,
    people,
  };
}

/** The rows of an export, oldest first, then by id, each wallet's opening first. */
export function exportRows(data: ExportData, locale: 'en' | 'ar'): CsvRow[] {
  const walletById = new Map(data.wallets.map((w) => [w.id, w]));
  const byId = new Map(data.categories.map((c) => [c.id, c]));
  const categoryPath = (id: Uuid | null) => {
    const c = id === null ? undefined : byId.get(id);
    return c ? categoryOptionOf(c, byId, locale).fullName : '';
  };
  const walletName = (id: Uuid) => walletById.get(id)?.name ?? '';
  const debtById = new Map((data.debts ?? []).map((d) => [d.id, d]));
  const personName = new Map((data.people ?? []).map((p) => [p.id, p.name]));
  const counterpartyOf = (debtId: Uuid) => {
    const debt = debtById.get(debtId);
    if (!debt) return '';
    return debt.personId === null
      ? (debt.counterpartyName ?? '')
      : (personName.get(debt.personId) ?? '');
  };
  const rows: { at: string; order: number; id: string; row: CsvRow }[] = [];
  const add = (at: string, order: number, id: string, row: CsvRow) =>
    rows.push({ at, order, id, row });

  for (const e of data.entries) {
    if (e.entryType !== 'OPENING' && e.entryType !== 'ADJUSTMENT') continue;
    const wallet = walletById.get(e.walletId);
    const opening = e.entryType === 'OPENING';
    add(e.occurredAt, opening ? 0 : 1, e.id, {
      id: e.id,
      type: opening ? 'opening' : 'adjustment',
      status: 'posted',
      ...when(e),
      wallet: wallet?.name ?? '',
      wallet_type: opening ? (wallet?.type ?? '') : '',
      currency: e.currency,
      amount: signedText(e.deltaMinor, e.currency),
      adjustment_kind: opening ? '' : (e.adjustmentKind ?? 'reconcile'),
    });
  }

  const fees = new Map(
    data.transactions.filter((t) => t.transferId !== null).map((t) => [t.transferId, t]),
  );
  for (const t of data.transactions) {
    if (t.transferId !== null || t.deletedAt !== null) continue;
    add(t.occurredAt, 2, t.id, {
      id: t.id,
      type: t.kind,
      status: statusText(t.status),
      ...when(t),
      wallet: walletName(t.walletId),
      currency: t.currency,
      amount: amountText(t.amountMinor, t.currency),
      category: categoryPath(t.categoryId),
      priority: t.priority ?? '',
      note: t.note ?? '',
      excluded_from_balance: yesNo(!t.affectsBalance),
      in_reports: yesNo(t.inReports),
    });
  }
  for (const t of data.transfers) {
    if (t.deletedAt !== null) continue;
    const fee = fees.get(t.id);
    add(t.occurredAt, 2, t.id, {
      id: t.id,
      type: 'transfer',
      status: statusText(t.status),
      ...when(t),
      wallet: walletName(t.sourceWalletId),
      currency: t.sourceCurrency,
      amount: amountText(t.sourceAmountMinor, t.sourceCurrency),
      to_wallet: walletName(t.destinationWalletId),
      to_currency: t.destinationCurrency,
      to_amount: amountText(t.destinationAmountMinor, t.destinationCurrency),
      rate: t.rate ?? '',
      fee: fee ? amountText(fee.amountMinor, fee.currency) : '',
      note: t.note ?? '',
    });
  }
  const transactionById = new Map(data.transactions.map((t) => [t.id, t]));
  for (const r of data.refunds) {
    if (r.deletedAt !== null) continue;
    const original =
      r.originalTransactionId === null ? undefined : transactionById.get(r.originalTransactionId);
    add(r.occurredAt, 3, r.id, {
      id: r.id,
      type: 'refund',
      status: statusText(r.status),
      ...when(r),
      wallet: walletName(r.walletId),
      currency: r.currency,
      amount: amountText(r.amountMinor, r.currency),
      rate: r.rate ?? '',
      category: categoryPath(r.categoryId ?? original?.categoryId ?? null),
      note: r.note ?? '',
      excluded_from_balance: yesNo(!r.affectsBalance),
      in_reports: yesNo(r.inReports),
      original_id: r.originalTransactionId ?? '',
      applied_amount: amountText(r.appliedAmountMinor, r.appliedCurrency),
      applied_currency: r.appliedCurrency,
    });
  }
  for (const m of data.movements) {
    if (m.deletedAt !== null) continue;
    add(m.occurredAt, 2, m.id, {
      id: m.id,
      type: 'movement',
      status: statusText(m.status),
      ...when(m),
      wallet: walletName(m.walletId),
      currency: m.currency,
      amount: amountText(m.amountMinor, m.currency),
      note: m.note ?? '',
      purpose: m.purpose,
      ...(m.subject?.type === 'debt'
        ? { debt_id: m.subject.id, counterparty: counterpartyOf(m.subject.id) }
        : {}),
    });
  }
  rows.sort((a, b) =>
    a.at < b.at ? -1 : a.at > b.at ? 1 : a.order - b.order || (a.id < b.id ? -1 : 1),
  );
  return rows.map((r) => r.row);
}

export interface ExportFile {
  fileName: string;
  text: string;
  rows: number;
}

/**
 * S16 "Export CSV": the file, named with today's date, and the last export recorded, which
 * also resets the web reminder's count (EP-005). Saving the file is the platform's job.
 */
export async function exportCsv(deps: AppDeps, open: OpenProfile): Promise<ExportFile> {
  const profile = (await open.session.profiles.get()) ?? open.profile;
  const rows = exportRows(await readExportData(open), profile.locale);
  const text = encodeCsv([CSV_COLUMNS, ...rows.map((r) => CSV_COLUMNS.map((c) => r[c] ?? ''))]);
  const now = deps.clock.now();
  await open.session.settings.markExported(now);
  deps.events.emit(['settings']);
  return { fileName: `expense-planner-${now.slice(0, 10)}.csv`, text, rows: rows.length };
}
