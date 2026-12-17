// EP-027 CSV import (FR-013): a preview first, then the chosen rows through the normal ledger
// commands. Ids and idempotency keys come from the row (or the file and line), so importing the
// same file again, or retrying after a failure, posts nothing twice (D1, D2).
import {
  CURRENCY_CODES,
  DecimalRateSchema,
  FEES_CATEGORY_KEY,
  MAX_ALLOCATIONS,
  IanaTimeZoneSchema,
  LocalDateSchema,
  type LocalDate,
  MovementPurposeSchema,
  PrioritySchema,
  UtcTimestampSchema,
  UuidSchema,
  WalletTypeSchema,
  currencyInfo,
  type Allocation,
  type Category,
  type CategoryKind,
  type CurrencyCode,
  type MovementPurpose,
  type Priority,
  type Uuid,
  type WalletType,
} from '@expense-planner/contracts';
import {
  DomainError,
  checkedAdd,
  deriveTransferRate,
  instantOf,
  localDateOf,
  uuidV5,
  MAX_TAG_NAME,
  cleanTagName,
  normalizeTagName,
  cleanName,
  normalizeMerchantName,
  FULL_SHARE_BP,
} from '@expense-planner/domain';
import { parseSignedAmountInput } from './amountInput.ts';
import { CsvSyntaxError, decodeCsv } from './csv.ts';
import { CSV_COLUMNS, exportRows, readExportData, type CsvRow } from './dataExport.ts';
import { setTransactionMerchant } from './merchantLinks.ts';
import type { AppDeps, OpenProfile } from './onboarding.ts';
import { setTransactionLabels } from './labels.ts';
import { setTransactionAttribution } from './attribution.ts';
import { splitFromText, tagsFromText } from './splitText.ts';
import { categoryName, CATEGORY_PATH_SEPARATOR } from './transactions.ts';
import { walletDetail } from './wallets.ts';

/** Namespace of ids and keys made for imported rows. Never change it. */
const IMPORT_NAMESPACE = 'e0635dcf-20fe-4f6d-84be-ba363651ce3f';

/** Larger files are refused before parsing. */
export const IMPORT_MAX_BYTES = 10 * 1024 * 1024;
export const IMPORT_MAX_ROWS = 20_000;

export type ImportFileProblem = 'empty' | 'tooLarge' | 'syntax' | 'columns';

export class ImportFileError extends Error {
  constructor(
    readonly problem: ImportFileProblem,
    message: string,
    readonly line: number | null = null,
  ) {
    super(message);
    this.name = 'ImportFileError';
  }
}

export type ImportRowProblem =
  | 'type'
  | 'date'
  | 'wallet'
  | 'currency'
  | 'walletCurrency'
  | 'amount'
  | 'toWallet'
  | 'toAmount'
  | 'rate'
  | 'fee'
  | 'category'
  /** EP-048: the `split` cell is not in its form, or its lines do not add up to the amount. */
  | 'split'
  /** EP-039 (D7): the `tags` cell is not in its form, or a name is longer than 40 characters. */
  | 'tags'
  /** EP-039: the event's name is longer than 80 characters. */
  | 'event'
  /** EP-045: the merchant's name is longer than 80 characters. */
  | 'merchant'
  /**
   * EP-040 (D8): the `for` cell is not in its form, is on an income, does not add up (ADR-028), or
   * names an archived person or a name two people share, so no duplicate person is made.
   */
  | 'for'
  | 'priority'
  | 'original'
  | 'applied'
  | 'purpose'
  | 'note';

export type ImportOutcome =
  | { kind: 'new' }
  | { kind: 'duplicate'; reason: 'sameId' | 'sameValues' }
  | {
      kind: 'skipped';
      // ADR-049 (EP-113, P8): an income return needs its debt's payments, which CSV leaves out.
      reason: 'voided' | 'existingWallet' | 'appliesToDebt' | 'incomeReturn';
    }
  | { kind: 'error'; problem: ImportRowProblem };

type When = { occurredAt: string; occurredTz: string; occurredLocalDate: string };

/** A line of the `for` column: a person's name and a percentage or an amount share. */
type ForShare = { name: string; shareBp: number | null; shareMinor: number | null };

/** "60%" or "33.33%" in basis points, or null. */
function percentBp(text: string): number | null {
  const m = /^(\d{1,3})(?:\.(\d{1,2}))?%$/.exec(text.trim());
  if (!m) return null;
  const bp = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0') || '0');
  return bp > 0 && bp <= FULL_SHARE_BP ? bp : null;
}

/**
 * The lines of a `for` cell (D8), checked as ADR-028 checks a set: one share type, each above zero,
 * one line per name, percentages totalling 100% or amounts adding up to the expense. Null when not.
 */
function parseFor(cell: string, amountMinor: number, currency: CurrencyCode): ForShare[] | null {
  const lines = splitFromText(cell);
  if (lines === null) return null;
  const shares: ForShare[] = [];
  const seen = new Set<string>();
  for (const line of lines) {
    if (line.note !== '' || seen.has(norm(line.path))) return null;
    seen.add(norm(line.path));
    const isPercent = line.amount.trim().endsWith('%');
    const bp = isPercent ? percentBp(line.amount) : null;
    const minor = isPercent ? null : positive(line.amount, currency);
    if (bp === null && minor === null) return null;
    shares.push({ name: line.path, shareBp: bp, shareMinor: minor });
  }
  const allBp = shares.every((x) => x.shareBp !== null);
  const allMinor = shares.every((x) => x.shareMinor !== null);
  if (!allBp && !allMinor) return null;
  const total = shares.reduce((sum, x) => sum + (x.shareBp ?? x.shareMinor ?? 0), 0);
  return total === (allBp ? FULL_SHARE_BP : amountMinor) ? shares : null;
}

