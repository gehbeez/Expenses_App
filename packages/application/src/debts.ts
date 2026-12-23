// Debt use cases (ADR-004, ADR-019, ADR-021, EP-016): S15 list and detail, the debt form and
// the payment form. Every write is one ledger command; amounts and outstanding are minor units.
import {
  FEES_CATEGORY_KEY,
  NoteSchema,
  type CurrencyCode,
  type Debt,
  type DebtDirection,
  type DebtSettlement,
  type IanaTimeZone,
  type LocalDate,
  type Person,
  type Refund,
  type ReminderDays,
  type Transaction,
  type Uuid,
  type Wallet,
  type DebtChargeInput,
  type DebtInterestInput,
  type EarlySettlementInput,
  type FinancedPurchaseInput,
  type LentCharge,
} from '@expense-planner/contracts';
import {
  checkedAdd,
  checkedSubtract,
  debtBasisOf,
  debtScheduleOf,
  debtStatus,
  financingBreakdownOf,
  settledOf,
  debtTotals,
  instantOf,
  lentChargeStates,
  returnablePayments,
  lentChargesUnpaidOf,
  owedTimeline,
  principalOwedOf,
  type LentChargeState,
  localDateOf,
  localDateTimeOf,
  outstandingOf,
  uuidV5,
  type DebtSchedule,
  type DebtStatus,
  type DebtTotal,
  type FinancingBreakdown,
} from '@expense-planner/domain';
import type { AppDeps, OpenProfile } from './onboarding.ts';
import {
  amountText,
  categoryOptionsInTreeOrder,
  parsePositiveAmount,
  type CategoryOption,
} from './transactions.ts';

const CHANGED = ['debts', 'ledger', 'wallets', 'transactions', 'budgets', 'people'] as const;

/** Why the ledger rejected a debt command; the screens show a message for each. */
export type DebtProblem =
  | 'counterparty'
  | 'currency'
  | 'movementProtected'
  | 'interestProtected'
  | 'writtenOff'
  | 'belowSettled'
  | 'cashChanged'
  | 'hasSettlements'
  | 'overpayment'
  | 'nothingOwed'
  | 'notWrittenOff'
  // EP-038: financed purchases, charges, rebates and early settlement.
  | 'purchaseLinked'
  | 'purchaseAmount'
  | 'purchaseFlags'
  | 'purchaseSplit'
  | 'purchaseDateAfterPayment'
  | 'purchaseHasPayments'
  | 'chargeProtected'
  | 'chargeReceivable'
  | 'rebateNotAllowed'
  | 'rebateTooLarge'
  | 'settlementMismatch'
  | 'downPaymentTooLarge'
  | 'notFinanced'
  | 'nothingToCorrect'
  | 'paymentBeforePurchase'
  // ADR-048 (EP-104, EP-105): Returns, forgiveness and charges on money lent.
  | 'refundOverOwed'
  | 'beforeDebt'
  | 'forgiveTooLarge'
  | 'forgivenessCancelled'
  | 'lentChargePayable'
  | 'lentChargesUnpaid'
  | 'chargeOverpayment'
  | 'principalOrCharges'
  | 'belowPaid'
  | 'beforeCharge'
  | 'waiveTooLarge'
  | 'chargePaid'
  | 'owedBelowZero';

const PROBLEMS: ReadonlySet<string> = new Set<DebtProblem>([
  'counterparty',
  'currency',
  'movementProtected',
  'interestProtected',
  'writtenOff',
  'belowSettled',
  'cashChanged',
  'hasSettlements',
  'overpayment',
  'nothingOwed',
  'notWrittenOff',
  'purchaseLinked',
  'purchaseAmount',
  'purchaseFlags',
  'purchaseSplit',
  'purchaseDateAfterPayment',
  'purchaseHasPayments',
  'chargeProtected',
  'chargeReceivable',
  'rebateNotAllowed',
  'rebateTooLarge',
  'settlementMismatch',
  'downPaymentTooLarge',
  'notFinanced',
  'nothingToCorrect',
  'paymentBeforePurchase',
  'refundOverOwed',
  'beforeDebt',
  'forgiveTooLarge',
  'forgivenessCancelled',
  'lentChargePayable',
  'lentChargesUnpaid',
  'chargeOverpayment',
  'principalOrCharges',
  'belowPaid',
  'beforeCharge',
  'waiveTooLarge',
  'chargePaid',
  'owedBelowZero',
]);

/** The problem behind a rejected command, or null for any other failure. */
export function debtProblemOf(error: unknown): DebtProblem | null {
  const message = error instanceof Error ? error.message : '';
  const name = message.startsWith('debt:') ? message.slice('debt:'.length) : '';
  return PROBLEMS.has(name) ? (name as DebtProblem) : null;
}

/** Why a debt form or action did not go through. */
export type DebtIssue =
  | DebtProblem
  | 'amount'
  | 'wallet'
  | 'date'
  | 'dueDate'
  | 'note'
  | 'interest'
  | 'interestCategory'
  // ADR-048 (A1): the category of a payment's charge part ('charge' is its amount).
  | 'chargeCategory'
  // ADR-048 (D4): the record has active refunds (a payment whose interest was refunded).
  | 'refunded'
  // ADR-049 (R10, P2): a charge paid by this payment has an active return; void it first.
  | 'chargeReturned'
  // EP-038 PR C: the installment purchase and charge forms.
  | 'category'
  | 'downPayment'
  | 'charge'
  | 'schedule'
  // EP-117: "This is an asset" on the installment purchase form.
  | 'assetName'
  | 'ownership'
  | 'conflict'
  | 'notFound'
  | 'voided'
  | 'upgradeRequired'
  | 'generic';

export class DebtError extends Error {
  constructor(
    readonly issue: DebtIssue,
    message: string,
  ) {
    super(message);
    this.name = 'DebtError';
  }
}

/** What a screen shows for an error from any debt use case. */
export function debtIssueOf(error: unknown): DebtIssue {
  if (error instanceof DebtError) return error.issue;
  const problem = debtProblemOf(error);
  if (problem) return problem;
  if (error instanceof Error && error.message === 'refund:originalProtected') return 'refunded';
  if (error instanceof Error && error.message === 'refund:incomeReturnProtected') {
    return 'chargeReturned';
  }
  const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : null;
  if (code === 'UPGRADE_REQUIRED') return 'upgradeRequired';
  if (code === 'VERSION_CONFLICT') return 'conflict';
  if (code === 'NOT_FOUND') return 'notFound';
  return 'generic';
}

