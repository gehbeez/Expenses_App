// S06 wallet list and S07 wallet detail (EP-009). Balances are always derived from the
// ledger entries; screens never compute or store them (AGENTS.md).
import {
  CurrencyCodeSchema,
  looksLikeFullNumber,
  WalletTypeSchema,
  type CurrencyCode,
  type LedgerEntry,
  type ReminderDays,
  type Uuid,
  type Wallet,
  type WalletDetails,
  type WalletType,
} from '@expense-planner/contracts';
import {
  amountsOwed,
  adjustmentKindOf,
  checkedAdd,
  localDateOf,
  openingBalance,
  balanceFromDayTotals,
  walletBalance,
  walletHoldings,
  type CombinedEstimate,
} from '@expense-planner/domain';

export { walletBalanceView, type WalletBalanceView } from '@expense-planner/domain';
import { currencyDecimals, parseSignedAmountInput } from './amountInput.ts';
import type { AppDeps, OpenProfile } from './onboarding.ts';
import { walletsEstimate } from './rates.ts';

export type WalletField =
  | 'name'
  | 'type'
  | 'currency'
  | 'amount'
  | 'accountLast4'
  | 'details'
  /** EP-041: the S07 bank and credit fields, so the form marks the one at fault. */
  | 'bankName'
  | 'creditLimit'
  | 'statementDay'
  | 'paymentDueDay';

/**
 * Why a wallet action did not happen. `conflict`: the wallet changed elsewhere since the
 * screen loaded (ADR-007); `inUse`: it has financial history, so it can only be archived;
 * `upgradeRequired`: a newer app wrote it, so this one cannot change it (ADR-018).
 */
export type WalletProblem =
  | WalletField
  | 'conflict'
  | 'inUse'
  | 'notFound'
  | 'upgradeRequired'
  /** EP-041: a type change the wallet's cards do not allow (ADR-032). */
  | 'cardsOfOtherKind';

export class WalletError extends Error {
  constructor(
    readonly problem: WalletProblem,
    message: string,
  ) {
    super(message);
    this.name = 'WalletError';
  }
}

const codeOf = (error: unknown): unknown =>
  typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;

/** Turns storage errors into problems the screens explain. */
async function guarded<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    const code = codeOf(error);
    if (code === 'UPGRADE_REQUIRED') throw new WalletError('upgradeRequired', String(error));
    if (code === 'VERSION_CONFLICT') throw new WalletError('conflict', String(error));
    if (code === 'NOT_FOUND') throw new WalletError('notFound', String(error));
    if (code === 'VALIDATION_ERROR' && /cards of another kind/.test(String(error))) {
      throw new WalletError('cardsOfOtherKind', String(error));
    }
    if (code === 'VALIDATION_ERROR' && /invalid wallet_details record/.test(String(error))) {
      throw new WalletError('details', String(error));
    }
    throw error;
  }
}

export interface WalletSummary {
  wallet: Wallet;
  balanceMinor: number;
}

export interface CurrencyTotal {
  currency: CurrencyCode;
  /** Keeps its value with or without credit wallets (ADR-026). */
  totalMinor: number;
  /** What this currency's credit wallets owe; null when it has none. */
  owedMinor: number | null;
  /**
   * Available cash in this currency, as Home's Balances figure (`walletHoldings`, §8):
   * active cash and bank wallets and classified `other` wallets, never credit or restricted.
   */
  availableCashMinor: number;
  /**
   * EP-043: of this currency's total, the balances of wallets tracked as investments (ADR-031),
   * which Available cash leaves out; null when none is tracked.
   */
  investmentMinor: number | null;
}

export interface WalletOverview {
  active: WalletSummary[];
  archived: WalletSummary[];
  /** Deleted wallets, newest deletion first, for restoring (EP-007). */
  deleted: Wallet[];
  /** One total per currency; archived wallets count, deleted ones do not (EP-007). */
  totals: CurrencyTotal[];
  /** The totals combined in the base currency at the user's rates, as an estimate (EP-030). */
  estimate: CombinedEstimate;
}