type Op =
  | { type: 'opening'; walletKey: string; amountMinor: number; when: When }
  | {
      type: 'adjustment';
      id: Uuid;
      walletKey: string;
      deltaMinor: number;
      opening: boolean;
      when: When;
    }
  | {
      type: 'income' | 'expense';
      id: Uuid;
      walletKey: string;
      amountMinor: number;
      category: string;
      /** EP-048: the lines of a split, with `category` empty; null when not split. */
      split: { category: string; amountMinor: number; note: string | null }[] | null;
      priority: Priority | null;
      note: string | null;
      affectsBalance: boolean;
      inReports: boolean;
      /** EP-039 (D7): tag names and the event's name, as in the file. */
      tags: string[];
      event: string | null;
      /** EP-045: the merchant's name, as in the file. */
      merchant: string | null;
      /** EP-040 (D8): who the expense is for, by name as in the file. */
      forShares: ForShare[];
      when: When;
    }
  | {
      type: 'transfer';
      id: Uuid;
      walletKey: string;
      toWalletKey: string;
      amountMinor: number;
      toAmountMinor: number;
      rate: string | null;
      feeMinor: number | null;
      note: string | null;
      when: When;
    }
  | {
      type: 'refund';
      id: Uuid;
      walletKey: string;
      amountMinor: number;
      originalId: Uuid | null;
      category: string;
      appliedMinor: number | null;
      rate: string | null;
      note: string | null;
      when: When;
    }
  | {
      type: 'movement';
      id: Uuid;
      walletKey: string;
      amountMinor: number;
      purpose: MovementPurpose;
      note: string | null;
      when: When;
    };

/** One line of the preview. */
export interface ImportLine {
  /** Line in the file, counting the header as line 1. */
  line: number;
  type: string;
  localDate: string;
  wallet: string;
  amount: string;
  currency: string;
  note: string;
  outcome: ImportOutcome;
  /**
   * ADR-048 (D7): the cash part of a Return of a financed purchase, imported as an unlinked
   * refund in the purchase's category (owner, 2026-12-09); `otherCurrency` when it was applied to
   * the purchase in another currency, so it now lowers expenses in the wallet's currency.
   */
  notice?: 'unlinkedCashReturn' | 'unlinkedCashReturnOtherCurrency';
  /** Kept for applying; not shown. */
  op: Op | null;
}

/** An amount per currency, for the import summary. */
export interface CurrencyAmount {
  currency: CurrencyCode;
  amountMinor: number;
}

export interface ImportPlan {
  fileId: Uuid;
  lines: ImportLine[];
  /** Wallets the import creates (D2), with the currency and opening balance it uses. */
  newWallets: {
    name: string;
    currency: CurrencyCode;
    type: WalletType;
    openingMinor: number;
    /** The opening row's date, or null to open at the first row that uses the wallet. */
    opened: When | null;
  }[];
  /** Categories the import creates, as "Main › Sub" paths. */
  newCategories: { kind: CategoryKind; path: string }[];
  /** EP-039 (D7): tags the import creates, by name. */
  newTags: string[];
  /** EP-045: merchants the import creates, by name; a name in use is never made again. */
  newMerchants: string[];
  /**
   * EP-040 (D8): people the import creates for the `for` column, by name, each once. A name matches
   * an existing person case- and space-insensitively, so importing never makes a second one.
   */
  newPeople: string[];
  /**
   * EP-039 (D7): events the import creates, by name, dated from the first to the last row that
   * names them (no end date when that is one day).
   */
  newEvents: { name: string; startDate: LocalDate; endDate: LocalDate | null }[];
  counts: { new: number; duplicate: number; skipped: number; error: number };
  /**
   * EP-016 (D10): new debt payments and loans in the file. They import as plain movements, so
   * balances match, but no debt record is made; a backup restores debts in full.
   */
  debtMovements: number;
  /**
   * ADR-048 (D7): Returns of financed purchases in the file. Cash parts import as unlinked
   * refunds; parts off what is owed are skipped, so the source's debts, and its reported refunds
   * by those amounts, will not match after import. Per currency, posted rows only.
   */
  returns: { cashImported: CurrencyAmount[]; debtSkipped: CurrencyAmount[] };
}

const norm = (text: string) => text.normalize('NFKC').trim().toLocaleLowerCase('en');
const walletKeyOf = (name: string, currency: string) => `${norm(name)}|${currency}`;

/** Type, wallet, local date, amount and note: how a row without a known id is matched. */
function fingerprint(row: CsvRow): string {
  const currency = CURRENCY_CODES.find((c) => c === (row.currency ?? '').trim().toUpperCase());
  const minor = currency
    ? parseSignedAmountInput((row.amount ?? '').trim().replace(/^-/, ''), currency)
    : null;
  return [
    norm(row.type ?? ''),
    norm(row.wallet ?? ''),
    (row.local_date ?? '').trim(),
    minor === null ? (row.amount ?? '').trim() : String(minor),
    norm(row.note ?? ''),
  ].join('|');
}