export interface DebtSummary {
  debt: Debt;
  /** The person's name, or the typed name. */
  counterparty: string;
  outstandingMinor: number;
  settledMinor: number;
  status: DebtStatus;
}

/** Debts with their counterparty, outstanding amount and derived status. */
export function debtSummariesOf(
  debts: readonly Debt[],
  settlements: readonly DebtSettlement[],
  people: readonly Person[],
  today: LocalDate,
): DebtSummary[] {
  const names = new Map(people.map((p) => [p.id, p.name]));
  const byDebt = new Map<Uuid, DebtSettlement[]>();
  for (const s of settlements) byDebt.set(s.debtId, [...(byDebt.get(s.debtId) ?? []), s]);
  return debts
    .filter((d) => d.deletedAt === null)
    .map((debt) => {
      const own = byDebt.get(debt.id) ?? [];
      const outstandingMinor = outstandingOf(debt, own);
      return {
        debt,
        counterparty:
          debt.personId === null ? (debt.counterpartyName ?? '') : (names.get(debt.personId) ?? ''),
        outstandingMinor,
        settledMinor: own
          .filter((s) => s.status === 'posted')
          .reduce((sum, s) => sum + s.principalMinor, 0),
        status: debtStatus(debt, own, today),
      };
    })
    .sort(
      (a, b) =>
        b.debt.occurredAt.localeCompare(a.debt.occurredAt) || b.debt.id.localeCompare(a.debt.id),
    );
}

/** Open: still owed (open, partial, overdue). Closed: settled or written off. */
export type DebtListFilter = 'open' | 'closed';

export const OPEN_STATUSES: ReadonlySet<DebtStatus> = new Set(['open', 'partial', 'overdue']);

export interface DebtsView {
  /** Outstanding per currency and direction, open debts only; never converted. */
  totals: DebtTotal[];
  debts: DebtSummary[];
  /** False until the first debt exists: S15 shows its empty state. */
  any: boolean;
}

export async function debtsView(
  { session, profile }: OpenProfile,
  now: string,
): Promise<DebtsView> {
  const today = localDateOf(now, profile.timeZone);
  const [debts, settlements, people] = await Promise.all([
    session.debts.list(),
    session.debts.listSettlements(),
    session.people.list(),
  ]);
  const summaries = debtSummariesOf(debts, settlements, people, today).filter(
    (s) => s.status !== 'void',
  );
  return {
    totals: debtTotals(debts, settlements),
    debts: summaries,
    any: summaries.length > 0,
  };
}

/** The S15 list for one filter and direction (null: both). */
export function filterDebts(
  debts: readonly DebtSummary[],
  filter: DebtListFilter,
  direction: DebtDirection | null,
): DebtSummary[] {
  return debts.filter(
    (s) =>
      (filter === 'open' ? OPEN_STATUSES.has(s.status) : !OPEN_STATUSES.has(s.status)) &&
      (direction === null || s.debt.direction === direction),
  );
}

export interface SettlementRow {
  settlement: DebtSettlement;
  walletName: string;
  /** What was still owed after this payment, counting active payments in date order. */
  outstandingAfterMinor: number | null;
}

export interface DebtDetail {
  summary: DebtSummary;
  person: Person | null;
  /** Payments, newest first, voided ones included and marked. */
  settlements: SettlementRow[];
  /** Name of the wallet the debt was opened with, if cash moved. */
  openingWalletName: string | null;
  canVoid: boolean;
  canPay: boolean;
  canWriteOff: boolean;
  canReopen: boolean;
  /** EP-038 (Q2): the breakdown of a financed purchase's debt, or of a debt with charges. */
  financing: FinancingBreakdown | null;
  /** EP-038: the financed purchase, when this debt pays for one. */
  purchase: Transaction | null;
  /** EP-117 (ADR-054): the asset this debt finances, when it does. */
  sourceAsset: { id: Uuid; name: string } | null;
  /** EP-038 (Q4): earlier write-offs, each reopened, oldest first. */
  pastWriteOffs: NonNullable<Debt['pastWriteOffs']>;
  /** EP-038 PR B: the repayment schedule as of today, or null without one. */
  schedule: DebtSchedule | null;
  /** ADR-048: charges on money lent, oldest first, with what is paid of each (derived, A1). */
  lentCharges: LentChargeState[];
  /** ADR-048: forgiveness, cancelled ones kept and marked, oldest first. */
  forgiveness: NonNullable<Debt['forgiveness']>;
  /** ADR-048: refunds of the purchase taken off what is owed, voided ones marked. */
  refundsOffDebt: NonNullable<Debt['refunds']>;
  canForgive: boolean;
  /** ADR-048 (Q6, D6): charges are added to money lent only; a payable keeps EP-038's. */
  canAddLentCharge: boolean;
  /**
   * ADR-049 (EP-113): per charge on money lent, what was returned and what can still be; a
   * charge with something returnable offers Return, also once the debt is closed (R11).
   */
  chargeReturns: { chargeId: Uuid; returnedMinor: number; returnableMinor: number }[];
  /** ADR-049: returns of the charges, newest first, voided ones included and marked. */
  incomeReturns: Refund[];
}

/**
 * What was owed after each active payment, from the debt's timeline (ADR-048): the principal,
 * then charges, rebates, charges on money lent and their waives, refunds off what is owed and
 * forgiveness, each on its own date. Price corrections restate the price from the start.
 */
function owedAfterEachPayment(
  debt: Debt,
  settlements: readonly DebtSettlement[],
): Map<Uuid, number> {
  const after = new Map<Uuid, number>();
  for (const p of owedTimeline(debt, settlements)) {
    if (p.settlementId !== undefined) after.set(p.settlementId, p.owedMinor);
  }
  return after;
}