/** S06: every wallet with its balance from the ledger, and totals per currency. */
export async function walletOverview(open: OpenProfile): Promise<WalletOverview> {
  const { session } = open;
  const wallets = await session.wallets.list({ includeArchived: true });
  const dayTotals = await session.wallets.dayTotals();
  const summaries: WalletSummary[] = wallets.map((wallet) => ({
    wallet,
    balanceMinor: balanceFromDayTotals(dayTotals, wallet.id),
  }));
  const owed = amountsOwed(summaries);
  const totals = new Map<CurrencyCode, number>();
  for (const { wallet, balanceMinor } of summaries) {
    totals.set(wallet.currency, checkedAdd(totals.get(wallet.currency) ?? 0, balanceMinor));
  }
  return {
    active: summaries.filter((s) => s.wallet.archivedAt === null),
    archived: summaries.filter((s) => s.wallet.archivedAt !== null),
    deleted: await session.wallets.listDeleted(),
    totals: [...totals].map(([currency, totalMinor]) => {
      const holdings = walletHoldings(wallets, dayTotals, currency);
      return {
        currency,
        totalMinor,
        owedMinor: owed.get(currency) ?? null,
        availableCashMinor: holdings.availableCashMinor,
        investmentMinor: holdings.investmentMinor,
      };
    }),
    estimate: await walletsEstimate(
      open,
      [...totals].map(([currency, amountMinor]) => ({ currency, amountMinor })),
    ),
  };
}

export type HistoryKind =
  | 'opening'
  | 'openingCorrection'
  | 'reconcile'
  | 'posting'
  | 'reversal'
  /** ADR-025: its own labelled row, opening the refund's S05. */
  | 'refund'
  /** ADR-049 (EP-113): a paid charge on money lent given back; opens its S05. */
  | 'incomeReturn'
  /** Capital movements (ADR-019): a labelled row, with no link until their modules exist. */
  | 'debtLend'
  | 'debtBorrow'
  | 'debtRepaymentIn'
  | 'debtRepaymentOut'
  | 'assetBuy'
  | 'assetSell'
  | 'holdingBuy'
  | 'holdingSell'
  /** Written by a newer app (ADR-018): it counts in the balance but has no label or link. */
  | 'other';

export interface HistoryItem {
  entry: LedgerEntry;
  kind: HistoryKind;
  /** The record S05 opens for this entry; null when there is none to open. */
  link: { type: 'transaction' | 'transfer' | 'refund'; id: Uuid } | null;
  /** Balance after this entry; entries excluded from the balance leave it unchanged. */
  runningMinor: number;
  /** EP-016: the debt a debt movement belongs to; S07 links the row to it. */
  debtId: Uuid | null;
  /** EP-042: the asset an asset movement bought or sold; S07 links the row to it. */
  assetId: Uuid | null;
  /** EP-043: the gold holding a holding movement bought or sold; S07 links the row to it. */
  holdingId: Uuid | null;
}

export interface WalletDetail {
  wallet: Wallet;
  balanceMinor: number;
  /** OPENING plus opening corrections (EP-009). */
  openingMinor: number;
  /** Newest first. */
  history: HistoryItem[];
  /** True when transactions use the wallet: it can be archived but not deleted. */
  inUse: boolean;
}

const SOURCE_TYPES: ReadonlySet<string> = new Set([
  'wallet',
  'transaction',
  'transfer',
  'movement',
  'refund',
]);

function kindOf(entry: LedgerEntry): HistoryKind {
  if (!SOURCE_TYPES.has(entry.sourceType)) return 'other';
  switch (entry.entryType) {
    case 'OPENING':
      return 'opening';
    case 'ADJUSTMENT':
      return adjustmentKindOf(entry) === 'openingCorrection' ? 'openingCorrection' : 'reconcile';
    case 'POSTING':
      return 'posting';
    case 'REVERSAL':
      return 'reversal';
    case 'REFUND':
      return 'refund';
    case 'INCOME_RETURN':
      return 'incomeReturn';
    case 'DEBT_LEND':
      return 'debtLend';
    case 'DEBT_BORROW':
      return 'debtBorrow';
    case 'DEBT_REPAYMENT_IN':
      return 'debtRepaymentIn';
    case 'DEBT_REPAYMENT_OUT':
      return 'debtRepaymentOut';
    case 'ASSET_BUY':
      return 'assetBuy';
    case 'ASSET_SELL':
      return 'assetSell';
    case 'HOLDING_BUY':
      return 'holdingBuy';
    case 'HOLDING_SELL':
      return 'holdingSell';
    default:
      return 'other';
  }
}