function parseWhen(row: CsvRow, defaultZone: string): When | null {
  const zone = IanaTimeZoneSchema.safeParse(row.time_zone?.trim() || defaultZone);
  if (!zone.success) return null;
  try {
    const utc = row.date_utc?.trim() ?? '';
    if (utc !== '') {
      const parsed = UtcTimestampSchema.safeParse(new Date(utc).toISOString());
      if (!parsed.success || Number.isNaN(Date.parse(utc))) return null;
      return {
        occurredAt: parsed.data,
        occurredTz: zone.data,
        occurredLocalDate: localDateOf(parsed.data, zone.data),
      };
    }
    const local = LocalDateSchema.safeParse(row.local_date?.trim());
    if (!local.success) return null;
    // A day with no time is placed at noon, safely inside the day in every zone (ADR-005).
    const occurredAt = instantOf(`${local.data}T12:00`, zone.data);
    return { occurredAt, occurredTz: zone.data, occurredLocalDate: local.data };
  } catch (error) {
    if (error instanceof DomainError || error instanceof RangeError) return null;
    throw error;
  }
}

const yes = (value: string | undefined, fallback: boolean) => {
  const v = norm(value ?? '');
  if (v === '') return fallback;
  return v === 'yes' || v === 'true' || v === '1';
};

function positive(text: string | undefined, currency: CurrencyCode): number | null {
  const minor = parseSignedAmountInput(text ?? '', currency);
  return minor !== null && minor > 0 && !(text ?? '').trim().startsWith('-') ? minor : null;
}

