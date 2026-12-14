// Refund use cases (ADR-025, EP-063): the ledger commands, and the S04 and S05 refund screens.
import {
  DecimalRateSchema,
  currencyInfo,
  type Category,
  type Debt,
  type CurrencyCode,
  type DecimalRate,
  type Event,
  type IanaTimeZone,
  type LocalDate,
  type Locale,
  type Refund,
  type RefundAnnotation,
  type RefundInput,
  type RefundLink,
  type Tag,
  type Transaction,
  type Uuid,
  type Wallet,
} from '@expense-planner/contracts';
import {
  DomainError,
  amountAtRate,
  deriveTransferRate,
  instantOf,
  isCategoryArchived,
  localDateOf,
  localDateTimeOf,
  refundChangeClass,
  incomeReturnLines,
  incomeTransactionReturnLines,
  isIncomeTransactionReturn,
  isIncomeReturn,
  refundLines,
  refundsOutstanding,
  type Period,
  type RefundLine,
} from '@expense-planner/domain';
import { utcBoundsOf } from './history.ts';
import type { AppDeps, OpenProfile } from './onboarding.ts';
import type { PagePort } from './ports.ts';
import {
  NOTE_MAX_LENGTH,
  amountText,
  categoryOptionOf,
  categoryOptionsInTreeOrder,
  guarded,
  labelsDetailOf,
  parsePositiveAmount,
  type CategoryOption,
} from './transactions.ts';

/** Why the ledger rejected a refund change; the screens show a message for each. */
export type RefundProblem =
  | 'originalNotExpense'
  | 'overCap'
  | 'beforeOriginal'
  | 'amountOrRateNeeded'
  | 'appliedMismatch'
  | 'categoryRules'
  | 'linkChanged'
  | 'alreadyLinked'
  | 'flagsDiffer'
  | 'originalProtected'
  | 'hasFeeRefunds'
  // EP-038 (D10): a financed purchase or a debt charge takes no refund until EP-104.
  | 'financed';

const PROBLEMS: ReadonlySet<string> = new Set<RefundProblem>([
  'originalNotExpense',
  'overCap',
  'beforeOriginal',
  'amountOrRateNeeded',
  'appliedMismatch',
  'categoryRules',
  'linkChanged',
  'alreadyLinked',
  'flagsDiffer',
  'originalProtected',
  'hasFeeRefunds',
  'financed',
]);

/** The problem behind a rejected command, or null for any other failure. */
export function refundProblemOf(error: unknown): RefundProblem | null {
  const message = error instanceof Error ? error.message : '';
  const name = message.startsWith('refund:') ? message.slice('refund:'.length) : '';
  return PROBLEMS.has(name) ? (name as RefundProblem) : null;
}

const CHANGED = ['ledger', 'transactions', 'wallets', 'budgets'] as const;

export async function recordRefund(
  deps: AppDeps,
  { session }: OpenProfile,
  input: RefundInput,
  idempotencyKey: Uuid,
): Promise<Refund> {
  const refund = await session.refunds.record(input, idempotencyKey);
  deps.events.emit(CHANGED);
  return refund;
}

export async function reviseRefund(
  deps: AppDeps,
  { session }: OpenProfile,
  input: RefundInput,
  expectedVersion: number,
  idempotencyKey: Uuid,
): Promise<Refund> {
  const refund = await session.refunds.revise(input, expectedVersion, idempotencyKey);
  deps.events.emit(CHANGED);
  return refund;
}

export async function voidRefund(
  deps: AppDeps,
  { session }: OpenProfile,
  refund: Pick<Refund, 'id' | 'version'>,
  idempotencyKey: Uuid,
): Promise<Refund> {
  const voided = await session.refunds.void(refund.id, refund.version, idempotencyKey);
  deps.events.emit(CHANGED);
  return voided;
}

/** ADR-039: a note, or an unlinked refund's category. Posts nothing; reports may regroup. */
export async function annotateRefund(
  deps: AppDeps,
  { session }: OpenProfile,
  input: RefundAnnotation,
  expectedVersion: number,
  idempotencyKey: Uuid,
): Promise<Refund> {
  const refund = await session.refunds.annotate(input, expectedVersion, idempotencyKey);
  deps.events.emit(CHANGED);
  return refund;
}