function linkOf(entry: LedgerEntry, kind: HistoryKind): HistoryItem['link'] {
  if (kind === 'other' || entry.sourceType === 'wallet' || entry.sourceType === 'movement') {
    return null;
  }
  return {
    type:
      entry.sourceType === 'transfer'
        ? 'transfer'
        : entry.sourceType === 'refund'
          ? 'refund'
          : 'transaction',
    id: entry.sourceId,
  };
}

/** S07: the wallet, its balance and opening balance, and its history with running balance. */
export async function walletDetail({ session }: OpenProfile, id: Uuid): Promise<WalletDetail> {
  const wallet = await session.wallets.get(id);
  if (!wallet) throw new WalletError('notFound', `wallet ${id} not found`);
  const entries = await session.wallets.entries(id);
  const movements = await session.movements.listForWallet(id);
  const debtOf = new Map(
    movements.flatMap((m) => (m.subject?.type === 'debt' ? [[m.id, m.subject.id] as const] : [])),
  );
  const assetOf = new Map(
    movements.flatMap((m) => (m.subject?.type === 'asset' ? [[m.id, m.subject.id] as const] : [])),
  );
  const holdingOf = new Map(
    movements.flatMap((m) =>
      m.subject?.type === 'holding' ? [[m.id, m.subject.id] as const] : [],
    ),
  );
  let running = 0;
  const history = entries.map((entry): HistoryItem => {
    if (entry.affectsBalance) running = checkedAdd(running, entry.deltaMinor);
    const kind = kindOf(entry);
    return {
      entry,
      kind,
      link: linkOf(entry, kind),
      runningMinor: running,
      debtId: entry.sourceType === 'movement' ? (debtOf.get(entry.sourceId) ?? null) : null,
      assetId: entry.sourceType === 'movement' ? (assetOf.get(entry.sourceId) ?? null) : null,
      holdingId: entry.sourceType === 'movement' ? (holdingOf.get(entry.sourceId) ?? null) : null,
    };
  });
  return {
    wallet,
    balanceMinor: walletBalance(entries, id),
    openingMinor: openingBalance(entries, id),
    history: history.reverse(),
    inUse: await session.wallets.inUse(id),
  };
}

export interface WalletForm {
  name: string;
  type: string;
  currency: string;
  /** Signed, as typed; empty means zero. */
  openingBalance: string;
}

/** First problem in the S07 create form, or null. */
export function walletFormError(form: WalletForm): WalletField | null {
  const name = form.name.trim();
  if (name === '' || name.length > 80) return 'name';
  if (!WalletTypeSchema.safeParse(form.type).success) return 'type';
  const currency = CurrencyCodeSchema.safeParse(form.currency);
  if (!currency.success) return 'currency';
  if (parseSignedAmountInput(form.openingBalance, currency.data) === null) return 'amount';
  return null;
}

/**
 * S07 create mode: the wallet and its OPENING entry in one commit. `idempotencyKey` comes
 * from the form, so a repeated tap returns the same wallet.
 */
export async function createWallet(
  deps: AppDeps,
  { session, profile }: OpenProfile,
  form: WalletForm,
  idempotencyKey: Uuid,
): Promise<Wallet> {
  const problem = walletFormError(form);
  if (problem) throw new WalletError(problem, `invalid ${problem}`);
  const currency = form.currency as CurrencyCode;
  const now = deps.clock.now();
  const wallet = await guarded(() =>
    session.wallets.create(
      {
        name: form.name.trim(),
        currency,
        type: form.type as WalletType,
        icon: null,
        openingMinor: parseSignedAmountInput(form.openingBalance, currency) ?? 0,
        occurredAt: now,
        occurredTz: profile.timeZone,
        occurredLocalDate: localDateOf(now, profile.timeZone),
      },
      idempotencyKey,
    ),
  );
  deps.events.emit(['wallets', 'ledger']);
  return wallet;
}

/** Wallet classification (ADR-026) as the S07 edit form shows it; absent fields are false. */
export interface WalletClassification {
  includeInAvailableCash: boolean;
  isRestricted: boolean;
}

/**
 * The classification a form offers for a wallet type: credit wallets have none, and only
 * `other` wallets choose whether they count as available cash (ADR-026, EP-051 D1).
 */