export async function debtDetail(
  { session, profile }: OpenProfile,
  id: Uuid,
  now: string,
): Promise<DebtDetail | null> {
  const debt = await session.debts.get(id);
  if (!debt) return null;
  const today = localDateOf(now, profile.timeZone);
  const [settlements, people, wallets, againstDebt] = await Promise.all([
    session.debts.settlementsOf(id),
    session.people.list(),
    session.wallets.list({ includeArchived: true }),
    (debt.lentCharges?.length ?? 0) > 0 ? session.refunds.listAgainstDebt(id) : [],
  ]);
  const incomeReturns = againstDebt
    .filter((r) => r.returnsIncome === true)
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt) || (a.id < b.id ? 1 : -1));
  const shares = returnablePayments(debt, settlements, incomeReturns);
  const chargeReturns = (debt.lentCharges ?? []).map((c) => {
    let returnedMinor = 0;
    let returnableMinor = 0;
    for (const row of shares) {
      if (row.chargeId !== c.id) continue;
      returnedMinor += row.returnedMinor;
      returnableMinor += Math.max(0, row.returnableMinor);
    }
    return { chargeId: c.id, returnedMinor, returnableMinor };
  });
  const [summary] = debtSummariesOf([debt], settlements, people, today);
  if (!summary) return null;
  const walletNames = new Map(wallets.map((w) => [w.id, w.name]));
  const active = settlements.filter((s) => s.status === 'posted');
  const after = owedAfterEachPayment(debt, settlements);
  const purchase =
    debt.sourceTransactionId === undefined
      ? null
      : await session.transactions.get(debt.sourceTransactionId);
  const asset =
    debt.sourceAssetId === undefined ? null : await session.assets.get(debt.sourceAssetId);
  const scheduleRecords = await session.debtSchedules.listFor(debt.id);
  const schedule = debtScheduleOf(
    debt,
    settlements,
    scheduleRecords.versions,
    scheduleRecords.items,
    today,
  );
  const rows = settlements
    .map((settlement) => ({
      settlement,
      walletName: walletNames.get(settlement.walletId) ?? '',
      outstandingAfterMinor: after.get(settlement.id) ?? null,
    }))
    .sort(
      (a, b) =>
        b.settlement.occurredAt.localeCompare(a.settlement.occurredAt) ||
        b.settlement.id.localeCompare(a.settlement.id),
    );
  const posted = debt.status === 'posted';
  return {
    summary,
    person: debt.personId === null ? null : (people.find((p) => p.id === debt.personId) ?? null),
    settlements: rows,
    openingWalletName: debt.walletId === null ? null : (walletNames.get(debt.walletId) ?? null),
    // A financed purchase's debt is voided with its purchase (EP-038, plan section 5), and a
    // financed asset's with its asset (EP-117).
    canVoid:
      posted &&
      active.length === 0 &&
      debt.sourceTransactionId === undefined &&
      debt.sourceAssetId === undefined,
    canPay: posted && debt.writeOff === null && summary.outstandingMinor > 0,
    canWriteOff: posted && debt.writeOff === null && summary.outstandingMinor > 0,
    canReopen: posted && debt.writeOff !== null,
    financing:
      debt.sourceTransactionId !== undefined ||
      debt.sourceAssetId !== undefined ||
      (debt.charges ?? []).length > 0 ||
      (debt.refunds ?? []).length > 0 ||
      (debt.forgiveness ?? []).length > 0
        ? financingBreakdownOf(debt, settlements)
        : null,
    purchase,
    sourceAsset: asset ? { id: asset.id, name: asset.name } : null,
    pastWriteOffs: debt.pastWriteOffs ?? [],
    schedule,
    lentCharges: lentChargeStates(debt, settlements),
    forgiveness: [...(debt.forgiveness ?? [])].sort((a, b) =>
      a.occurredAt.localeCompare(b.occurredAt),
    ),
    refundsOffDebt: debt.refunds ?? [],
    canForgive: posted && debt.writeOff === null && summary.outstandingMinor > 0,
    canAddLentCharge: posted && debt.writeOff === null && debt.direction === 'receivable',
    chargeReturns: posted
      ? chargeReturns
      : chargeReturns.map((c) => ({ ...c, returnableMinor: 0 })),
    incomeReturns,
  };
}

// ---------------------------------------------------------------------------------------------
// The debt form (S15)
// ---------------------------------------------------------------------------------------------

export interface DebtForm {
  direction: DebtDirection;
  /** A person's id, or '' to type a name. */
  personId: string;
  counterpartyName: string;
  amount: string;
  currency: CurrencyCode;
  /** The wallet the money left or arrived in, or '' when no money moved (ADR-004). */
  walletId: string;
  /** "YYYY-MM-DDTHH:mm" in the profile's time zone. */
  localDateTime: string;
  /** "YYYY-MM-DD" or ''. */
  dueDate: string;
  /**
   * EP-033: days before the due date to remind, or null; needs a due date (ADR-043), or, from
   * EP-038, a repayment schedule, when it reminds before each installment.
   */
  reminderDaysBefore: ReminderDays | null;
  /** EP-038 (D7, Q3): one reminder the day after an unpaid installment; off by default. */
  overdueReminder?: boolean;
  note: string;
}

export type DebtEditorRequest =
  { action: 'create'; personId?: Uuid; direction?: DebtDirection } | { action: 'edit'; id: Uuid };

export interface DebtEditor {
  mode: 'create' | 'edit';
  /** Chosen once per form, so a repeated save refers to the same records. */
  debtId: Uuid;
  movementId: Uuid;
  editing: { debt: Debt; settledMinor: number } | null;
  timeZone: IanaTimeZone;
  /** Active wallets; on edit also the debt's own wallet, even if archived. */
  wallets: Wallet[];
  people: Person[];
  /** Currencies to choose from: the wallets', and the base currency. */
  currencies: CurrencyCode[];
  /** EP-038: the debt has a repayment schedule, so its reminders need no due date. */
  hasSchedule: boolean;
  initial: DebtForm;
}

