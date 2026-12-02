// EP-022 (D4, D10): a conflict's differing fields as labelled rows, shared by web and mobile.
import { CurrencyCodeSchema, type CurrencyCode } from '@expense-planner/contracts';
import { formatAmount } from './amount.ts';
import { formatDateTime, type Language } from './locale.ts';
import { translate, type MessageKey } from './messages/index.ts';

export interface ConflictFieldInput {
  field: string;
  synced: unknown;
  mine: unknown;
}

export interface ConflictRow {
  field: string;
  label: string;
  synced: string;
  mine: string;
}

export interface ConflictLookups {
  walletName(id: string): string | null;
  categoryName(id: string): string | null;
  timeZone: string;
  /** EP-096: dates also show their Hijri date. */
  hijri?: boolean;
}

/** Fields the user never edits directly, or that another row already shows. */
const HIDDEN = new Set([
  'occurredTz',
  'occurredLocalDate',
  'currency',
  'appliedCurrency',
  'sourceCurrency',
  'destinationCurrency',
  'rateDate',
  'sortOrder',
  'origin',
  'transferId',
]);

const ORDER = [
  'status',
  'kind',
  'amountMinor',
  'sourceAmountMinor',
  'destinationAmountMinor',
  'appliedAmountMinor',
  'walletId',
  'sourceWalletId',
  'destinationWalletId',
  'rate',
  'occurredAt',
  'categoryId',
  'originalTransactionId',
  'priority',
  'note',
  'name',
  // EP-095: savings goals.
  'targetMinor',
  'targetDate',
  'walletIds',
  'completedAt',
  // EP-039: events.
  'startDate',
  'endDate',
  'budgetMinor',
  'budgetCurrency',
  'icon',
  'affectsBalance',
  'inReports',
  'archivedAt',
  'deletedAt',
];

const WALLET_FIELDS = new Set(['walletId', 'sourceWalletId', 'destinationWalletId']);
const CATEGORY_FIELDS = new Set(['categoryId', 'parentId']);
const DATE_FIELDS = new Set(['occurredAt', 'archivedAt', 'deletedAt', 'completedAt']);

function currencyFor(field: string, record: Record<string, unknown>): CurrencyCode | null {
  const pick = (name: string) => {
    const value = record[name];
    const parsed = CurrencyCodeSchema.safeParse(value);
    return parsed.success ? parsed.data : null;
  };
  if (field.startsWith('source')) return pick('sourceCurrency');
  if (field.startsWith('destination')) return pick('destinationCurrency');
  if (field.startsWith('applied')) return pick('appliedCurrency');
  if (field.startsWith('budget')) return pick('budgetCurrency');
  return pick('currency') ?? pick('sourceCurrency');
}

/** The rows that differ, in a fixed order, with values as the user knows them. */
export function conflictRows(
  record: Record<string, unknown>,
  fields: readonly ConflictFieldInput[],
  language: Language,
  lookups: ConflictLookups,
): ConflictRow[] {
  const t = (key: MessageKey, params: Record<string, string> = {}) =>
    translate(language, key, params);
  const none = t('conflict.none');
  const value = (field: string, v: unknown): string => {
    if (v === null || v === undefined || v === '') {
      return field === 'priority' ? t('priority.none') : none;
    }
    if (typeof v === 'boolean') return v ? t('conflict.yes') : t('conflict.no');
    if (field === 'walletIds' && Array.isArray(v)) {
      return v.length === 0
        ? none
        : v
            .map((id) => (typeof id === 'string' ? (lookups.walletName(id) ?? none) : none))
            .join(', ');
    }
    if (field.endsWith('Minor') && typeof v === 'number') {
      const currency = currencyFor(field, record);
      return currency ? formatAmount({ amountMinor: v, currency }, language).text : String(v);
    }
    if (typeof v === 'string') {
      if (WALLET_FIELDS.has(field)) return lookups.walletName(v) ?? none;
      if (CATEGORY_FIELDS.has(field)) return lookups.categoryName(v) ?? none;
      if (DATE_FIELDS.has(field))
        return formatDateTime(v, lookups.timeZone, language, { hijri: lookups.hijri === true });
      if (field === 'status') return t(`conflict.status.${v}` as MessageKey);
      if (field === 'priority') return t(`priority.${v}` as MessageKey);
      if (field === 'kind') return t(`tx.type.${v}` as MessageKey);
      return v;
    }
    return JSON.stringify(v);
  };
  const shown = fields.filter((f) => !HIDDEN.has(f.field));
  const rank = (field: string) => {
    const i = ORDER.indexOf(field);
    return i < 0 ? ORDER.length : i;
  };
  return [...shown]
    .sort((a, b) => rank(a.field) - rank(b.field))
    .map((f) => ({
      field: f.field,
      label: ORDER.includes(f.field)
        ? t(`conflict.field.${f.field}` as MessageKey)
        : t('conflict.field.other'),
      synced: value(f.field, f.synced),
      mine: value(f.field, f.mine),
    }));
}

/** "Transaction", "Wallet" and so on; a table this app does not name reads as a record. */
export function conflictRecordLabel(table: string, language: Language): string {
  return translate(language, `conflict.record.${table}` as MessageKey);
}
