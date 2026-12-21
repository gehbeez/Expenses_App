// EP-027 CSV export (FR-013): one row per record, in the documented columns
// (docs/architecture/csv-format.md). Reads only; never posts. The export reminder and the S02
// "Export a backup" step read the last export date this records.
import type {
  Category,
  Debt,
  DebtSettlement,
  Person,
  CurrencyCode,
  Event,
  RecordLink,
  Tag,
  LedgerEntry,
  Holding,
  Movement,
  Refund,
  Transaction,
  Transfer,
  Uuid,
  Wallet,
} from '@expense-planner/contracts';
import type { AttributionShare } from '@expense-planner/domain';
import { encodeCsv } from './csv.ts';
import { encodeXlsx, type XlsxCell, type XlsxSheet } from './xlsx.ts';
import type { AppDeps, OpenProfile } from './onboarding.ts';
import { loadShares } from './attribution.ts';
import { splitToText, tagsToText } from './splitText.ts';

/** A share in basis points as a percentage: 6000 → "60", 3333 → "33.33". */
export function percentText(bp: number): string {
  const whole = Math.trunc(bp / 100);
  const rest = bp % 100;
  return rest === 0 ? String(whole) : `${whole}.${String(rest).padStart(2, '0').replace(/0$/, '')}`;
}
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
  // EP-048 (D7): the lines of a split income or expense; `category` is then empty.
  'split',
  // EP-039 (D7): an income or expense's tags (names joined by "; ") and its event's name.
  'tags',
  'event',
  // ADR-048 (D7): where a refund of a financed purchase went: `wallet` (cash) or `debt` (off
  // what is owed, no cash). Empty on every other row.
  'allocation',
  // EP-040 (Batch 11 D8): who an expense is for, `Name=60%; Name=40%` or `Name=70.00; Name=30.00`.
  'for',
  // ADR-049 (EP-113, P8): an `income_return` row's parts, `paymentId=amount; paymentId=amount`.
  'return_parts',
  // EP-017 (ADR-052): the purchase a payment belongs to, when paid from several wallets. Import
  // reads each row as a plain expense; the purchase and its receipt are only in backups.
  'group_id',
  // EP-045 (ADR-053): an income or expense's merchant, by name. Import makes a missing one.
  'merchant',
  // EP-042: the asset a movement bought or sold, by name. Import reads the row as a plain
  // movement; the asset itself is only in backups.
  'asset',
  // EP-043: the gold holding a movement bought or sold into, by name. Import reads the row as a
  // plain movement; holdings, trades and prices are only in backups (Batch 13 plan, section 4).
  'holding',
] as const;

export type CsvColumn = (typeof CSV_COLUMNS)[number];
export type CsvRow = Partial<Record<CsvColumn, string>>;

/** Row types: records, plus each wallet's opening balance and adjustments. */
export type CsvRowType =
  | 'opening'
  | 'adjustment'
  | 'income'
  | 'expense'
  | 'transfer'
  | 'refund'
  | 'movement'
  // ADR-049 (EP-113): a paid charge on money lent given back; import skips it.
  | 'income_return';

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
  /** EP-039: tags and events, and which transactions carry them. Absent in older callers. */
  tags?: Tag[];
  events?: Event[];
  /** Live `tagged` and `forEvent` links. */
  labelLinks?: RecordLink[];
  /** EP-045: merchant names by transaction. Absent in older callers. */
  merchantOf?: Map<Uuid, string>;
  /** EP-040: each expense's shares, by transaction. Absent in older callers. */
  shares?: Map<Uuid, AttributionShare[]>;
  /** EP-113: debt payments, for the income category of a return's parts. */
  settlements?: DebtSettlement[];
  /** EP-042: asset names by id. Absent in older callers. */
  assetNames?: Map<Uuid, string>;
  /** EP-043: holding names by id. Absent in older callers. */
  holdingNames?: Map<Uuid, string>;
}