export function walletClassificationOptions(type: string): {
  includeInAvailableCash: boolean;
  isRestricted: boolean;
} {
  return { includeInAvailableCash: type === 'other', isRestricted: type !== 'credit' };
}

export function walletClassificationOf(wallet: Wallet): WalletClassification {
  return {
    includeInAvailableCash: wallet.includeInAvailableCash === true,
    isRestricted: wallet.isRestricted === true,
  };
}

/**
 * Renames a wallet, changes its type or its classification; the currency never changes
 * (S07). A classification change posts nothing and changes no balance. A field the form does
 * not offer for the new type is stored as false only if the wallet already had it, so a
 * save of an untouched wallet adds no fields.
 */
export async function updateWallet(
  deps: AppDeps,
  { session }: OpenProfile,
  wallet: Wallet,
  changes: { name: string; type: string } & Partial<WalletClassification> & {
      details?: WalletDetailsInput;
    },
): Promise<Wallet> {
  const name = changes.name.trim();
  if (name === '' || name.length > 80) throw new WalletError('name', 'invalid name');
  const type = WalletTypeSchema.safeParse(changes.type);
  if (!type.success) throw new WalletError('type', 'invalid type');
  const details =
    changes.details === undefined
      ? {}
      : detailChanges(await session.walletDetails.get(wallet.id), type.data, changes.details);
  const offered = walletClassificationOptions(type.data);
  const current = walletClassificationOf(wallet);
  const field = (key: keyof WalletClassification) => {
    const next = offered[key] ? (changes[key] ?? current[key]) : false;
    return next === current[key] ? {} : { [key]: next };
  };
  const updated = await guarded(() =>
    session.wallets.update(
      wallet.id,
      {
        name,
        type: type.data,
        ...field('includeInAvailableCash'),
        ...field('isRestricted'),
      },
      wallet.version,
    ),
  );
  // Option A (2026-12-12): the details are their own record, so the wallet record keeps the shape
  // older apps read. They are checked above, before the wallet is written; a type change away from
  // credit already cleared the terms in the wallet's own transaction.
  if (Object.keys(details).length > 0) {
    await guarded(() => session.walletDetails.set(wallet.id, details));
  }
  deps.events.emit(['wallets']);
  return updated;
}

/** EP-041: a wallet's bank details and credit terms, or null when it has none. */
export async function walletDetailsOf(
  { session }: Pick<OpenProfile, 'session'>,
  walletId: Uuid,
): Promise<WalletDetails | null> {
  const wallet = await session.wallets.get(walletId);
  const details = await session.walletDetails.get(walletId);
  if (!wallet || !details) return null;
  // Credit terms count only while the wallet is a credit wallet: an older app can change the type
  // without knowing the details record.
  return wallet.type === 'credit'
    ? details
    : {
        ...details,
        creditLimitMinor: null,
        statementDay: null,
        paymentDueDay: null,
        dueReminderDaysBefore: null,
      };
}

/**
 * EP-041 (ADR-032 as amended): a wallet's bank details and credit terms, as the S07 form gives them.
 * Null clears a field. Credit terms exist only on a credit wallet; at most four account digits.
 */
export interface WalletDetailsInput {
  bankName?: string | null;
  accountLast4?: string | null;
  creditLimitMinor?: number | null;
  statementDay?: number | null;
  paymentDueDay?: number | null;
  dueReminderDaysBefore?: ReminderDays | null;
}

const CREDIT_TERMS = [
  'creditLimitMinor',
  'statementDay',
  'paymentDueDay',
  'dueReminderDaysBefore',
] as const;

/**
 * The detail fields that change. A field the form leaves out, or sets to what is stored, adds
 * nothing, so an untouched save writes no new field (ADR-018). Changing a wallet away from credit
 * clears its credit terms.
 */