/** Posts nothing, but reports regroup the refund under the original's category. */
export async function linkRefund(
  deps: AppDeps,
  { session }: OpenProfile,
  input: RefundLink,
  expectedVersion: number,
  idempotencyKey: Uuid,
): Promise<Refund> {
  const refund = await session.refunds.link(input, expectedVersion, idempotencyKey);
  deps.events.emit(CHANGED);
  return refund;
}

export async function voidTransferWithFeeRefunds(
  deps: AppDeps,
  { session }: OpenProfile,
  transfer: { id: Uuid; version: number },
  idempotencyKey: Uuid,
): Promise<void> {
  await guarded(() =>
    session.refunds.voidTransferWithFeeRefunds(transfer.id, transfer.version, idempotencyKey),
  );
  deps.events.emit(CHANGED);
}

/** Refund lines for reports, reading each original directly as it may fall in another month. */
/** Refunds that may fall in the local dates of `period`; the domain applies the exact dates. */
/** Refunds that may fall in the local dates of `period`; the domain applies the exact dates. */
export async function refundsInPeriod(
  session: OpenProfile['session'],
  period: Period,
): Promise<Refund[]> {
  const all: Refund[] = [];
  let after: string | null = null;
  do {
    const page: PagePort<Refund> = await session.refunds.listByOccurred({
      ...utcBoundsOf(period.from, period.to),
      after,
      limit: 500,
    });
    all.push(...page.items);
    after = page.next;
  } while (after !== null);
  return all;
}

export async function loadRefundLines(
  { session }: OpenProfile,
  period?: Period,
): Promise<RefundLine[]> {
  const refunds = period ? await refundsInPeriod(session, period) : await session.refunds.list();
  return refundLinesOf({ session }, refunds);
}

/** The report lines of these refunds, with each linked refund's original read once. */
export async function refundLinesOf(
  { session }: Pick<OpenProfile, 'session'>,
  refunds: readonly Refund[],
): Promise<RefundLine[]> {
  if (refunds.length === 0) return [];
  const ids = [...new Set(refunds.flatMap((r) => r.originalTransactionId ?? []))];
  const found = await Promise.all(ids.map((id) => session.transactions.get(id)));
  const originals = new Map(found.flatMap((t) => (t ? [[t.id, t] as const] : [])));
  return refundLines(refunds, originals);
}

/**
 * ADR-049 (EP-113): report lines of income returns, one per part, each under the income
 * category of its payment's charge income. Expense refunds are left out (`refundLinesOf`).
 */
export async function incomeReturnLinesOf(
  { session }: Pick<OpenProfile, 'session'>,
  refunds: readonly Refund[],
): Promise<RefundLine[]> {
  const returns = refunds.filter(isIncomeReturn);
  if (returns.length === 0) return [];
  // ADR-050 (EP-116): returns of income transactions count under their income's categories.
  const incomeIds = [
    ...new Set(
      returns.flatMap((r) => (isIncomeTransactionReturn(r) ? [r.originalTransactionId!] : [])),
    ),
  ];
  const incomes = new Map(
    (await Promise.all(incomeIds.map((id) => session.transactions.get(id)))).flatMap((t) =>
      t ? [[t.id, t] as const] : [],
    ),
  );
  const ofIncome = incomeTransactionReturnLines(returns, incomes);
  const paymentIds = [...new Set(returns.flatMap((r) => (r.parts ?? []).map((p) => p.paymentId)))];
  const payments = await Promise.all(paymentIds.map((id) => session.debts.getSettlement(id)));
  const chargeIncome = await Promise.all(
    payments.map((p) =>
      p?.chargeTransactionId
        ? session.transactions.get(p.chargeTransactionId)
        : Promise.resolve(null),
    ),
  );
  const categories = new Map<Uuid, Uuid>();
  payments.forEach((p, i) => {
    const categoryId = chargeIncome[i]?.categoryId;
    if (p && categoryId) categories.set(p.id, categoryId);
  });
  return [...incomeReturnLines(returns, categories), ...ofIncome];
}

/** Why a refund form or action did not go through. */
export type RefundIssue =
  | RefundProblem
  | 'wallet'
  | 'amount'
  | 'appliedAmount'
  | 'rate'
  | 'category'
  | 'date'
  | 'note'
  | 'noOriginal'
  | 'conflict'
  | 'notFound'
  | 'voided'
  | 'upgradeRequired'
  | 'generic';

export class RefundError extends Error {
  constructor(
    readonly issue: RefundIssue,
    message: string,
  ) {
    super(message);
    this.name = 'RefundError';
  }
}