export async function debtEditor(
  deps: AppDeps,
  open: OpenProfile,
  request: DebtEditorRequest,
): Promise<DebtEditor | null> {
  const { session, profile } = open;
  const debt = request.action === 'edit' ? await session.debts.get(request.id) : null;
  if (request.action === 'edit' && (!debt || debt.status === 'void')) return null;
  const [wallets, people, settlements, schedule] = await Promise.all([
    session.wallets.list({ includeArchived: true }),
    session.people.list(),
    debt ? session.debts.settlementsOf(debt.id) : Promise.resolve([]),
    debt ? session.debtSchedules.listFor(debt.id) : Promise.resolve({ versions: [] }),
  ]);
  const usable = wallets.filter(
    (w) => w.deletedAt === null && (w.archivedAt === null || w.id === debt?.walletId),
  );
  const currencies = [...new Set([profile.baseCurrency, ...usable.map((w) => w.currency)])];
  const now = localDateTimeOf(deps.clock.now(), profile.timeZone);
  const choosable = people.filter((p) => p.archivedAt === null || p.id === debt?.personId);
  const initial: DebtForm = debt
    ? {
        direction: debt.direction,
        personId: debt.personId ?? '',
        counterpartyName: debt.counterpartyName ?? '',
        amount: amountText(debt.principalMinor, debt.currency),
        currency: debt.currency,
        walletId: debt.walletId ?? '',
        localDateTime: localDateTimeOf(debt.occurredAt, debt.occurredTz),
        dueDate: debt.dueDate ?? '',
        reminderDaysBefore: debt.reminderDaysBefore ?? null,
        overdueReminder: debt.overdueReminder ?? false,
        note: debt.note ?? '',
      }
    : {
        direction: request.action === 'create' ? (request.direction ?? 'receivable') : 'receivable',
        personId:
          request.action === 'create' && request.personId !== undefined ? request.personId : '',
        counterpartyName: '',
        amount: '',
        currency: profile.baseCurrency,
        walletId: '',
        localDateTime: now,
        dueDate: '',
        reminderDaysBefore: null,
        note: '',
      };
  return {
    mode: debt ? 'edit' : 'create',
    debtId: debt?.id ?? deps.ids.newId(),
    movementId: debt?.movementId ?? deps.ids.newId(),
    editing: debt
      ? {
          debt,
          settledMinor: settlements
            .filter((s) => s.status === 'posted')
            .reduce((sum, s) => sum + s.principalMinor, 0),
        }
      : null,
    timeZone: debt?.occurredTz ?? profile.timeZone,
    wallets: usable,
    people: choosable,
    currencies,
    hasSchedule: schedule.versions.length > 0,
    initial,
  };
}

const LOCAL_DATE = /^\d{4}-\d{2}-\d{2}$/;

interface CheckedDebtForm {
  personId: Uuid | null;
  counterpartyName: string | null;
  principalMinor: number;
  cash: { walletId: Uuid; movementId: Uuid } | null;
  occurredAt: string;
  occurredTz: IanaTimeZone;
  occurredLocalDate: LocalDate;
  dueDate: LocalDate | null;
  reminderDaysBefore: ReminderDays | null;
  overdueReminder: boolean | undefined;
  note: string | null;
}

function checkedDebtForm(editor: DebtEditor, form: DebtForm): CheckedDebtForm {
  const personId = form.personId === '' ? null : form.personId;
  const name = form.counterpartyName.trim();
  if (personId === null && (name.length < 1 || name.length > 80)) {
    throw new DebtError('counterparty', 'a person or a name is needed');
  }
  const principalMinor = parsePositiveAmount(form.amount, form.currency);
  if (principalMinor === null) throw new DebtError('amount', 'not a positive amount');
  let cash: CheckedDebtForm['cash'] = null;
  if (form.walletId !== '') {
    const wallet = editor.wallets.find((w) => w.id === form.walletId);
    if (!wallet) throw new DebtError('wallet', 'wallet not found');
    if (wallet.currency !== form.currency) throw new DebtError('currency', 'currencies differ');
    cash = { walletId: wallet.id, movementId: editor.movementId };
  }
  let occurredAt: string;
  try {
    occurredAt = instantOf(form.localDateTime, editor.timeZone);
  } catch {
    throw new DebtError('date', 'not a date');
  }
  const dueDate = form.dueDate.trim() === '' ? null : form.dueDate.trim();
  if (dueDate !== null && !LOCAL_DATE.test(dueDate)) throw new DebtError('dueDate', 'not a date');
  const noteText = form.note.trim();
  const note = noteText === '' ? null : noteText;
  if (!NoteSchema.safeParse(note).success) throw new DebtError('note', 'note is too long');
  return {
    personId,
    counterpartyName: personId === null ? name : null,
    principalMinor,
    cash,
    occurredAt,
    occurredTz: editor.timeZone,
    occurredLocalDate: localDateOf(occurredAt, editor.timeZone),
    dueDate,
    // A reminder needs a due date or a schedule (EP-038); without either it is dropped.
    reminderDaysBefore: dueDate === null && !editor.hasSchedule ? null : form.reminderDaysBefore,
    overdueReminder: form.overdueReminder,
    note,
  };
}

/**
 * Saves the S15 form. A new debt is one `debt.open`. On edit, a change to the amount, wallet or
 * date is a `debt.revise` (it reverses and replaces any cash movement); a change to who, the due
 * date or the note is a `debt.annotate`, which posts nothing. A save with no change does nothing.
 * Each command's key comes from the save's key, so a retried save posts nothing more.
 */
export async function saveDebt(
  deps: AppDeps,
  { session }: OpenProfile,
  editor: DebtEditor,
  form: DebtForm,
  idempotencyKey: Uuid,
): Promise<Debt> {
  const checked = checkedDebtForm(editor, form);
  const when = {
    occurredAt: checked.occurredAt,
    occurredTz: checked.occurredTz,
    occurredLocalDate: checked.occurredLocalDate,
  };
  try {
    if (!editor.editing) {
      const debt = await session.debts.open(
        {
          debtId: editor.debtId,
          direction: form.direction,
          personId: checked.personId,
          counterpartyName: checked.counterpartyName,
          principalMinor: checked.principalMinor,
          currency: form.currency,
          cash: checked.cash,
          dueDate: checked.dueDate,
          ...(checked.reminderDaysBefore === null
            ? {}
            : { reminderDaysBefore: checked.reminderDaysBefore }),
          note: checked.note,
          ...when,
        },
        idempotencyKey,
      );
      deps.events.emit(CHANGED);
      return debt;
    }
    let debt = editor.editing.debt;
    const sameMinute = localDateTimeOf(debt.occurredAt, debt.occurredTz) === form.localDateTime;
    const ledgerChanged =
      debt.principalMinor !== checked.principalMinor ||
      debt.walletId !== (checked.cash?.walletId ?? null) ||
      !sameMinute;
    if (ledgerChanged) {
      debt = await session.debts.revise(
        {
          debtId: debt.id,
          principalMinor: checked.principalMinor,
          cash: checked.cash,
          // An untouched date keeps the stored time, to the second (as S04 does, EP-036).
          ...(sameMinute
            ? {
                occurredAt: debt.occurredAt,
                occurredTz: debt.occurredTz,
                occurredLocalDate: debt.occurredLocalDate,
              }
            : when),
        },
        debt.version,
        uuidV5(idempotencyKey, 'revise'),
      );
    }
    if (
      debt.personId !== checked.personId ||
      debt.counterpartyName !== checked.counterpartyName ||
      debt.dueDate !== checked.dueDate ||
      (debt.reminderDaysBefore ?? null) !== checked.reminderDaysBefore ||
      (checked.overdueReminder !== undefined &&
        (debt.overdueReminder ?? false) !== checked.overdueReminder) ||
      debt.note !== checked.note
    ) {
      debt = await session.debts.annotate(
        {
          debtId: debt.id,
          personId: checked.personId,
          counterpartyName: checked.counterpartyName,
          dueDate: checked.dueDate,
          reminderDaysBefore: checked.reminderDaysBefore,
          ...(checked.overdueReminder === undefined
            ? {}
            : { overdueReminder: checked.overdueReminder }),
          note: checked.note,
        },
        debt.version,
        uuidV5(idempotencyKey, 'annotate'),
      );
    }
    deps.events.emit(CHANGED);
    return debt;
  } catch (error) {
    if (error instanceof DebtError) throw error;
    throw new DebtError(debtIssueOf(error), String(error));
  }
}