/** Reads the file and works out what importing it would do. Writes nothing. */
export async function planImport(open: OpenProfile, text: string): Promise<ImportPlan> {
  if (text.trim() === '') throw new ImportFileError('empty', 'the file is empty');
  if (text.length > IMPORT_MAX_BYTES)
    throw new ImportFileError('tooLarge', 'the file is too large');
  let table: string[][];
  try {
    table = decodeCsv(text);
  } catch (error) {
    if (error instanceof CsvSyntaxError) {
      throw new ImportFileError('syntax', error.message, error.line);
    }
    throw error;
  }
  const [header = [], ...body] = table;
  const columns = header.map((h) => h.trim().toLowerCase());
  for (const required of ['type', 'wallet', 'currency', 'amount'] as const) {
    if (!columns.includes(required)) {
      throw new ImportFileError('columns', `missing column ${required}`);
    }
  }
  if (body.length > IMPORT_MAX_ROWS) throw new ImportFileError('tooLarge', 'too many rows');
  const rows: CsvRow[] = body.map((cells) => {
    const row: CsvRow = {};
    columns.forEach((name, i) => {
      if ((CSV_COLUMNS as readonly string[]).includes(name)) {
        row[name as keyof CsvRow] = cells[i] ?? '';
      }
    });
    return row;
  });

  const profile = (await open.session.profiles.get()) ?? open.profile;
  const data = await readExportData(open);
  const existingIds = new Set<string>([
    ...data.transactions.map((t) => t.id),
    ...data.transfers.map((t) => t.id),
    ...data.refunds.map((r) => r.id),
    ...data.movements.map((m) => m.id),
    ...data.entries.map((e) => e.id),
  ]);
  const existingPrints = new Set(exportRows(data, profile.locale).map(fingerprint));
  const liveWallets = data.wallets.filter((w) => w.deletedAt === null);
  const walletByName = new Map(liveWallets.map((w) => [norm(w.name), w]));
  const fileId = uuidV5(IMPORT_NAMESPACE, `file/${text}`);
  const categories = data.categories.filter((c) => c.deletedAt === null);

  const newWallets = new Map<string, ImportPlan['newWallets'][number]>();
  const newCategories = new Map<string, { kind: CategoryKind; path: string }>();
  const tagKeys = new Set((data.tags ?? []).map((t) => normalizeTagName(t.name)));
  const eventKeys = new Set((data.events ?? []).map((e) => norm(e.name)));
  const newTags = new Map<string, string>();
  const merchantKeys = new Set([...(data.merchantOf?.values() ?? [])].map(normalizeMerchantName));
  for (const m of await open.session.merchants.list())
    merchantKeys.add(normalizeMerchantName(m.name));
  const newMerchants = new Map<string, string>();
  // EP-040 (D8): people by name. Live, unarchived people can be named; an archived one, or a name
  // two people share, fails the row rather than making a duplicate.
  const peopleByName = new Map<string, number>();
  const archivedNames = new Set<string>();
  for (const p of data.people ?? []) {
    if (p.deletedAt !== null) continue;
    if (p.archivedAt !== null) archivedNames.add(norm(p.name));
    else peopleByName.set(norm(p.name), (peopleByName.get(norm(p.name)) ?? 0) + 1);
  }
  const newPeople = new Map<string, string>();
  const newEvents = new Map<string, ImportPlan['newEvents'][number]>();
  const seenIds = new Set<string>();
  /** A wallet name the file already uses with another currency. */
  const plannedOtherCurrency = (name: string, currency: CurrencyCode) =>
    [...newWallets.values()].some((w) => norm(w.name) === norm(name) && w.currency !== currency);
  const lines: ImportLine[] = rows.map((row, index) => {
    const line = index + 2;
    const type = norm(row.type ?? '');
    const base = {
      line,
      type,
      localDate: row.local_date ?? '',
      wallet: row.wallet ?? '',
      amount: row.amount ?? '',
      currency: row.currency ?? '',
      note: row.note ?? '',
    };
    const fail = (problem: ImportRowProblem): ImportLine => ({
      ...base,
      outcome: { kind: 'error', problem },
      op: null,
    });
    if (type === 'income_return') {
      return { ...base, outcome: { kind: 'skipped', reason: 'incomeReturn' }, op: null };
    }
    if (
      !['opening', 'adjustment', 'income', 'expense', 'transfer', 'refund', 'movement'].includes(
        type,
      )
    ) {
      return fail('type');
    }
    const currency = CURRENCY_CODES.find((c) => c === (row.currency ?? '').trim().toUpperCase());
    if (!currency) return fail('currency');
    const walletName = (row.wallet ?? '').trim();
    if (walletName === '' || walletName.length > 80) return fail('wallet');
    const existing = walletByName.get(norm(walletName));
    if (existing && existing.currency !== currency) return fail('walletCurrency');
    if (plannedOtherCurrency(walletName, currency)) return fail('walletCurrency');
    const when = parseWhen(row, profile.timeZone);
    if (!when) return fail('date');
    const note = (row.note ?? '').trim();
    if (note.length > 2000) return fail('note');
    const walletKey = walletKeyOf(walletName, currency);
    const ensureWallet = (openingMinor: number, walletType: WalletType) => {
      if (!existing && !newWallets.has(walletKey)) {
        newWallets.set(walletKey, {
          name: walletName,
          currency,
          type: walletType,
          openingMinor,
          opened: null,
        });
      }
    };
    const rowId = UuidSchema.safeParse((row.id ?? '').trim());
    const id = rowId.success ? rowId.data : uuidV5(IMPORT_NAMESPACE, `${fileId}/${line}`);
    const duplicate: ImportOutcome | null =
      rowId.success && (existingIds.has(rowId.data) || seenIds.has(rowId.data))
        ? { kind: 'duplicate', reason: 'sameId' }
        : existingPrints.has(fingerprint(row))
          ? { kind: 'duplicate', reason: 'sameValues' }
          : null;
    if (rowId.success) seenIds.add(rowId.data);
    const done = (op: Op): ImportLine => {
      if (['voided', 'void'].includes(norm(row.status ?? ''))) {
        return { ...base, outcome: { kind: 'skipped', reason: 'voided' }, op: null };
      }
      return { ...base, outcome: duplicate ?? { kind: 'new' }, op };
    };
    const wanted = (kind: CategoryKind, path: string) => {
      if (path !== '' && !findCategory(categories, kind, path, profile.locale)) {
        const [main = '', sub] = path.split(CATEGORY_PATH_SEPARATOR.trim()).map((p) => p.trim());
        if (!findCategory(categories, kind, main, profile.locale)) {
          newCategories.set(`${kind}|${norm(main)}`, { kind, path: main });
        }
        if (sub) {
          newCategories.set(`${kind}|${norm(main)}|${norm(sub)}`, {
            kind,
            path: `${main}${CATEGORY_PATH_SEPARATOR}${sub}`,
          });
        }
      }
    };

    if (type === 'opening') {
      const amountMinor = parseSignedAmountInput(row.amount ?? '', currency);
      if (amountMinor === null || (row.amount ?? '').trim() === '') return fail('amount');
      const walletType = WalletTypeSchema.safeParse(norm(row.wallet_type ?? '') || 'cash');
      if (existing) {
        return { ...base, outcome: { kind: 'skipped', reason: 'existingWallet' }, op: null };
      }
      ensureWallet(amountMinor, 'cash');
      const planned = newWallets.get(walletKey)!;
      planned.openingMinor = amountMinor;
      planned.type = walletType.success ? walletType.data : 'cash';
      planned.opened = when;
      return {
        ...base,
        outcome: { kind: 'new' },
        op: { type: 'opening', walletKey, amountMinor, when },
      };
    }
    if (type === 'adjustment') {
      const deltaMinor = parseSignedAmountInput(row.amount ?? '', currency);
      if (deltaMinor === null || deltaMinor === 0) return fail('amount');
      ensureWallet(0, 'cash');
      return done({
        type: 'adjustment',
        id,
        walletKey,
        deltaMinor,
        opening: norm(row.adjustment_kind ?? '') === 'openingcorrection',
        when,
      });
    }
    const amountMinor = positive(row.amount, currency);
    if (amountMinor === null) return fail('amount');
    if (type === 'income' || type === 'expense') {
      const category = (row.category ?? '').trim();
      const splitCell = (row.split ?? '').trim();
      let split: { category: string; amountMinor: number; note: string | null }[] | null = null;
      if (splitCell !== '') {
        if (category !== '') return fail('split');
        split = [];
        const seen = new Set<string>();
        let sum = 0;
        for (const line of splitFromText(splitCell) ?? []) {
          const lineMinor = positive(line.amount, currency);
          if (lineMinor === null || seen.has(norm(line.path))) return fail('split');
          seen.add(norm(line.path));
          sum += lineMinor;
          split.push({ category: line.path, amountMinor: lineMinor, note: line.note || null });
        }
        if (split.length < 2 || split.length > MAX_ALLOCATIONS || sum !== amountMinor) {
          return fail('split');
        }
      } else if (category === '') return fail('category');
      const priorityText = norm(row.priority ?? '');
      const priority = priorityText === '' ? null : PrioritySchema.safeParse(priorityText);
      if (priority !== null && !priority.success) return fail('priority');
      const tags = tagsFromText(row.tags ?? '');
      if (tags === null || tags.some((t) => cleanTagName(t).length > MAX_TAG_NAME)) {
        return fail('tags');
      }
      const eventName = (row.event ?? '').trim();
      if (eventName.length > 80) return fail('event');
      const merchantName = cleanName(row.merchant ?? '');
      if (merchantName.length > 80) return fail('merchant');
      const forCell = (row.for ?? '').trim();
      let forShares: ForShare[] = [];
      if (forCell !== '') {
        if (type !== 'expense') return fail('for');
        const parsed = parseFor(forCell, amountMinor, currency);
        if (parsed === null) return fail('for');
        for (const share of parsed) {
          const k = norm(share.name);
          if (share.name.trim() === '' || share.name.trim().length > 80) return fail('for');
          if (archivedNames.has(k) && !peopleByName.has(k)) return fail('for');
          if ((peopleByName.get(k) ?? 0) > 1) return fail('for');
        }
        forShares = parsed;
      }
      ensureWallet(0, 'cash');
      for (const share of forShares) {
        const k = norm(share.name);
        if (!peopleByName.has(k) && !newPeople.has(k)) newPeople.set(k, share.name.trim());
      }
      for (const tag of tags) {
        const k = normalizeTagName(tag);
        if (!tagKeys.has(k) && !newTags.has(k)) newTags.set(k, cleanTagName(tag));
      }
      const merchantKey = normalizeMerchantName(merchantName);
      if (merchantName !== '' && !merchantKeys.has(merchantKey) && !newMerchants.has(merchantKey)) {
        newMerchants.set(merchantKey, merchantName);
      }
      if (eventName !== '' && !eventKeys.has(norm(eventName))) {
        const date = when.occurredLocalDate;
        const planned = newEvents.get(norm(eventName));
        if (!planned) {
          newEvents.set(norm(eventName), { name: eventName, startDate: date, endDate: null });
        } else {
          const end = planned.endDate ?? planned.startDate;
          const start = date < planned.startDate ? date : planned.startDate;
          const last = date > end ? date : end;
          newEvents.set(norm(eventName), {
            name: planned.name,
            startDate: start,
            endDate: last === start ? null : last,
          });
        }
      }
      if (split === null) wanted(type, category);
      else for (const line of split) wanted(type, line.category);
      return done({
        type,
        id,
        walletKey,
        amountMinor,
        category,
        split,
        priority: type === 'expense' ? (priority?.data ?? 'normal') : null,
        note: note === '' ? null : note,
        affectsBalance: !yes(row.excluded_from_balance, false),
        inReports: yes(row.in_reports, true),
        tags,
        event: eventName === '' ? null : eventName,
        merchant: merchantName === '' ? null : merchantName,
        forShares,
        when,
      });
    }
    if (type === 'transfer') {
      const toName = (row.to_wallet ?? '').trim();
      const toCurrency = CURRENCY_CODES.find(
        (c) => c === ((row.to_currency ?? '').trim().toUpperCase() || currency),
      );
      if (toName === '' || norm(toName) === norm(walletName) || !toCurrency)
        return fail('toWallet');
      const toExisting = walletByName.get(norm(toName));
      if (toExisting && toExisting.currency !== toCurrency) return fail('walletCurrency');
      if (plannedOtherCurrency(toName, toCurrency)) return fail('walletCurrency');
      const toAmountMinor =
        toCurrency === currency && (row.to_amount ?? '').trim() === ''
          ? amountMinor
          : positive(row.to_amount, toCurrency);
      if (toAmountMinor === null || (toCurrency === currency && toAmountMinor !== amountMinor)) {
        return fail('toAmount');
      }
      const rateText = (row.rate ?? '').trim();
      if (rateText !== '' && !DecimalRateSchema.safeParse(rateText).success) return fail('rate');
      const feeText = (row.fee ?? '').trim();
      const feeMinor = feeText === '' ? null : positive(feeText, currency);
      if (feeText !== '' && feeMinor === null) return fail('fee');
      ensureWallet(0, 'cash');
      const toKey = walletKeyOf(toName, toCurrency);
      if (!toExisting && !newWallets.has(toKey)) {
        newWallets.set(toKey, {
          name: toName,
          currency: toCurrency,
          type: 'cash',
          openingMinor: 0,
          opened: null,
        });
      }
      return done({
        type: 'transfer',
        id,
        walletKey,
        toWalletKey: toKey,
        amountMinor,
        toAmountMinor,
        rate: toCurrency === currency ? null : rateText === '' ? null : rateText,
        feeMinor,
        note: note === '' ? null : note,
        when,
      });
    }
    if (type === 'refund') {
      // ADR-048 (D7): a refund off what is owed has no debt to apply to here; it is counted as
      // skipped, never imported, and nothing of it is written.
      const allocation = norm(row.allocation ?? '');
      if (allocation === 'debt') {
        const voided = ['voided', 'void'].includes(norm(row.status ?? ''));
        return {
          ...base,
          outcome: { kind: 'skipped', reason: voided ? 'voided' : 'appliesToDebt' },
          op: null,
        };
      }
      if (allocation === 'wallet') {
        // ADR-048 (D7, owner 2026-12-09): the cash part of a Return, as an unlinked refund in the
        // purchase's category. Linked, it would take the imported purchase's "excluded from
        // balance" flag (ADR-025) and the cash would never reach the wallet's balance.
        const category = (row.category ?? '').trim();
        if (category === '') return fail('category');
        const otherCurrency =
          ((row.applied_currency ?? '').trim().toUpperCase() || currency) !== currency;
        ensureWallet(0, 'cash');
        wanted('expense', category);
        const line = done({
          type: 'refund',
          id,
          walletKey,
          amountMinor,
          originalId: null,
          category,
          appliedMinor: null,
          rate: null,
          note: note === '' ? null : note,
          when,
        });
        return {
          ...line,
          notice: otherCurrency ? 'unlinkedCashReturnOtherCurrency' : 'unlinkedCashReturn',
        };
      }
      const original = (row.original_id ?? '').trim();
      const originalId = original === '' ? null : UuidSchema.safeParse(original);
      if (originalId !== null && !originalId.success) return fail('original');
      const category = (row.category ?? '').trim();
      if (originalId === null && category === '') return fail('category');
      const appliedCurrency = CURRENCY_CODES.find(
        (c) => c === ((row.applied_currency ?? '').trim().toUpperCase() || currency),
      );
      if (!appliedCurrency) return fail('applied');
      const appliedMinor =
        appliedCurrency === currency ? null : positive(row.applied_amount, appliedCurrency);
      if (appliedCurrency !== currency && appliedMinor === null) return fail('applied');
      const rateText = (row.rate ?? '').trim();
      if (rateText !== '' && !DecimalRateSchema.safeParse(rateText).success) return fail('rate');
      ensureWallet(0, 'cash');
      if (originalId === null) wanted('expense', category);
      return done({
        type: 'refund',
        id,
        walletKey,
        amountMinor,
        originalId: originalId?.data ?? null,
        category,
        appliedMinor,
        rate: appliedCurrency === currency || rateText === '' ? null : rateText,
        note: note === '' ? null : note,
        when,
      });
    }
    const purpose = MovementPurposeSchema.safeParse((row.purpose ?? '').trim());
    if (!purpose.success) return fail('purpose');
    ensureWallet(0, 'cash');
    return done({
      type: 'movement',
      id,
      walletKey,
      amountMinor,
      purpose: purpose.data,
      note: note === '' ? null : note,
      when,
    });
  });

  const counts = { new: 0, duplicate: 0, skipped: 0, error: 0 };
  for (const l of lines) {
    if (l.outcome.kind === 'new') counts.new++;
    else if (l.outcome.kind === 'duplicate') counts.duplicate++;
    else if (l.outcome.kind === 'skipped') counts.skipped++;
    else counts.error++;
  }
  return {
    fileId,
    lines,
    newWallets: [...newWallets.values()],
    newCategories: [...newCategories.values()],
    newTags: [...newTags.values()],
    newMerchants: [...newMerchants.values()],
    newPeople: [...newPeople.values()],
    newEvents: [...newEvents.values()],
    counts,
    returns: {
      cashImported: sumByCurrency(
        lines.filter((l) => l.outcome.kind === 'new' && l.notice !== undefined),
      ),
      debtSkipped: sumByCurrency(
        lines.filter((l) => l.outcome.kind === 'skipped' && l.outcome.reason === 'appliesToDebt'),
      ),
    },
    debtMovements: lines.filter(
      (l) =>
        l.outcome.kind === 'new' && l.op?.type === 'movement' && l.op.purpose.startsWith('DEBT_'),
    ).length,
  };
}