/** What a screen shows for an error from any refund use case. */
export function refundIssueOf(error: unknown): RefundIssue {
  if (error instanceof RefundError) return error.issue;
  const problem = refundProblemOf(error);
  if (problem) return problem;
  const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : null;
  if (code === 'UPGRADE_REQUIRED') return 'upgradeRequired';
  if (code === 'VERSION_CONFLICT') return 'conflict';
  if (code === 'NOT_FOUND') return 'notFound';
  return 'generic';
}

export interface RefundForm {
  walletId: string;
  /** The cash, in the wallet's currency. */
  amount: string;
  /** Only when the wallet's currency differs from the original's. */
  appliedAmount: string;
  rate: string;
  /** Only for an unlinked refund; a linked one reads the original's. */
  categoryId: string;
  /** "YYYY-MM-DDTHH:mm" in the editor's time zone. */
  localDateTime: string;
  note: string;
}

export type RefundEditorRequest =
  { action: 'create'; originalId?: Uuid; walletId?: Uuid } | { action: 'edit'; id: Uuid };

/** What the refund form needs to show and save. */
export interface RefundEditor {
  mode: 'create' | 'edit';
  /** Chosen once per form, so a repeated save refers to the same record. */
  refundId: Uuid;
  editing: { version: number; localDateTime: string; occurredAt: string; refund: Refund } | null;
  timeZone: IanaTimeZone;
  wallets: Wallet[];
  /** Expense categories, for an unlinked refund. */
  categories: CategoryOption[];
  original: {
    transaction: Transaction;
    categoryName: string | null;
    /** What this refund can still apply, leaving out its own earlier amount. */
    refundableMinor: number;
  } | null;
  prefilledLocalDateTime: string | null;
  form: RefundForm;
}

/** S04, refund variant: new (optionally for an expense), or an edit. */
export async function openRefundEditor(
  deps: AppDeps,
  open: OpenProfile,
  request: RefundEditorRequest,
): Promise<RefundEditor> {
  const { session, profile } = open;
  const existing = request.action === 'edit' ? await session.refunds.get(request.id) : null;
  if (request.action === 'edit') {
    if (!existing) throw new RefundError('notFound', `refund ${request.id} not found`);
    if (existing.status === 'void') throw new RefundError('voided', `refund ${request.id} is void`);
  }
  const originalId =
    existing?.originalTransactionId ?? (request.action === 'create' ? request.originalId : null);
  const transaction = originalId ? await session.transactions.get(originalId) : null;
  if (originalId && !transaction) {
    throw new RefundError('notFound', `transaction ${originalId} not found`);
  }
  if (
    !existing &&
    transaction &&
    (transaction.kind !== 'expense' || transaction.status !== 'posted')
  ) {
    throw new RefundError('originalNotExpense', 'only a posted expense can be refunded');
  }

  const all = await session.categories.list({ includeArchived: true });
  const byId = new Map(all.map((c) => [c.id, c]));
  const active = await session.wallets.list();
  // A revise cannot change the wallet's currency (EP-078).
  const wallets = existing ? active.filter((w) => w.currency === existing.currency) : active;

  let original: RefundEditor['original'] = null;
  if (transaction) {
    const refunds = await session.refunds.listForOriginal(transaction.id);
    const others = refunds.filter((r) => r.id !== existing?.id);
    original = {
      transaction,
      categoryName: categoryNamesOf(transaction, byId, profile.locale),
      refundableMinor: refundsOutstanding(transaction, others).refundableMinor,
    };
  }

  const now = localDateTimeOf(deps.clock.now(), profile.timeZone);
  const walletId = existing
    ? existing.walletId
    : transaction && wallets.some((w) => w.id === transaction.walletId)
      ? transaction.walletId
      : request.action === 'create' && request.walletId
        ? request.walletId
        : wallets.length === 1
          ? wallets[0]!.id
          : '';
  const localDateTime = existing ? localDateTimeOf(existing.occurredAt, existing.occurredTz) : now;
  const crossCurrency = !!existing && existing.currency !== existing.appliedCurrency;
  return {
    mode: existing ? 'edit' : 'create',
    refundId: existing?.id ?? deps.ids.newId(),
    editing: existing
      ? {
          version: existing.version,
          localDateTime,
          occurredAt: existing.occurredAt,
          refund: existing,
        }
      : null,
    timeZone: existing?.occurredTz ?? profile.timeZone,
    wallets,
    categories: categoryOptionsInTreeOrder(
      all,
      'expense',
      profile.locale,
      (c) => !isCategoryArchived(c.id, byId) || c.id === existing?.categoryId,
    ),
    original,
    prefilledLocalDateTime: existing ? null : now,
    form: {
      walletId,
      amount: existing ? amountText(existing.amountMinor, existing.currency) : '',
      appliedAmount: crossCurrency
        ? amountText(existing.appliedAmountMinor, existing.appliedCurrency)
        : '',
      rate: existing?.rate ?? '',
      categoryId: existing?.categoryId ?? '',
      localDateTime,
      note: existing?.note ?? '',
    },
  };
}