// ---------------------------------------------------------------------------------------------
// Payments (ADR-021)
// ---------------------------------------------------------------------------------------------

export interface PaymentForm {
  walletId: string;
  /** The principal paid, in the debt's currency. */
  amount: string;
  /** Interest typed by the user, or '' (D6). */
  interest: string;
  interestCategoryId: string;
  localDateTime: string;
  note: string;
  /** When the amount is above what is owed: record the extra as a new debt the other way. */
  excessAsNewDebt: boolean;
  /**
   * ADR-048 (A1): the part that pays charges on money lent, prefilled with the unpaid charges;
   * income in the month paid. '' for none.
   */
  charge: string;
  /** The income category of the charge part (the user's choice). */
  chargeCategoryId: string;
}

export interface PaymentEditor {
  debt: Debt;
  counterparty: string;
  outstandingMinor: number;
  /** ADR-048: what is owed less unpaid charges on money lent; the most the amount pays. */
  principalOwedMinor: number;
  /** ADR-048: charges on money lent not yet paid, filled oldest first (A1). */
  unpaidChargesMinor: number;
  /** Chosen once per form, so a repeated save refers to the same records. */
  settlementId: Uuid;
  movementId: Uuid;
  interestTransactionId: Uuid;
  chargeTransactionId: Uuid;
  excessDebtId: Uuid;
  excessMovementId: Uuid;
  timeZone: IanaTimeZone;
  /** Active wallets in the debt's currency (D7). */
  wallets: Wallet[];
  /** Expense categories for a payable, income categories for a receivable (D6). */
  interestCategories: CategoryOption[];
  initial: PaymentForm;
}

export async function paymentEditor(
  deps: AppDeps,
  open: OpenProfile,
  debtId: Uuid,
): Promise<PaymentEditor | null> {
  const { session, profile } = open;
  const debt = await session.debts.get(debtId);
  if (!debt || debt.status === 'void' || debt.writeOff !== null) return null;
  const [settlements, wallets, categories, people] = await Promise.all([
    session.debts.settlementsOf(debt.id),
    session.wallets.list(),
    session.categories.list(),
    session.people.list(),
  ]);
  const outstandingMinor = outstandingOf(debt, settlements);
  if (outstandingMinor === 0) return null;
  const unpaidChargesMinor = lentChargesUnpaidOf(debt, settlements);
  const usable = wallets.filter((w) => w.currency === debt.currency && w.archivedAt === null);
  const kind = debt.direction === 'payable' ? 'expense' : 'income';
  const interestCategories = categoryOptionsInTreeOrder(
    categories,
    kind,
    profile.locale,
    (c) => c.archivedAt === null && c.deletedAt === null,
  );
  const fees = interestCategories.find((o) => o.category.seedKey === FEES_CATEGORY_KEY);
  const [summary] = debtSummariesOf([debt], settlements, people, '0000-01-01');
  return {
    debt,
    counterparty: summary?.counterparty ?? '',
    outstandingMinor,
    principalOwedMinor: principalOwedOf(debt, settlements),
    unpaidChargesMinor,
    settlementId: deps.ids.newId(),
    movementId: deps.ids.newId(),
    interestTransactionId: deps.ids.newId(),
    chargeTransactionId: deps.ids.newId(),
    excessDebtId: deps.ids.newId(),
    excessMovementId: deps.ids.newId(),
    timeZone: profile.timeZone,
    wallets: usable,
    interestCategories,
    initial: {
      walletId: usable.length === 1 ? (usable[0]?.id ?? '') : (debt.walletId ?? ''),
      amount: '',
      interest: '',
      interestCategoryId: kind === 'expense' ? (fees?.category.id ?? '') : '',
      localDateTime: localDateTimeOf(deps.clock.now(), profile.timeZone),
      note: '',
      excessAsNewDebt: false,
      charge: unpaidChargesMinor > 0 ? amountText(unpaidChargesMinor, debt.currency) : '',
      chargeCategoryId: '',
    },
  };
}

export interface PaymentPreview {
  /** What the user typed, in minor units, or null when it is not an amount. */
  amountMinor: number | null;
  /** The part that goes to this debt. */
  principalMinor: number;
  /** The part above what is owed, or 0. */
  excessMinor: number;
  interestMinor: number;
  /** ADR-048 (A1): the part paying charges on money lent, or 0. */
  chargeMinor: number;
  /** Still owed after the payment. */
  remainingMinor: number;
  walletName: string;
  /** Cash in (receivable) or out (payable) of the wallet: principal, interest and charges. */
  walletChangeMinor: number;
}

/** What the payment would do, before it is posted (DECISIONS.md, 2026-11-03). */
export function paymentPreview(editor: PaymentEditor, form: PaymentForm): PaymentPreview {
  const chargeMinor =
    form.charge.trim() === '' ? 0 : (parsePositiveAmount(form.charge, editor.debt.currency) ?? 0);
  // A payment of charges alone leaves the amount empty (ADR-048, A1).
  const amountMinor =
    form.amount.trim() === '' && chargeMinor > 0
      ? 0
      : parsePositiveAmount(form.amount, editor.debt.currency);
  const interestMinor =
    form.interest.trim() === ''
      ? 0
      : (parsePositiveAmount(form.interest, editor.debt.currency) ?? 0);
  const paid = amountMinor ?? 0;
  const principalMinor = Math.min(paid, editor.principalOwedMinor);
  const excessMinor = paid > editor.principalOwedMinor ? paid - editor.principalOwedMinor : 0;
  return {
    amountMinor,
    principalMinor,
    excessMinor,
    interestMinor,
    chargeMinor,
    remainingMinor: Math.max(0, editor.outstandingMinor - principalMinor - chargeMinor),
    walletName: editor.wallets.find((w) => w.id === form.walletId)?.name ?? '',
    walletChangeMinor: paid + interestMinor + chargeMinor,
  };
}