function detailChanges(
  current: WalletDetails | null,
  type: Wallet['type'],
  details: WalletDetailsInput | undefined,
): WalletDetailsInput {
  const result: Record<string, unknown> = {};
  const stored: Record<string, unknown> = { ...current };
  for (const [key, value] of Object.entries(details ?? {}) as [string, unknown][]) {
    if (value === undefined) continue;
    const next: unknown = typeof value === 'string' ? value.trim() || null : value;
    if (CREDIT_TERMS.includes(key as (typeof CREDIT_TERMS)[number]) && type !== 'credit') {
      if (next !== null) throw new WalletError('type', `${key} only on a credit wallet`);
    }
    if ((stored[key] ?? null) !== next) result[key] = next;
  }
  if (typeof result.accountLast4 === 'string' && !/^[0-9]{4}$/.test(result.accountLast4)) {
    throw new WalletError('accountLast4', 'last four digits only');
  }
  // Checked before the wallet is written, so a refused bank name changes nothing (ADR-032).
  const bank = result.bankName;
  if (typeof bank === 'string' && (bank.length > 60 || looksLikeFullNumber(bank))) {
    throw new WalletError('bankName', 'never a full account number');
  }
  return result;
}

/** The S07 form's bank and credit fields as typed (EP-041). Empty text clears a field. */
export interface WalletDetailsForm {
  bankName: string;
  accountLast4: string;
  creditLimit: string;
  statementDay: string;
  paymentDueDay: string;
  dueReminderDaysBefore: ReminderDays | null;
}

export function walletDetailsFormOf(
  details: WalletDetails | null,
  wallet: Wallet,
): WalletDetailsForm {
  const digits = currencyDecimals(wallet.currency);
  const limit = details?.creditLimitMinor ?? null;
  const padded = limit === null ? '' : String(limit).padStart(digits + 1, '0');
  return {
    bankName: details?.bankName ?? '',
    accountLast4: details?.accountLast4 ?? '',
    creditLimit:
      limit === null
        ? ''
        : digits === 0
          ? padded
          : `${padded.slice(0, -digits)}.${padded.slice(-digits)}`,
    statementDay: details?.statementDay == null ? '' : String(details.statementDay),
    paymentDueDay: details?.paymentDueDay == null ? '' : String(details.paymentDueDay),
    dueReminderDaysBefore: details?.dueReminderDaysBefore ?? null,
  };
}

function dayOf(text: string, field: WalletField): number | null {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  const day = /^[0-9]{1,2}$/.test(trimmed) ? Number(trimmed) : NaN;
  if (!(day >= 1 && day <= 31)) throw new WalletError(field, 'a day from 1 to 31');
  return day;
}

/**
 * The details the S07 form asks for, checked field by field (ADR-032): bank details on bank and
 * credit wallets, credit terms on credit wallets only. A type without them sends nothing for them,
 * and a change away from credit clears the terms in the same write (updateWallet).
 */
export function walletDetailsInputOf(
  form: WalletDetailsForm,
  type: string,
  currency: CurrencyCode,
): WalletDetailsInput {
  const input: WalletDetailsInput = {};
  if (type === 'bank' || type === 'credit') {
    const bank = form.bankName.trim();
    if (bank.length > 60 || looksLikeFullNumber(bank)) {
      throw new WalletError('bankName', 'never a full account number');
    }
    const last4 = form.accountLast4.trim();
    if (last4 !== '' && !/^[0-9]{4}$/.test(last4)) {
      throw new WalletError('accountLast4', 'last four digits only');
    }
    input.bankName = bank === '' ? null : bank;
    input.accountLast4 = last4 === '' ? null : last4;
  }
  if (type === 'credit') {
    const limitText = form.creditLimit.trim();
    let limit: number | null = null;
    if (limitText !== '') {
      limit = parsePositiveMinor(limitText, currency);
      if (limit === null) throw new WalletError('creditLimit', 'a positive amount');
    }
    const statementDay = dayOf(form.statementDay, 'statementDay');
    const paymentDueDay = dayOf(form.paymentDueDay, 'paymentDueDay');
    if (paymentDueDay !== null && statementDay === null) {
      throw new WalletError('statementDay', 'a due day needs a statement day');
    }
    input.creditLimitMinor = limit;
    input.statementDay = statementDay;
    input.paymentDueDay = paymentDueDay;
    input.dueReminderDaysBefore = statementDay === null ? null : form.dueReminderDaysBefore;
  }
  return input;
}

function parsePositiveMinor(text: string, currency: CurrencyCode): number | null {
  const minor = parseSignedAmountInput(text, currency);
  return minor !== null && minor > 0 ? minor : null;
}