interface Applied {
  appliedAmountMinor: number;
  rate: DecimalRate;
}

/**
 * ADR-025: across currencies the user gives both amounts, or one amount and a rate. Entered
 * amounts win. A given rate is kept as typed; otherwise it is worked out for display.
 */
export function crossAmounts(
  amountMinor: number,
  walletCurrency: CurrencyCode,
  originalCurrency: CurrencyCode,
  appliedText: string,
  rateText: string,
): Applied {
  const fail = (issue: RefundIssue): never => {
    throw new RefundError(issue, `invalid ${issue}`);
  };
  const exponents = {
    source: currencyInfo(walletCurrency).exponent,
    destination: currencyInfo(originalCurrency).exponent,
  };
  const rateGiven = rateText.trim();
  const typedRate =
    rateGiven === '' ? null : (DecimalRateSchema.safeParse(rateGiven).data ?? fail('rate'));
  const typed =
    appliedText.trim() === ''
      ? null
      : (parsePositiveAmount(appliedText, originalCurrency) ?? fail('appliedAmount'));
  if (typed === null && typedRate === null) fail('amountOrRateNeeded');
  const appliedAmountMinor =
    typed ?? amountAtRate(amountMinor, typedRate as DecimalRate, exponents);
  if (appliedAmountMinor <= 0) fail('rate');
  try {
    return {
      appliedAmountMinor,
      rate:
        typedRate ??
        deriveTransferRate(
          { currency: walletCurrency, amountMinor },
          { currency: originalCurrency, amountMinor: appliedAmountMinor },
          exponents,
        ),
    };
  } catch (error) {
    if (error instanceof DomainError) return fail('appliedAmount');
    throw error;
  }
}

/** The form's cross-currency figures, for display; null while they do not add up. */
export function previewRefundApplied(editor: RefundEditor, form: RefundForm): Applied | null {
  const wallet = editor.wallets.find((w) => w.id === form.walletId);
  const original = editor.original?.transaction;
  if (!wallet || !original || wallet.currency === original.currency) return null;
  const amountMinor = parsePositiveAmount(form.amount, wallet.currency);
  if (amountMinor === null) return null;
  try {
    return crossAmounts(
      amountMinor,
      wallet.currency,
      original.currency,
      form.appliedAmount,
      form.rate,
    );
  } catch (error) {
    if (error instanceof RefundError) return null;
    throw error;
  }
}

/** The instant the form's date and time stand for, for display; null while invalid. */
export function refundInstantOfForm(editor: RefundEditor, form: RefundForm): string | null {
  try {
    return instantOf(form.localDateTime, editor.timeZone);
  } catch (error) {
    if (error instanceof DomainError) return null;
    throw error;
  }
}

function buildRefund(editor: RefundEditor, form: RefundForm, now: string): RefundInput {
  const fail = (issue: RefundIssue): never => {
    throw new RefundError(issue, `invalid ${issue}`);
  };
  const wallet = editor.wallets.find((w) => w.id === form.walletId) ?? fail('wallet');
  const amountMinor = parsePositiveAmount(form.amount, wallet.currency) ?? fail('amount');
  let occurredAt: string;
  try {
    occurredAt = instantOf(form.localDateTime, editor.timeZone);
  } catch (error) {
    if (error instanceof DomainError) return fail('date');
    throw error;
  }
  if (form.localDateTime === editor.prefilledLocalDateTime) occurredAt = now;
  if (form.localDateTime === editor.editing?.localDateTime) occurredAt = editor.editing.occurredAt;
  const occurredLocalDate: LocalDate = localDateOf(occurredAt, editor.timeZone);
  const note = form.note.trim();
  if (note.length > NOTE_MAX_LENGTH) fail('note');
  const original = editor.original?.transaction ?? null;
  const cross =
    original && original.currency !== wallet.currency
      ? crossAmounts(amountMinor, wallet.currency, original.currency, form.appliedAmount, form.rate)
      : null;
  if (!original && !editor.categories.some((o) => o.category.id === form.categoryId)) {
    fail('category');
  }
  return {
    refundId: editor.refundId,
    walletId: wallet.id,
    amountMinor,
    originalTransactionId: original?.id ?? null,
    categoryId: original ? null : form.categoryId,
    appliedAmountMinor: cross?.appliedAmountMinor ?? null,
    rate: cross?.rate ?? null,
    rateDate: cross ? occurredLocalDate : null,
    note: note === '' ? null : note,
    occurredAt,
    occurredTz: editor.timeZone,
    occurredLocalDate,
  };
}