/**
 * Posts one payment as one command (ADR-021). Above what is owed it needs the user's choice to
 * record the extra as a new opposite debt (ADR-004); otherwise it is an overpayment.
 */
export async function recordPayment(
  deps: AppDeps,
  { session }: OpenProfile,
  editor: PaymentEditor,
  form: PaymentForm,
  idempotencyKey: Uuid,
): Promise<DebtSettlement> {
  const wallet = editor.wallets.find((w) => w.id === form.walletId);
  if (!wallet) throw new DebtError('wallet', 'choose a wallet');
  const preview = paymentPreview(editor, form);
  if (preview.amountMinor === null) throw new DebtError('amount', 'not a positive amount');
  if (preview.excessMinor > 0 && !form.excessAsNewDebt) {
    throw new DebtError('overpayment', 'more than is owed');
  }
  const chargeText = form.charge.trim();
  let charge: { transactionId: Uuid; amountMinor: number; categoryId: Uuid } | null = null;
  if (chargeText !== '') {
    if (editor.debt.direction !== 'receivable') {
      throw new DebtError('lentChargePayable', 'charges are paid on money lent only');
    }
    if (parsePositiveAmount(chargeText, editor.debt.currency) === null) {
      throw new DebtError('charge', 'not a positive amount');
    }
    if (preview.chargeMinor > editor.unpaidChargesMinor) {
      throw new DebtError('chargeOverpayment', 'more than the unpaid charges');
    }
    if (!editor.interestCategories.some((o) => o.category.id === form.chargeCategoryId)) {
      throw new DebtError('chargeCategory', 'choose a category for the charges');
    }
    charge = {
      transactionId: editor.chargeTransactionId,
      amountMinor: preview.chargeMinor,
      categoryId: form.chargeCategoryId,
    };
  }
  // Extra beyond the principal becomes a new debt only once every charge is paid with it.
  if (preview.excessMinor > 0 && preview.chargeMinor !== editor.unpaidChargesMinor) {
    throw new DebtError('lentChargesUnpaid', 'pay the unpaid charges with it first');
  }
  const interestText = form.interest.trim();
  let interest: { transactionId: Uuid; amountMinor: number; categoryId: Uuid } | null = null;
  if (interestText !== '') {
    const amountMinor = parsePositiveAmount(interestText, editor.debt.currency);
    if (amountMinor === null) throw new DebtError('interest', 'not a positive amount');
    if (!editor.interestCategories.some((o) => o.category.id === form.interestCategoryId)) {
      throw new DebtError('interestCategory', 'choose a category for the interest');
    }
    interest = {
      transactionId: editor.interestTransactionId,
      amountMinor,
      categoryId: form.interestCategoryId,
    };
  }
  let occurredAt: string;
  try {
    occurredAt = instantOf(form.localDateTime, editor.timeZone);
  } catch {
    throw new DebtError('date', 'not a date');
  }
  const noteText = form.note.trim();
  const note = noteText === '' ? null : noteText;
  if (!NoteSchema.safeParse(note).success) throw new DebtError('note', 'note is too long');
  try {
    const settlement = await session.debts.settle(
      {
        settlementId: editor.settlementId,
        debtId: editor.debt.id,
        walletId: wallet.id,
        // A payment of charges alone moves no principal and has no movement (ADR-048, A1).
        movementId: preview.principalMinor > 0 ? editor.movementId : null,
        principalMinor: preview.principalMinor,
        interest,
        ...(charge === null ? {} : { charge }),
        excess:
          preview.excessMinor > 0
            ? {
                debtId: editor.excessDebtId,
                movementId: editor.excessMovementId,
                amountMinor: preview.excessMinor,
              }
            : null,
        note,
        // EP-038: a change to the principal or charges from another device sends this payment
        // to review instead of applying it to a different amount (ADR-021).
        expectedBasisMinor: debtBasisOf(editor.debt),
        occurredAt,
        occurredTz: editor.timeZone,
        occurredLocalDate: localDateOf(occurredAt, editor.timeZone),
      },
      idempotencyKey,
    );
    deps.events.emit(CHANGED);
    return settlement;
  } catch (error) {
    throw new DebtError(debtIssueOf(error), String(error));
  }
}

async function run<T>(deps: AppDeps, work: () => Promise<T>): Promise<T> {
  try {
    const result = await work();
    deps.events.emit(CHANGED);
    return result;
  } catch (error) {
    throw new DebtError(debtIssueOf(error), String(error));
  }
}

/** Reverses the payment's movement and interest together; the debt is owed again (ADR-021). */
export function voidPayment(
  deps: AppDeps,
  { session }: OpenProfile,
  settlement: Pick<DebtSettlement, 'id' | 'version'>,
  idempotencyKey: Uuid,
): Promise<DebtSettlement> {
  return run(deps, () =>
    session.debts.voidSettlement(settlement.id, settlement.version, idempotencyKey),
  );
}

/** Only without active payments; reverses any opening movement. */
export function voidDebt(
  deps: AppDeps,
  { session }: OpenProfile,
  debt: Pick<Debt, 'id' | 'version'>,
  idempotencyKey: Uuid,
): Promise<Debt> {
  return run(deps, () => session.debts.void(debt.id, debt.version, idempotencyKey));
}

/** Closes what is still owed, dated now, with no wallet effect (D8); EP-038 (Q4): a reason. */
export function writeOffDebt(
  deps: AppDeps,
  { session, profile }: OpenProfile,
  debt: Pick<Debt, 'id' | 'version'>,
  idempotencyKey: Uuid,
  reason: string | null = null,
): Promise<Debt> {
  const now = deps.clock.now();
  const text = reason?.trim() ?? '';
  if (text.length > 200) return Promise.reject(new DebtError('note', 'reason is too long'));
  return run(deps, () =>
    session.debts.writeOff(
      debt.id,
      {
        reason: text === '' ? null : text,
        occurredAt: now,
        occurredTz: profile.timeZone,
        occurredLocalDate: localDateOf(now, profile.timeZone),
      },
      debt.version,
      idempotencyKey,
    ),
  );
}

export function reopenDebt(
  deps: AppDeps,
  { session }: OpenProfile,
  debt: Pick<Debt, 'id' | 'version'>,
  idempotencyKey: Uuid,
): Promise<Debt> {
  return run(deps, () => session.debts.reopen(debt.id, debt.version, idempotencyKey));
}