/** A holding's name, or its form and purity when it has none (ADR-031). */
function holdingName(h: Holding): string {
  if (h.name !== null) return h.name;
  const purity = h.purity.kind === 'karat' ? `${h.purity.karat}K` : h.purity.fineness;
  return `${purity} ${h.form}`;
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
  const [debts, people, settlements] = await Promise.all([
    session.debts.list(),
    session.people.list(),
    session.debts.listSettlements(),
  ]);
  const [tags, events] = await Promise.all([session.tags.list(), session.events.list()]);
  const labelLinks: RecordLink[] = [];
  for (const target of [...tags, ...events]) {
    labelLinks.push(
      ...(await session.links.listByTarget(target.id)).filter(
        (l) =>
          l.sourceType === 'transaction' && (l.linkType === 'tagged' || l.linkType === 'forEvent'),
      ),
    );
  }
  const shares = await loadShares(session);
  const merchantOf = new Map<Uuid, string>();
  for (const m of await session.merchants.list()) {
    for (const l of await session.links.listByTarget(m.id)) {
      if (l.linkType === 'atMerchant' && l.sourceType === 'transaction') {
        merchantOf.set(l.sourceId, m.name);
      }
    }
  }
  const assetNames = new Map((await session.assets.list()).map((a) => [a.id, a.name]));
  const holdingNames = new Map((await session.holdings.list()).map((h) => [h.id, holdingName(h)]));
  return {
    holdingNames,
    shares,
    merchantOf,
    assetNames,
    settlements,
    wallets,
    entries,
    transactions,
    transfers,
    refunds,
    movements,
    categories,
    debts,
    people,
    tags,
    events,
    labelLinks,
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
  const debtColumnsOf = (debtId: Uuid | undefined) =>
    debtId === undefined ? {} : { debt_id: debtId, counterparty: counterpartyOf(debtId) };
  // EP-039 (D7): tag names by name order, and the event's name, per transaction.
  const tagName = new Map((data.tags ?? []).map((t) => [t.id, t.name]));
  const eventName = new Map((data.events ?? []).map((e) => [e.id, e.name]));
  const tagsOf = new Map<Uuid, string[]>();
  const eventOf = new Map<Uuid, string>();
  for (const l of data.labelLinks ?? []) {
    if (l.linkType === 'tagged') {
      const name = tagName.get(l.targetId);
      if (name !== undefined) tagsOf.set(l.sourceId, [...(tagsOf.get(l.sourceId) ?? []), name]);
    } else {
      const name = eventName.get(l.targetId);
      if (name !== undefined) eventOf.set(l.sourceId, name);
    }
  }
  const labelsOf = (id: Uuid): CsvRow => {
    const names = [...(tagsOf.get(id) ?? [])].sort((a, b) => a.localeCompare(b));
    const event = eventOf.get(id);
    const merchant = data.merchantOf?.get(id);
    return {
      ...(names.length > 0 ? { tags: tagsToText(names) } : {}),
      ...(event === undefined ? {} : { event }),
      ...(merchant === undefined ? {} : { merchant }),
    };
  };
  // EP-040 (D8): an expense's people, in their stable order, with their share as stored.
  const forOf = (t: Transaction): CsvRow => {
    const lines = data.shares?.get(t.id) ?? [];
    if (lines.length === 0) return {};
    return {
      for: splitToText(
        lines.map((l) => ({
          path: personName.get(l.personId) ?? '',
          amount:
            l.shareBp !== null
              ? `${percentText(l.shareBp)}%`
              : amountText(l.shareMinor ?? 0, t.currency),
          note: '',
        })),
      ),
    };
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
      ...(t.allocations === undefined
        ? {}
        : {
            split: splitToText(
              t.allocations.map((l) => ({
                path: categoryPath(l.categoryId),
                amount: amountText(l.amountMinor, t.currency),
                note: l.note ?? '',
              })),
            ),
          }),
      priority: t.priority ?? '',
      note: t.note ?? '',
      excluded_from_balance: yesNo(!t.affectsBalance),
      in_reports: yesNo(t.inReports),
      // EP-038: a financed purchase or a debt charge names its debt, as debt movements do.
      ...debtColumnsOf(t.financedByDebtId ?? t.debtCharge?.debtId),
      ...(t.groupId === undefined ? {} : { group_id: t.groupId }),
      ...labelsOf(t.id),
      ...forOf(t),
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
  // ADR-048: a refund of a financed purchase names the purchase's debt and its allocation.
  const financedRefundCells = (r: (typeof data.refunds)[number], original?: Transaction) => {
    const debtId =
      r.againstDebtId ??
      (original?.debtCharge === undefined ? original?.financedByDebtId : undefined);
    if (debtId === undefined) return {};
    return {
      debt_id: debtId,
      counterparty: counterpartyOf(debtId),
      allocation: r.againstDebtId === undefined ? 'wallet' : 'debt',
    };
  };
  const settlementById = new Map((data.settlements ?? []).map((p) => [p.id, p]));
  const returnCategories = (r: (typeof data.refunds)[number]) => {
    const paths = (r.parts ?? []).flatMap((part) => {
      const income = transactionById.get(
        settlementById.get(part.paymentId)?.chargeTransactionId ?? '',
      );
      return income?.categoryId ? [categoryPath(income.categoryId)] : [];
    });
    return [...new Set(paths)].join('; ');
  };
  const incomeReturnCategory = (r: (typeof data.refunds)[number]) => {
    const income = transactionById.get(r.originalTransactionId ?? '');
    const ids = r.returnLines?.map((l) => l.categoryId) ?? [income?.categoryId ?? null];
    return ids.flatMap((id) => (id ? [categoryPath(id)] : [])).join('; ');
  };
  for (const r of data.refunds) {
    if (r.deletedAt !== null) continue;
    if (r.returnsIncome === true) {
      // ADR-049 (P8): one row per return; the cash it took out shows as a negative amount.
      add(r.occurredAt, 3, r.id, {
        id: r.id,
        type: 'income_return',
        status: statusText(r.status),
        ...when(r),
        wallet: walletName(r.walletId),
        currency: r.currency,
        amount: amountText(r.amountMinor, r.currency),
        category: r.originalTransactionId === null ? returnCategories(r) : incomeReturnCategory(r),
        note: r.note ?? '',
        excluded_from_balance: yesNo(!r.affectsBalance),
        in_reports: yesNo(r.inReports),
        // ADR-050 (EP-116): a return of an income transaction names it, with both amounts.
        ...(r.originalTransactionId === null
          ? {}
          : {
              rate: r.rate ?? '',
              original_id: r.originalTransactionId,
              applied_amount: amountText(r.appliedAmountMinor, r.appliedCurrency),
              applied_currency: r.appliedCurrency,
              ...(r.returnLines === undefined
                ? {}
                : {
                    split: splitToText(
                      r.returnLines.map((l) => ({
                        path: categoryPath(l.categoryId),
                        amount: amountText(l.amountMinor, r.appliedCurrency),
                        note: '',
                      })),
                    ),
                  }),
            }),
        ...(r.againstDebtId === undefined
          ? {}
          : { debt_id: r.againstDebtId, counterparty: counterpartyOf(r.againstDebtId) }),
        return_parts: (r.parts ?? [])
          .map((part) => `${part.paymentId}=${amountText(part.amountMinor, r.currency)}`)
          .join('; '),
      });
      continue;
    }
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
      ...financedRefundCells(r, original),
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
      ...(m.subject?.type === 'asset' ? { asset: data.assetNames?.get(m.subject.id) ?? '' } : {}),
      ...(m.subject?.type === 'holding'
        ? { holding: data.holdingNames?.get(m.subject.id) ?? '' }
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

/** EP-066: columns written as number cells (D3); every other column is text. */
const NUMBER_COLUMNS: ReadonlySet<CsvColumn> = new Set([
  'amount',
  'to_amount',
  'fee',
  'applied_amount',
]);

/** Column widths in the workbook, in characters; ids are long, notes longer. */
const XLSX_WIDTHS: Partial<Record<CsvColumn, number>> = {
  id: 38,
  original_id: 38,
  debt_id: 38,
  group_id: 38,
  date_utc: 26,
  local_date: 12,
  time_zone: 16,
  wallet: 20,
  to_wallet: 20,
  category: 28,
  note: 40,
  counterparty: 20,
  // EP-048: a split's lines, `path=amount` pairs.
  split: 40,
  tags: 28,
  event: 24,
  merchant: 24,
  asset: 24,
  holding: 24,
  allocation: 12,
  for: 28,
};

/** The header labels and sheet name of a workbook, in the profile's language (D4). */
export interface XlsxLabels {
  sheet: string;
  columns: Record<CsvColumn, string>;
}

/** One cell of the workbook, from the CSV's text for the same field (D3, D5). */
export function xlsxCell(column: CsvColumn, value: string): XlsxCell {
  if (value === '') return null;
  if (NUMBER_COLUMNS.has(column)) {
    const decimals = value.split('.')[1]?.length ?? 0;
    return { kind: 'number', value, decimals };
  }
  if (column === 'local_date') return { kind: 'date', value };
  return { kind: 'text', value };
}

/** The export's rows as one sheet, with exactly the CSV's columns and rows (D2). */
export function xlsxSheetOf(
  rows: readonly CsvRow[],
  labels: XlsxLabels,
  locale: 'en' | 'ar',
): XlsxSheet {
  return {
    name: labels.sheet,
    rightToLeft: locale === 'ar',
    header: CSV_COLUMNS.map((c) => labels.columns[c]),
    rows: rows.map((r) => CSV_COLUMNS.map((c) => xlsxCell(c, r[c] ?? ''))),
    widths: CSV_COLUMNS.map((c) => XLSX_WIDTHS[c] ?? 14),
  };
}

export interface ExportWorkbook {
  fileName: string;
  /** The file's bytes in pieces, in order (EP-094: never one string). */
  parts: Uint8Array[];
  size: number;
  rows: number;
}

/**
 * S16 "Export Excel" (EP-066): the same rows as `exportCsv`, as an .xlsx workbook, and the
 * export recorded as `exportCsv` records it (D6).
 */
export async function exportXlsx(
  deps: AppDeps,
  open: OpenProfile,
  labelsFor: (locale: 'en' | 'ar') => XlsxLabels,
): Promise<ExportWorkbook> {
  const profile = (await open.session.profiles.get()) ?? open.profile;
  const rows = exportRows(await readExportData(open), profile.locale);
  const parts = encodeXlsx(xlsxSheetOf(rows, labelsFor(profile.locale), profile.locale));
  const now = deps.clock.now();
  await open.session.settings.markExported(now);
  deps.events.emit(['settings']);
  return {
    fileName: `expense-planner-${now.slice(0, 10)}.xlsx`,
    parts,
    size: parts.reduce((n, p) => n + p.length, 0),
    rows: rows.length,
  };
}