/** Saves the form as one ledger command. An edit that changes nothing commits nothing. */
export async function saveRefund(
  deps: AppDeps,
  open: OpenProfile,
  editor: RefundEditor,
  form: RefundForm,
  idempotencyKey: Uuid,
): Promise<Refund> {
  const input = buildRefund(editor, form, deps.clock.now());
  const current = editor.editing?.refund;
  if (!current) return recordRefund(deps, open, input, idempotencyKey);
  const change = refundChangeClass(current, input);
  if (change === 'none') return current;
  if (change === 'metadata') {
    return annotateRefund(
      deps,
      open,
      { refundId: input.refundId, categoryId: input.categoryId, note: input.note },
      current.version,
      idempotencyKey,
    );
  }
  return reviseRefund(deps, open, input, current.version, idempotencyKey);
}

export interface RefundDetail {
  refund: Refund;
  wallet: Wallet | null;
  /** The original's category when linked, else the refund's own. */
  categoryName: string | null;
  original: Transaction | null;
  /** EP-039 (D3): a linked refund follows its original's tags and event; none when unlinked. */
  tags: Tag[];
  event: Event | null;
  edited: boolean;
  voided: boolean;
  /**
   * ADR-049 (EP-113): an income return's debt and parts, each with its payment's date and the
   * income category it lowers; null for an expense refund.
   */
  incomeReturn: {
    debt: Debt;
    counterparty: string;
    parts: {
      paymentId: Uuid;
      amountMinor: number;
      paymentDate: string | null;
      categoryName: string | null;
    }[];
  } | null;
  /**
   * ADR-050 (EP-116): a return of split income, what it gave back of each line, in the income's
   * currency; null for any other refund. `original` is the income it returns.
   */
  returnLines: { categoryName: string | null; amountMinor: number }[] | null;
}

/** S05 for a refund, voided ones included. */
export async function refundDetail(open: OpenProfile, id: Uuid): Promise<RefundDetail> {
  const { session, profile } = open;
  const refund = await session.refunds.get(id);
  if (!refund) throw new RefundError('notFound', `refund ${id} not found`);
  const original = refund.originalTransactionId
    ? await session.transactions.get(refund.originalTransactionId)
    : null;
  const categories = await session.categories.list({ includeArchived: true });
  const byId = new Map(categories.map((c) => [c.id, c]));
  const categoryName = refund.originalTransactionId
    ? original
      ? categoryNamesOf(original, byId, profile.locale)
      : null
    : categoryNamesOf({ categoryId: refund.categoryId }, byId, profile.locale);
  const incomeReturn = await incomeReturnDetailOf(open, refund, byId);
  return {
    refund,
    wallet: await session.wallets.get(refund.walletId),
    categoryName: incomeReturn
      ? [...new Set(incomeReturn.parts.flatMap((p) => p.categoryName ?? []))].join(' · ') || null
      : categoryName,
    original,
    ...(original ? await labelsDetailOf(open, original.id) : { tags: [], event: null }),
    // ADR-049, ADR-050: a return is never edited, only voided and entered again.
    edited: refund.returnsIncome !== true && refund.version > 0 && refund.status === 'posted',
    voided: refund.status === 'void',
    incomeReturn,
    returnLines:
      refund.returnLines?.map((l) => ({
        categoryName: categoryNamesOf({ categoryId: l.categoryId }, byId, profile.locale),
        amountMinor: l.amountMinor,
      })) ?? null,
  };
}