/** The S02 Debts widget's figures (D9): open debts only, per currency and direction. */
export async function debtTotalsOf({
  session,
}: Pick<OpenProfile, 'session'>): Promise<DebtTotal[]> {
  const [debts, settlements] = await Promise.all([
    session.debts.list(),
    session.debts.listSettlements(),
  ]);
  return debtTotals(debts, settlements);
}

// ---------------------------------------------------------------------------------------------
// Financed purchases and debt charges (EP-038; ADR-021, ADR-030). The forms that build these
// inputs come with the screens (PR C); every write here is one ledger command.
// ---------------------------------------------------------------------------------------------

/** When something happened: an instant and the profile's zone. */
export interface DebtWhen {
  occurredAt: string;
}

function whenIn(timeZone: IanaTimeZone, occurredAt: string) {
  return { occurredAt, occurredTz: timeZone, occurredLocalDate: localDateOf(occurredAt, timeZone) };
}

/** ADR-021: the purchase, its debt, down payment and charges, in one command. */
export function buyInInstallments(
  deps: AppDeps,
  { session }: OpenProfile,
  input: FinancedPurchaseInput,
  idempotencyKey: Uuid,
): Promise<Debt> {
  return run(deps, () => session.debts.createFinancedPurchase(input, idempotencyKey));
}

/** Principal repaid by active payments, as this device sees it (the review check, ADR-021). */
async function repaidNow({ session }: OpenProfile, debt: Debt): Promise<number> {
  return settledOf(debt, await session.debts.settlementsOf(debt.id));
}

/** ADR-021: corrects the price of a financed purchase; no cash moves. */
export async function correctPurchasePrice(
  deps: AppDeps,
  open: OpenProfile,
  purchase: Pick<Transaction, 'id' | 'version' | 'financedByDebtId'>,
  amountMinor: number,
  idempotencyKey: Uuid,
): Promise<void> {
  const debt =
    purchase.financedByDebtId === undefined
      ? null
      : await open.session.debts.get(purchase.financedByDebtId);
  if (!debt) throw new DebtError('notFinanced', 'not a financed purchase');
  const expectedRepaidMinor = await repaidNow(open, debt);
  await run(deps, () =>
    open.session.debts.correctFinancedPurchase(
      {
        transactionId: purchase.id,
        // Derived from the action's key, so a retry sends the same command.
        correctionId: uuidV5(idempotencyKey, 'correction'),
        amountMinor,
        expectedRepaidMinor,
        ...whenIn(open.profile.timeZone, deps.clock.now()),
      },
      purchase.version,
      idempotencyKey,
    ),
  );
}

/** EP-038 (D6): a charge on a debt the user owes, paid now or added to the debt. */
export function addChargeToDebt(
  deps: AppDeps,
  { session, profile }: OpenProfile,
  debt: Pick<Debt, 'id' | 'version'>,
  charge: DebtChargeInput,
  when: DebtWhen,
  idempotencyKey: Uuid,
): Promise<Debt> {
  return run(deps, () =>
    session.debts.addCharge(
      { debtId: debt.id, charge, ...whenIn(profile.timeZone, when.occurredAt) },
      debt.version,
      idempotencyKey,
    ),
  );
}

export function voidDebtCharge(
  deps: AppDeps,
  { session }: OpenProfile,
  debt: Pick<Debt, 'id' | 'version'>,
  chargeId: Uuid,
  idempotencyKey: Uuid,
): Promise<Debt> {
  return run(deps, () =>
    session.debts.voidCharge({ debtId: debt.id, chargeId }, debt.version, idempotencyKey),
  );
}

/** EP-038 (Q1): part of a charge added to the debt given back, with no cash. */
export async function rebateDebtCharge(
  deps: AppDeps,
  open: OpenProfile,
  debt: Debt,
  chargeId: Uuid,
  amountMinor: number,
  when: DebtWhen,
  idempotencyKey: Uuid,
): Promise<Debt> {
  const expectedRepaidMinor = await repaidNow(open, debt);
  return run(deps, () =>
    open.session.debts.rebateCharge(
      {
        debtId: debt.id,
        chargeId,
        rebateId: uuidV5(idempotencyKey, 'rebate'),
        amountMinor,
        expectedRepaidMinor,
        ...whenIn(open.profile.timeZone, when.occurredAt),
      },
      debt.version,
      idempotencyKey,
    ),
  );
}

/** What an early settlement does, before it is confirmed (EP-038, Q5). */
export interface EarlySettlementPreview {
  owedMinor: number;
  rebateMinor: number;
  discountMinor: number;
  /** Settlement fees or interest typed with the payment; an expense when paid. */
  feeMinor: number;
  /** Principal paid now: what is owed less rebates and discount. */
  finalPaymentMinor: number;
  /** Cash leaving the wallet: the final payment and the fees. */
  walletChangeMinor: number;
  /** Always 0 once confirmed; shown so the user sees the debt closes. */
  remainingAfterMinor: number;
}

export function earlySettlementPreview(
  owedMinor: number,
  rebateMinors: readonly number[],
  discountMinor: number,
  feeMinor: number,
): EarlySettlementPreview {
  let rebateMinor = 0;
  for (const r of rebateMinors) rebateMinor = checkedAdd(rebateMinor, r);
  const finalPaymentMinor = checkedSubtract(checkedSubtract(owedMinor, rebateMinor), discountMinor);
  return {
    owedMinor,
    rebateMinor,
    discountMinor,
    feeMinor,
    finalPaymentMinor,
    walletChangeMinor: checkedAdd(finalPaymentMinor, feeMinor),
    remainingAfterMinor: 0,
  };
}

/**
 * What an early settlement form starts from: the debt, what is owed and the principal repaid,
 * read once when the form opens, so a retried save sends the same command (as `paymentEditor`).
 */
export interface EarlySettlementEditor {
  debt: Debt;
  owedMinor: number;
  repaidMinor: number;
}

export async function earlySettlementEditor(
  { session }: OpenProfile,
  debtId: Uuid,
): Promise<EarlySettlementEditor | null> {
  const debt = await session.debts.get(debtId);
  if (!debt || debt.status === 'void' || debt.writeOff !== null) return null;
  const settlements = await session.debts.settlementsOf(debt.id);
  const owedMinor = outstandingOf(debt, settlements);
  if (owedMinor === 0) return null;
  return { debt, owedMinor, repaidMinor: settledOf(debt, settlements) };
}