function amountOf(text: string, wallet: Wallet): number {
  if (text.trim() === '') throw new WalletError('amount', 'enter an amount');
  const minor = parseSignedAmountInput(text, wallet.currency);
  if (minor === null) throw new WalletError('amount', 'invalid amount');
  return minor;
}

/** Difference a target amount would post, for the confirmation step; null if invalid. */
export function previewDifference(
  text: string,
  wallet: Wallet,
  currentMinor: number,
): number | null {
  if (text.trim() === '') return null;
  const target = parseSignedAmountInput(text, wallet.currency);
  return target === null ? null : target - currentMinor;
}

/**
 * "Adjust balance": the user enters the real balance; the difference is posted as a reconcile
 * ADJUSTMENT dated now (ADR-002). Returns the new balance.
 */
export async function adjustWalletBalance(
  deps: AppDeps,
  { session, profile }: OpenProfile,
  wallet: Wallet,
  actualBalance: string,
  idempotencyKey: Uuid,
): Promise<number> {
  const target = amountOf(actualBalance, wallet);
  const now = deps.clock.now();
  const balance = await guarded(() =>
    session.wallets.adjustBalance(
      wallet.id,
      target,
      {
        occurredAt: now,
        occurredTz: profile.timeZone,
        occurredLocalDate: localDateOf(now, profile.timeZone),
      },
      idempotencyKey,
    ),
  );
  deps.events.emit(['wallets', 'ledger']);
  return balance;
}

/**
 * "Change opening balance": the OPENING entry stays; the difference is posted as an
 * openingCorrection dated at the opening (ADR-002, EP-009). Returns the new balance.
 */
export async function correctWalletOpening(
  deps: AppDeps,
  { session }: OpenProfile,
  wallet: Wallet,
  newOpening: string,
  idempotencyKey: Uuid,
): Promise<number> {
  const opening = amountOf(newOpening, wallet);
  const balance = await guarded(() =>
    session.wallets.correctOpening(wallet.id, opening, idempotencyKey),
  );
  deps.events.emit(['wallets', 'ledger']);
  return balance;
}

export async function archiveWallet(deps: AppDeps, { session }: OpenProfile, wallet: Wallet) {
  const result = await guarded(() => session.wallets.archive(wallet.id, wallet.version));
  deps.events.emit(['wallets']);
  return result;
}

export async function unarchiveWallet(deps: AppDeps, { session }: OpenProfile, wallet: Wallet) {
  const result = await guarded(() => session.wallets.unarchive(wallet.id, wallet.version));
  deps.events.emit(['wallets']);
  return result;
}

/** Deletes (tombstones) an unused wallet; a used one must be archived instead (EP-007). */
export async function deleteWallet(
  deps: AppDeps,
  { session }: OpenProfile,
  wallet: Wallet,
): Promise<void> {
  if (await session.wallets.inUse(wallet.id)) {
    throw new WalletError('inUse', 'this wallet has financial history; archive it instead');
  }
  await guarded(() => session.wallets.delete(wallet.id, wallet.version));
  deps.events.emit(['wallets', 'ledger']);
}

export async function restoreWallet(deps: AppDeps, { session }: OpenProfile, wallet: Wallet) {
  const result = await guarded(() => session.wallets.restore(wallet.id, wallet.version));
  deps.events.emit(['wallets', 'ledger']);
  return result;
}

/**
 * Moves a wallet one place up or down among the wallets shown with it (FR-001): active
 * wallets move among active ones, archived among archived. Does nothing at either end.
 */
export async function moveWallet(
  deps: AppDeps,
  { session }: OpenProfile,
  walletId: Uuid,
  direction: 'up' | 'down',
): Promise<void> {
  const wallets = await session.wallets.list({ includeArchived: true });
  const moving = wallets.find((w) => w.id === walletId);
  if (!moving) return;
  const archived = moving.archivedAt !== null;
  const group = wallets.filter((w) => (w.archivedAt !== null) === archived);
  const at = group.indexOf(moving);
  const neighbour = group[direction === 'up' ? at - 1 : at + 1];
  if (!neighbour) return;
  const ids = wallets.map((w) => w.id);
  const from = ids.indexOf(moving.id);
  const to = ids.indexOf(neighbour.id);
  [ids[from], ids[to]] = [neighbour.id, moving.id];
  await guarded(() => session.wallets.reorder(ids));
  deps.events.emit(['wallets']);
}