async function incomeReturnDetailOf(
  { session, profile }: OpenProfile,
  refund: Refund,
  categories: ReadonlyMap<Uuid, Category>,
): Promise<RefundDetail['incomeReturn']> {
  if (refund.returnsIncome !== true || refund.againstDebtId === undefined) return null;
  const debt = await session.debts.get(refund.againstDebtId);
  if (!debt) return null;
  const person = debt.personId === null ? null : await session.people.get(debt.personId);
  const parts = await Promise.all(
    (refund.parts ?? []).map(async (part) => {
      const payment = await session.debts.getSettlement(part.paymentId);
      const income = payment?.chargeTransactionId
        ? await session.transactions.get(payment.chargeTransactionId)
        : null;
      return {
        paymentId: part.paymentId,
        amountMinor: part.amountMinor,
        paymentDate: payment?.occurredLocalDate ?? null,
        categoryName: income ? categoryNamesOf(income, categories, profile.locale) : null,
      };
    }),
  );
  return { debt, counterparty: person?.name ?? debt.counterpartyName ?? '', parts };
}

export interface RefundLinkOption {
  transaction: Transaction;
  categoryName: string | null;
  walletName: string;
  refundableMinor: number;
}

const LINK_OPTIONS_MAX = 100;

/**
 * Expenses an unlinked refund can attach to, newest first: posted, dated on or before it, with
 * the same flags, and with room for its amount. Other currencies need their applied amount, so
 * those only need some room.
 */
export async function refundLinkOptions(
  { session, profile }: OpenProfile,
  refund: Refund,
): Promise<RefundLinkOption[]> {
  const wallets = new Map(
    (await session.wallets.list({ includeArchived: true })).map((w) => [w.id, w]),
  );
  const categories = await session.categories.list({ includeArchived: true });
  const byId = new Map(categories.map((c) => [c.id, c]));
  const options: RefundLinkOption[] = [];
  let after: string | null = null;
  do {
    const page: { items: Transaction[]; next: string | null } =
      await session.transactions.listByOccurred({ fromAt: null, toAt: null, after, limit: 200 });
    for (const t of page.items) {
      if (
        t.kind !== 'expense' ||
        t.status !== 'posted' ||
        t.occurredLocalDate > refund.occurredLocalDate ||
        t.affectsBalance !== refund.affectsBalance ||
        t.inReports !== refund.inReports ||
        // EP-038 (D10): refunds of financed purchases and debt charges are EP-104.
        t.financedByDebtId !== undefined ||
        t.debtCharge !== undefined
      ) {
        continue;
      }
      const { refundableMinor } = refundsOutstanding(
        t,
        await session.refunds.listForOriginal(t.id),
      );
      const needed = t.currency === refund.currency ? refund.amountMinor : 1;
      if (refundableMinor < needed) continue;
      options.push({
        transaction: t,
        categoryName: categoryNamesOf(t, byId, profile.locale),
        walletName: wallets.get(t.walletId)?.name ?? '',
        refundableMinor,
      });
      if (options.length === LINK_OPTIONS_MAX) return options;
    }
    after = page.next;
  } while (after !== null);
  return options;
}

/** Attaches an unlinked refund to the chosen expense, reading the amounts the form holds. */
export async function linkRefundTo(
  deps: AppDeps,
  open: OpenProfile,
  refund: Refund,
  original: Transaction | null,
  amounts: { appliedAmount: string; rate: string },
  idempotencyKey: Uuid,
): Promise<Refund> {
  if (!original) throw new RefundError('noOriginal', 'choose an expense');
  const cross =
    original.currency === refund.currency
      ? null
      : crossAmounts(
          refund.amountMinor,
          refund.currency,
          original.currency,
          amounts.appliedAmount,
          amounts.rate,
        );
  return linkRefund(
    deps,
    open,
    {
      refundId: refund.id,
      originalTransactionId: original.id,
      appliedAmountMinor: cross?.appliedAmountMinor ?? null,
      rate: cross?.rate ?? null,
      rateDate: cross ? refund.occurredLocalDate : null,
    },
    refund.version,
    idempotencyKey,
  );
}

/**
 * The category a refund form or detail names for a record: its one category, or for a split
 * expense its lines' categories joined by " · " (EP-048), which it is refunded across (D3).
 */
function categoryNamesOf(
  t: Pick<Transaction, 'categoryId'> & Partial<Pick<Transaction, 'allocations'>>,
  byId: ReadonlyMap<Uuid, Category>,
  locale: Locale,
): string | null {
  const ids = t.allocations?.map((l) => l.categoryId) ?? (t.categoryId ? [t.categoryId] : []);
  const names = ids.flatMap((id) => {
    const c = byId.get(id);
    return c ? [categoryOptionOf(c, byId, locale).fullName] : [];
  });
  return names.length === 0 ? null : names.join(' · ');
}