/** EP-038 (D4, Q5): payment, rebates, discount and fee in one command. */
export async function settleDebtEarly(
  deps: AppDeps,
  open: OpenProfile,
  editor: EarlySettlementEditor,
  input: {
    walletId: Uuid;
    rebates: { chargeId: Uuid; amountMinor: number }[];
    discount: { amountMinor: number; reason: string | null } | null;
    fee: Omit<DebtInterestInput, 'transactionId'> | null;
    note: string | null;
  } & DebtWhen,
  idempotencyKey: Uuid,
): Promise<Debt> {
  const { debt } = editor;
  const preview = earlySettlementPreview(
    editor.owedMinor,
    input.rebates.map((r) => r.amountMinor),
    input.discount?.amountMinor ?? 0,
    input.fee?.amountMinor ?? 0,
  );
  if (preview.finalPaymentMinor <= 0) {
    throw new DebtError('settlementMismatch', 'nothing left to pay');
  }
  const payload: EarlySettlementInput = {
    // Derived from the action's key, so a retry sends the same command.
    settlementId: uuidV5(idempotencyKey, 'settlement'),
    debtId: debt.id,
    walletId: input.walletId,
    movementId: uuidV5(idempotencyKey, 'movement'),
    principalMinor: preview.finalPaymentMinor,
    interest:
      input.fee === null ? null : { transactionId: uuidV5(idempotencyKey, 'fee'), ...input.fee },
    rebates: input.rebates.map((r) => ({
      ...r,
      rebateId: uuidV5(idempotencyKey, `rebate:${r.chargeId}`),
    })),
    discount: input.discount,
    note: input.note,
    expectedRepaidMinor: editor.repaidMinor,
    ...whenIn(open.profile.timeZone, input.occurredAt),
  };
  return run(deps, () => open.session.debts.settleEarly(payload, debt.version, idempotencyKey));
}

// ---------------------------------------------------------------------------------------------
// Partial forgiveness and charges on money lent (ADR-048; EP-105). Each write is one ledger
// command carrying what was owed as this device saw it, so a change from another device goes to
// review (ADR-007). Record ids derive from the action's key, so a retry sends the same command.
// ---------------------------------------------------------------------------------------------

/** What is owed now, as this device sees it (the review check, ADR-048). */
async function owedNow({ session }: OpenProfile, debt: Debt): Promise<number> {
  return outstandingOf(debt, await session.debts.settlementsOf(debt.id));
}

function reasonOf(reason: string | null): string | null {
  const text = reason?.trim() ?? '';
  if (text.length > 200) throw new DebtError('note', 'reason is too long');
  return text === '' ? null : text;
}

/** D5: lowers what is owed from its date with no wallet effect; never income or expense. */
export async function forgiveDebt(
  deps: AppDeps,
  open: OpenProfile,
  debt: Debt,
  amountMinor: number,
  reason: string | null,
  when: DebtWhen,
  idempotencyKey: Uuid,
): Promise<Debt> {
  const payload = {
    debtId: debt.id,
    forgivenessId: uuidV5(idempotencyKey, 'forgiveness'),
    amountMinor,
    reason: reasonOf(reason),
    expectedOwedMinor: await owedNow(open, debt),
    ...whenIn(open.profile.timeZone, when.occurredAt),
  };
  return run(deps, () => open.session.debts.forgive(payload, debt.version, idempotencyKey));
}

/** D5: the forgiveness stays in the history with its cancel time; what it took is owed again. */
export function cancelDebtForgiveness(
  deps: AppDeps,
  { session }: OpenProfile,
  debt: Pick<Debt, 'id' | 'version'>,
  forgivenessId: Uuid,
  idempotencyKey: Uuid,
): Promise<Debt> {
  return run(deps, () =>
    session.debts.cancelForgiveness(
      { debtId: debt.id, forgivenessId },
      debt.version,
      idempotencyKey,
    ),
  );
}

/** D6: a charge on money lent raises what is owed, with no wallet effect and no income. */
export function addLentCharge(
  deps: AppDeps,
  { session, profile }: OpenProfile,
  debt: Pick<Debt, 'id' | 'version'>,
  charge: { kind: LentCharge['kind']; amountMinor: number; note: string | null },
  when: DebtWhen,
  idempotencyKey: Uuid,
): Promise<Debt> {
  const note = charge.note?.trim() ?? '';
  if (!NoteSchema.safeParse(note === '' ? null : note).success) {
    return Promise.reject(new DebtError('note', 'note is too long'));
  }
  return run(deps, () =>
    session.debts.addLentCharge(
      {
        debtId: debt.id,
        chargeId: uuidV5(idempotencyKey, 'lentCharge'),
        kind: charge.kind,
        amountMinor: charge.amountMinor,
        note: note === '' ? null : note,
        ...whenIn(profile.timeZone, when.occurredAt),
      },
      debt.version,
      idempotencyKey,
    ),
  );
}

/** D6: an unpaid charge's amount or date, never below what is paid of it. */
export async function correctLentCharge(
  deps: AppDeps,
  open: OpenProfile,
  debt: Debt,
  chargeId: Uuid,
  amountMinor: number,
  when: DebtWhen,
  idempotencyKey: Uuid,
): Promise<Debt> {
  const payload = {
    debtId: debt.id,
    chargeId,
    amountMinor,
    expectedOwedMinor: await owedNow(open, debt),
    ...whenIn(open.profile.timeZone, when.occurredAt),
  };
  return run(deps, () =>
    open.session.debts.correctLentCharge(payload, debt.version, idempotencyKey),
  );
}

/** A2: waives part of what is unpaid of a charge, with no income. */
export async function waiveLentCharge(
  deps: AppDeps,
  open: OpenProfile,
  debt: Debt,
  chargeId: Uuid,
  amountMinor: number,
  when: DebtWhen,
  idempotencyKey: Uuid,
): Promise<Debt> {
  const payload = {
    debtId: debt.id,
    chargeId,
    waiveId: uuidV5(idempotencyKey, 'waive'),
    amountMinor,
    expectedOwedMinor: await owedNow(open, debt),
    ...whenIn(open.profile.timeZone, when.occurredAt),
  };
  return run(deps, () => open.session.debts.waiveLentCharge(payload, debt.version, idempotencyKey));
}

/** Cancels a charge nothing of which is paid; it stays in the history, marked. */
export async function voidLentCharge(
  deps: AppDeps,
  open: OpenProfile,
  debt: Debt,
  chargeId: Uuid,
  idempotencyKey: Uuid,
): Promise<Debt> {
  const payload = { debtId: debt.id, chargeId, expectedOwedMinor: await owedNow(open, debt) };
  return run(deps, () => open.session.debts.voidLentCharge(payload, debt.version, idempotencyKey));
}