function findCategory(
  categories: readonly Category[],
  kind: CategoryKind,
  path: string,
  locale: 'en' | 'ar',
): Category | null {
  const names = (c: Category) =>
    new Set([
      norm(categoryName(c, locale)),
      norm(categoryName(c, 'en')),
      norm(categoryName(c, 'ar')),
    ]);
  const [main = '', sub] = path.split(CATEGORY_PATH_SEPARATOR.trim()).map((p) => p.trim());
  const mainCategory = categories.find(
    (c) => c.kind === kind && c.parentId === null && names(c).has(norm(main)),
  );
  if (!mainCategory || !sub) return mainCategory ?? null;
  return (
    categories.find(
      (c) => c.kind === kind && c.parentId === mainCategory.id && names(c).has(norm(sub)),
    ) ?? null
  );
}

export interface ImportResult {
  imported: number;
  /** Rows the ledger refused, with its error code. */
  failed: { line: number; code: string }[];
}

const codeOf = (error: unknown): string =>
  typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string'
    ? error.code
    : 'INTERNAL_ERROR';

/**
 * Imports the plan's new rows, and the duplicate lines in `alsoImport`, oldest first. Each row
 * is one command with a key derived from its id, so running this again posts nothing twice. A
 * row the ledger refuses is reported and the rest go on.
 */
export async function applyImport(
  deps: AppDeps,
  open: OpenProfile,
  plan: ImportPlan,
  alsoImport: ReadonlySet<number> = new Set(),
): Promise<ImportResult> {
  const { session } = open;
  const profile = (await session.profiles.get()) ?? open.profile;
  const key = (name: string) => uuidV5(IMPORT_NAMESPACE, `key/${name}`);
  const chosen = plan.lines.filter(
    (l) =>
      l.op !== null &&
      (l.outcome.kind === 'new' || (l.outcome.kind === 'duplicate' && alsoImport.has(l.line))),
  );
  // A duplicate imported anyway gets an id of its own, so it is a new record rather than a
  // replay of the one it matched; importing it again replays this id.
  const idOf = (l: ImportLine, id: Uuid) =>
    l.outcome.kind === 'duplicate'
      ? uuidV5(IMPORT_NAMESPACE, `${plan.fileId}/${l.line}/again`)
      : id;
  chosen.sort((a, b) => {
    const at = (l: ImportLine) => (l.op && 'when' in l.op ? l.op.when.occurredAt : '');
    const rank = (l: ImportLine) => (l.op?.type === 'opening' ? 0 : 1);
    return at(a) < at(b) ? -1 : at(a) > at(b) ? 1 : rank(a) - rank(b) || a.line - b.line;
  });

  // Wallets: existing by name, then the planned new ones, opened at their opening row's date
  // or at the first row that uses them.
  const wallets = new Map(
    (await session.wallets.list({ includeArchived: true })).map((w) => [
      walletKeyOf(w.name, w.currency),
      w,
    ]),
  );
  const failed: ImportResult['failed'] = [];
  let imported = 0;
  const walletId = async (walletKey: string, when: When): Promise<Uuid> => {
    const found = wallets.get(walletKey);
    if (found) return found.id;
    const planned = plan.newWallets.find((w) => walletKeyOf(w.name, w.currency) === walletKey);
    if (!planned) throw Object.assign(new Error('wallet not planned'), { code: 'NOT_FOUND' });
    const wallet = await session.wallets.create(
      {
        name: planned.name,
        currency: planned.currency,
        type: planned.type,
        icon: null,
        openingMinor: planned.openingMinor,
        ...(planned.opened ?? when),
      },
      key(`wallet/${plan.fileId}/${walletKey}`),
    );
    wallets.set(walletKey, wallet);
    return wallet.id;
  };

  let categories = await session.categories.list({ includeArchived: true });
  const categoryId = async (kind: CategoryKind, path: string): Promise<Uuid> => {
    const found = findCategory(categories, kind, path, profile.locale);
    if (found) return found.id;
    const [main = '', sub] = path.split(CATEGORY_PATH_SEPARATOR.trim()).map((p) => p.trim());
    let parent = findCategory(categories, kind, main, profile.locale);
    if (!parent) {
      parent = await session.categories.create({ kind, name: main });
      categories = [...categories, parent];
    }
    if (!sub) return parent.id;
    const child = await session.categories.create({ kind, name: sub, parentId: parent.id });
    categories = [...categories, child];
    return child.id;
  };
  const feeCategoryId = categories.find((c) => c.seedKey === FEES_CATEGORY_KEY)?.id ?? null;
  // EP-039 (D7): tags by name, made when missing (D4: the same name gives the same tag), and
  // events by name, the planned ones made once with an id from the file.
  const tagIdOf = async (name: string): Promise<Uuid> => (await session.tags.create(name)).id;
  const eventsByName = new Map(
    (await session.events.list()).map((e) => [norm(e.name), e.id] as const),
  );
  const eventIdOf = async (name: string): Promise<Uuid> => {
    const found = eventsByName.get(norm(name));
    if (found) return found;
    const planned = plan.newEvents.find((e) => norm(e.name) === norm(name));
    const event = await session.events.create(
      uuidV5(IMPORT_NAMESPACE, `event/${plan.fileId}/${norm(name)}`),
      {
        name: planned?.name ?? name,
        startDate: planned?.startDate ?? '1970-01-01',
        endDate: planned?.endDate ?? null,
        note: null,
        budgetMinor: null,
        budgetCurrency: null,
      },
    );
    eventsByName.set(norm(name), event.id);
    return event.id;
  };

  // EP-040 (D8): people by name, made when missing with an id from the profile and the name, so a
  // repeated import, or two files naming the same person, finds the same one.
  const peopleIds = new Map<string, Uuid>();
  for (const p of await session.people.list()) {
    if (p.archivedAt === null && !peopleIds.has(norm(p.name))) peopleIds.set(norm(p.name), p.id);
  }
  const personIdOf = async (name: string): Promise<Uuid> => {
    const found = peopleIds.get(norm(name));
    if (found) return found;
    const person = await session.people.create(
      uuidV5(IMPORT_NAMESPACE, `person/${session.profileId}/${norm(name)}`),
      { name: name.trim(), phone: null, note: null, groupKey: null, customGroup: null },
    );
    peopleIds.set(norm(name), person.id);
    return person.id;
  };

  for (const l of chosen) {
    const op = l.op as Op;
    try {
      if (op.type === 'opening') {
        await walletId(op.walletKey, op.when);
      } else if (op.type === 'adjustment') {
        const id = await walletId(op.walletKey, op.when);
        const detail = await walletDetail(open, id);
        if (op.opening) {
          await session.wallets.correctOpening(
            id,
            detail.openingMinor + op.deltaMinor,
            key(idOf(l, op.id)),
          );
        } else {
          await session.wallets.adjustBalance(
            id,
            detail.balanceMinor + op.deltaMinor,
            op.when,
            key(idOf(l, op.id)),
          );
        }
      } else if (op.type === 'income' || op.type === 'expense') {
        const id = idOf(l, op.id);
        // One at a time, so a category the file needs is created once.
        let allocations: Allocation[] | null = null;
        if (op.split !== null) {
          allocations = [];
          for (const line of op.split) {
            allocations.push({
              categoryId: await categoryId(op.type, line.category),
              amountMinor: line.amountMinor,
              note: line.note,
            });
          }
        }
        const recorded = await session.transactions.record(
          {
            transactionId: id,
            kind: op.type,
            walletId: await walletId(op.walletKey, op.when),
            categoryId: op.split === null ? await categoryId(op.type, op.category) : null,
            ...(allocations === null ? {} : { allocations }),
            amountMinor: op.amountMinor,
            note: op.note,
            priority: op.priority,
            affectsBalance: op.affectsBalance,
            inReports: op.inReports,
            ...op.when,
          },
          key(id),
        );
        if (op.tags.length > 0 || op.event !== null) {
          const tagIds: Uuid[] = [];
          for (const name of op.tags) tagIds.push(await tagIdOf(name));
          await setTransactionLabels(
            deps,
            open,
            id,
            { tagIds, eventId: op.event === null ? null : await eventIdOf(op.event) },
            { at: recorded.createdAt },
          );
        }
        if (op.merchant !== null) {
          // ADR-053: the same name gives the same merchant, made if missing.
          const merchant = await session.merchants.create({
            name: op.merchant,
            note: null,
            rating: null,
          });
          await setTransactionMerchant(deps, open, id, merchant.id, { at: recorded.createdAt });
        }
        if (op.forShares.length > 0) {
          const lines = [];
          for (const share of op.forShares) {
            lines.push({
              personId: await personIdOf(share.name),
              shareBp: share.shareBp,
              shareMinor: share.shareMinor,
            });
          }
          await setTransactionAttribution(deps, open, id, lines, { at: recorded.createdAt });
        }
      } else if (op.type === 'transfer') {
        const id = idOf(l, op.id);
        const sourceWalletId = await walletId(op.walletKey, op.when);
        const destinationWalletId = await walletId(op.toWalletKey, op.when);
        const source = [...wallets.values()].find((w) => w.id === sourceWalletId)!;
        const destination = [...wallets.values()].find((w) => w.id === destinationWalletId)!;
        let rate = op.rate;
        if (rate === null && source.currency !== destination.currency) {
          rate = deriveTransferRate(
            { currency: source.currency, amountMinor: op.amountMinor },
            { currency: destination.currency, amountMinor: op.toAmountMinor },
            {
              source: currencyInfo(source.currency).exponent,
              destination: currencyInfo(destination.currency).exponent,
            },
          );
        }
        if (op.feeMinor !== null && feeCategoryId === null) {
          throw Object.assign(new Error('no fee category'), { code: 'VALIDATION_ERROR' });
        }
        await session.transactions.recordTransfer(
          {
            transferId: id,
            sourceWalletId,
            destinationWalletId,
            sourceAmountMinor: op.amountMinor,
            destinationAmountMinor: op.toAmountMinor,
            rate,
            note: op.note,
            fee:
              op.feeMinor === null
                ? null
                : {
                    transactionId: uuidV5(IMPORT_NAMESPACE, `fee/${id}`),
                    amountMinor: op.feeMinor,
                    categoryId: feeCategoryId as Uuid,
                  },
            ...op.when,
          },
          key(id),
        );
      } else if (op.type === 'refund') {
        const id = idOf(l, op.id);
        await session.refunds.record(
          {
            refundId: id,
            walletId: await walletId(op.walletKey, op.when),
            amountMinor: op.amountMinor,
            originalTransactionId: op.originalId,
            categoryId: op.originalId === null ? await categoryId('expense', op.category) : null,
            appliedAmountMinor: op.appliedMinor,
            rate: op.rate,
            rateDate: op.rate === null ? null : op.when.occurredLocalDate,
            note: op.note,
            ...op.when,
          },
          key(id),
        );
      } else if (op.type === 'movement') {
        const id = idOf(l, op.id);
        await session.movements.record(
          {
            movementId: id,
            walletId: await walletId(op.walletKey, op.when),
            purpose: op.purpose,
            amountMinor: op.amountMinor,
            subject: null,
            note: op.note,
            ...op.when,
          },
          key(id),
        );
      }
      imported++;
    } catch (error) {
      if (error instanceof DomainError || codeOf(error) !== 'INTERNAL_ERROR') {
        failed.push({ line: l.line, code: codeOf(error) });
      } else {
        throw error;
      }
    }
  }
  deps.events.emit(['wallets', 'ledger', 'transactions', 'categories', 'tags', 'events']);
  return { imported, failed };
}

/** Totals of the lines' amounts per currency, in file order of first appearance. */
function sumByCurrency(lines: readonly ImportLine[]): CurrencyAmount[] {
  const totals = new Map<CurrencyCode, number>();
  for (const l of lines) {
    const currency = CURRENCY_CODES.find((c) => c === l.currency.trim().toUpperCase());
    if (!currency) continue;
    const minor = parseSignedAmountInput(l.amount.trim().replace(/^-/, ''), currency);
    if (minor === null) continue;
    totals.set(currency, checkedAdd(totals.get(currency) ?? 0, minor));
  }
  return [...totals].map(([currency, amountMinor]) => ({ currency, amountMinor }));
}
