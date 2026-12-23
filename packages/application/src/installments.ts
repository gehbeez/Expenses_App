// EP-038 PR C: the forms behind the installment screens (S15, S04, S05), shared by web and
// Android so both parse, preview and save the same way. Every write is one of the PR A and PR B
// use cases; nothing here adds a rule of its own.
import {
  FEES_CATEGORY_KEY,
  AssetNameSchema,
  NoteSchema,
  WriteOffReasonSchema,
  type AssetKind,
  type CurrencyCode,
  type Debt,
  type DebtChargeInput,
  type DebtChargeKind,
  type IanaTimeZone,
  type Person,
  type ReminderDays,
  type ScheduleFrequency,
  type Uuid,
  type Wallet,
} from '@expense-planner/contracts';
import {
  chargeRemainingOf,
  checkedAdd,
  checkedSubtract,
  generateSchedule,
  scheduleDueDate,
  instantOf,
  localDateOf,
  localDateTimeOf,
  parsePercentBasisPoints,
  scheduleVersionIdOf,
  type PlannedItem,
} from '@expense-planner/domain';
import { saveSchedule, scheduleEditor } from './debtSchedules.ts';
import { AssetError, type AssetIssue } from './assets.ts';
import { buyAssetFinanced } from './financedAssets.ts';
import {
  addChargeToDebt,
  buyInInstallments,
  DebtError,
  type DebtIssue,
  earlySettlementEditor,
  earlySettlementPreview,
  settleDebtEarly,
  type EarlySettlementEditor,
  type EarlySettlementPreview,
} from './debts.ts';
import type { AppDeps, OpenProfile } from './onboarding.ts';
import {
  amountText,
  categoryOptionsInTreeOrder,
  parsePositiveAmount,
  type CategoryOption,
} from './transactions.ts';

/** Most charges the purchase form takes (MAX_PURCHASE_CHARGES in contracts). */
export const FORM_CHARGES_MAX = 10;
/** Most installments the form lays out. */
export const FORM_INSTALLMENTS_MAX = 600;

export type InstallmentFrequency = Exclude<ScheduleFrequency, 'custom'>;
export const INSTALLMENT_FREQUENCIES: readonly InstallmentFrequency[] = [
  'weekly',
  'biweekly',
  'monthly',
  'quarterly',
];
export const CHARGE_KINDS: readonly DebtChargeKind[] = [
  'financing',
  'administrative',
  'latePayment',
];

/** "" is "nothing typed"; anything else must be an amount above zero. */
function optionalAmount(text: string, currency: CurrencyCode): number | null | 'invalid' {
  if (text.trim() === '') return null;
  return parsePositiveAmount(text, currency) ?? 'invalid';
}

function noteOf(text: string): string | null {
  const t = text.trim();
  const note = t === '' ? null : t;
  if (!NoteSchema.safeParse(note).success) throw new DebtError('note', 'note is too long');
  return note;
}

// ---------------------------------------------------------------------------------------------
// Buy in installments (ADR-021, plan section 2 item 1)
// ---------------------------------------------------------------------------------------------

export interface ChargeForm {
  kind: DebtChargeKind;
  amount: string;
  /** Added to what is owed (no wallet effect), or paid now from `walletId`. */
  addedToDebt: boolean;
  categoryId: string;
}

export interface InstallmentPurchaseForm {
  /** What was bought: the purchase's note. */
  description: string;
  categoryId: string;
  /** The cash price. */
  amount: string;
  /** The wallet that holds the purchase (no balance effect) and pays the down payment. */
  walletId: string;
  localDateTime: string;
  personId: string;
  counterpartyName: string;
  downPayment: string;
  charges: ChargeForm[];
  count: string;
  frequency: InstallmentFrequency;
  firstDueDate: string;
  /** Interest expected with each installment, or ''. */
  interestPerInstallment: string;
  reminderDaysBefore: ReminderDays | null;
  /**
   * EP-117 (ADR-054): the purchase is an asset. Its price is then never an expense: the down
   * payment is an `ASSET_BUY`, the rest a debt, and the asset's cost is the full price. The
   * description is the asset's name; no category is asked for the price (charges keep theirs).
   */
  asAsset: boolean;
  assetKind: AssetKind;
  /** Your ownership in percent, "100" by default. */
  ownership: string;
}

export interface InstallmentPurchaseEditor {
  /** Chosen once per form, so a retried save writes the same records. */
  transactionId: Uuid;
  debtId: Uuid;
  /** EP-117: the asset's id, when the purchase is an asset. */
  assetId: Uuid;
  settlementId: Uuid;
  movementId: Uuid;
  chargeIds: Uuid[];
  timeZone: IanaTimeZone;
  wallets: Wallet[];
  expenseCategories: CategoryOption[];
  feesCategoryId: string;
  people: Person[];
  initial: InstallmentPurchaseForm;
}

/** S04's typed values handed over by "Buy in installments" (plan, D8). */
export interface InstallmentPrefill {
  amount?: string | undefined;
  categoryId?: string | undefined;
  walletId?: string | undefined;
  description?: string | undefined;
  localDateTime?: string | undefined;
}

export async function installmentPurchaseEditor(
  deps: AppDeps,
  { session, profile }: OpenProfile,
  prefill: InstallmentPrefill = {},
): Promise<InstallmentPurchaseEditor> {
  const [wallets, categories, people] = await Promise.all([
    session.wallets.list(),
    session.categories.list(),
    session.people.list(),
  ]);
  const usable = wallets.filter((w) => w.archivedAt === null && w.deletedAt === null);
  const expenseCategories = categoryOptionsInTreeOrder(
    categories,
    'expense',
    profile.locale,
    (c) => c.archivedAt === null && c.deletedAt === null,
  );
  const fees = expenseCategories.find((o) => o.category.seedKey === FEES_CATEGORY_KEY);
  const now = localDateTimeOf(deps.clock.now(), profile.timeZone);
  const wallet =
    usable.find((w) => w.id === prefill.walletId) ??
    usable.find((w) => w.currency === profile.baseCurrency) ??
    usable[0];
  return {
    transactionId: deps.ids.newId(),
    debtId: deps.ids.newId(),
    assetId: deps.ids.newId(),
    settlementId: deps.ids.newId(),
    movementId: deps.ids.newId(),
    chargeIds: Array.from({ length: FORM_CHARGES_MAX * 2 }, () => deps.ids.newId()),
    timeZone: profile.timeZone,
    wallets: usable,
    expenseCategories,
    feesCategoryId: fees?.category.id ?? '',
    people: people.filter((p) => p.archivedAt === null && p.deletedAt === null),
    initial: {
      description: prefill.description ?? '',
      categoryId: prefill.categoryId ?? '',
      amount: prefill.amount ?? '',
      walletId: wallet?.id ?? '',
      localDateTime: prefill.localDateTime ?? now,
      personId: '',
      counterpartyName: '',
      downPayment: '',
      charges: [],
      count: '12',
      frequency: 'monthly',
      // One month after today by default, as most plans start (D15); editable.
      firstDueDate: scheduleDueDate(now.slice(0, 10), 'monthly', 1),
      interestPerInstallment: '',
      reminderDaysBefore: null,
      asAsset: false,
      assetKind: 'vehicle',
      ownership: '100',
    },
  };
}

export interface InstallmentPurchasePreview {
  currency: CurrencyCode | null;
  priceMinor: number | null;
  downPaymentMinor: number;
  /** Price less down payment. */
  financedMinor: number | null;
  chargesAddedMinor: number;
  chargesPaidMinor: number;
  /** Financed principal plus charges added: what is owed right after saving (Q2). */
  obligationMinor: number | null;
  interestPerInstallmentMinor: number | null;
  /** The installments, or null until the amounts, count and first date are valid. */
  items: PlannedItem[] | null;
  /** Expected interest of all installments; a forecast, never owed until paid (ADR-030). */
  expectedInterestMinor: number;
  /** Cash leaving the wallet today: down payment and charges paid now. */
  paidTodayMinor: number;
}

/** What the purchase would record, before saving (plan, section 3). */
export function installmentPurchasePreview(
  editor: InstallmentPurchaseEditor,
  form: InstallmentPurchaseForm,
): InstallmentPurchasePreview {
  const wallet = editor.wallets.find((w) => w.id === form.walletId) ?? null;
  const currency = wallet?.currency ?? null;
  const parse = (text: string) => {
    if (!currency) return null;
    const v = optionalAmount(text, currency);
    return v === 'invalid' ? null : v;
  };
  const price = parse(form.amount);
  const down = parse(form.downPayment) ?? 0;
  let added = 0;
  let paid = 0;
  for (const c of form.charges) {
    const v = parse(c.amount) ?? 0;
    if (c.addedToDebt) added = checkedAdd(added, v);
    else paid = checkedAdd(paid, v);
  }
  const financed = price === null || down >= price ? null : checkedSubtract(price, down);
  const obligation = financed === null ? null : checkedAdd(financed, added);
  const interest = parse(form.interestPerInstallment);
  const count = Number(form.count);
  const items =
    obligation !== null &&
    Number.isInteger(count) &&
    count >= 1 &&
    count <= FORM_INSTALLMENTS_MAX &&
    /^\d{4}-\d{2}-\d{2}$/.test(form.firstDueDate)
      ? generateSchedule({
          firstDueDate: form.firstDueDate,
          count,
          frequency: form.frequency,
          totalMinor: obligation,
          interestPerItemMinor: interest,
        })
      : null;
  return {
    currency,
    priceMinor: price,
    downPaymentMinor: down,
    financedMinor: financed,
    chargesAddedMinor: added,
    chargesPaidMinor: paid,
    obligationMinor: obligation,
    interestPerInstallmentMinor: interest,
    items,
    expectedInterestMinor: items ? (interest ?? 0) * items.length : 0,
    paidTodayMinor: checkedAdd(down, paid),
  };
}

const ASSET_ISSUES: Partial<Record<AssetIssue, DebtIssue>> = {
  name: 'assetName',
  ownership: 'ownership',
  wallet: 'wallet',
  walletInactive: 'wallet',
  currencyMismatch: 'wallet',
  date: 'date',
  downPaymentTooLarge: 'downPaymentTooLarge',
  conflict: 'conflict',
  notFound: 'notFound',
  upgradeRequired: 'upgradeRequired',
};

/** EP-117: the asset, its debt, down payment and charges in one command; returns the debt. */
async function financedAsset(
  deps: AppDeps,
  open: OpenProfile,
  editor: InstallmentPurchaseEditor,
  input: {
    name: string;
    kind: AssetKind;
    ownershipBasisPoints: number;
    currency: CurrencyCode;
    priceMinor: number;
    downPaymentMinor: number;
    walletId: Uuid;
    personId: Uuid | null;
    counterpartyName: string | null;
    reminderDaysBefore: ReminderDays | null;
    charges: DebtChargeInput[];
    occurredAt: string;
    purchaseDate: string;
    idempotencyKey: Uuid;
  },
): Promise<Debt> {
  try {
    await buyAssetFinanced(
      deps,
      open,
      {
        assetId: editor.assetId,
        debtId: editor.debtId,
        name: input.name,
        kind: input.kind,
        // The value when acquired is the price paid; a valuation changes it later (ADR-023).
        valueMinor: input.priceMinor,
        ownershipBasisPoints: input.ownershipBasisPoints,
        note: null,
        currency: input.currency,
        priceMinor: input.priceMinor,
        downPayment:
          input.downPaymentMinor > 0
            ? {
                walletId: input.walletId,
                movementId: editor.movementId,
                amountMinor: input.downPaymentMinor,
              }
            : null,
        personId: input.personId,
        counterpartyName: input.counterpartyName,
        dueDate: null,
        ...(input.reminderDaysBefore === null
          ? {}
          : { reminderDaysBefore: input.reminderDaysBefore }),
        debtNote: null,
        charges: input.charges,
        occurredAt: input.occurredAt,
        occurredTz: editor.timeZone,
        occurredLocalDate: input.purchaseDate,
      },
      input.idempotencyKey,
    );
  } catch (e) {
    // The form speaks in debt issues, as its screens show them; the asset's own checks map here.
    if (e instanceof AssetError) throw new DebtError(ASSET_ISSUES[e.issue] ?? 'generic', e.message);
    throw e;
  }
  const debt = await open.session.debts.get(editor.debtId);
  if (!debt) throw new DebtError('notFound', 'the debt was not saved');
  return debt;
}

/**
 * Records the purchase, its debt, down payment and charges (one command), then the schedule's
 * first version. The schedule is a plan only: if it could not be saved, the purchase stands and
 * the schedule can be added from the debt (S15).
 */
export async function saveInstallmentPurchase(
  deps: AppDeps,
  open: OpenProfile,
  editor: InstallmentPurchaseEditor,
  form: InstallmentPurchaseForm,
  idempotencyKey: Uuid,
): Promise<Debt> {
  const wallet = editor.wallets.find((w) => w.id === form.walletId);
  if (!wallet) throw new DebtError('wallet', 'choose a wallet');
  if (!form.asAsset && !editor.expenseCategories.some((o) => o.category.id === form.categoryId)) {
    throw new DebtError('category', 'choose a category');
  }
  const assetName = AssetNameSchema.safeParse(form.description);
  if (form.asAsset && !assetName.success) throw new DebtError('assetName', 'name the asset');
  const ownershipBasisPoints = form.asAsset ? parsePercentBasisPoints(form.ownership) : null;
  if (form.asAsset && ownershipBasisPoints === null) {
    throw new DebtError('ownership', 'not a share');
  }
  const personId = form.personId === '' ? null : form.personId;
  const name = form.counterpartyName.trim();
  if (personId === null && (name.length < 1 || name.length > 80)) {
    throw new DebtError('counterparty', 'a person or a name is needed');
  }
  const preview = installmentPurchasePreview(editor, form);
  if (preview.priceMinor === null) throw new DebtError('amount', 'not a positive amount');
  if (optionalAmount(form.downPayment, wallet.currency) === 'invalid') {
    throw new DebtError('downPayment', 'not an amount');
  }
  if (preview.financedMinor === null) throw new DebtError('downPaymentTooLarge', 'too large');
  if (form.charges.length > FORM_CHARGES_MAX) throw new DebtError('charge', 'too many charges');
  const charges: DebtChargeInput[] = [];
  for (const [n, c] of form.charges.entries()) {
    const amount = optionalAmount(c.amount, wallet.currency);
    if (amount === null || amount === 'invalid') throw new DebtError('charge', 'charge amount');
    if (!editor.expenseCategories.some((o) => o.category.id === c.categoryId)) {
      throw new DebtError('charge', 'charge category');
    }
    charges.push({
      chargeId: editor.chargeIds[n * 2]!,
      transactionId: editor.chargeIds[n * 2 + 1]!,
      kind: c.kind,
      amountMinor: amount,
      addedToDebt: c.addedToDebt,
      walletId: wallet.id,
      categoryId: c.categoryId,
      note: null,
    });
  }
  if (optionalAmount(form.interestPerInstallment, wallet.currency) === 'invalid') {
    throw new DebtError('interest', 'not an amount');
  }
  if (!preview.items) throw new DebtError('schedule', 'installments cannot be laid out');
  let occurredAt: string;
  try {
    occurredAt = instantOf(form.localDateTime, editor.timeZone);
  } catch {
    throw new DebtError('date', 'not a date');
  }
  const purchaseDate = localDateOf(occurredAt, editor.timeZone);
  if (form.firstDueDate < purchaseDate) throw new DebtError('dueDate', 'before the purchase');
  const note = noteOf(form.description);
  const debt = form.asAsset
    ? await financedAsset(deps, open, editor, {
        name: assetName.data!,
        kind: form.assetKind,
        ownershipBasisPoints: ownershipBasisPoints!,
        currency: wallet.currency,
        priceMinor: preview.priceMinor,
        downPaymentMinor: preview.downPaymentMinor,
        walletId: wallet.id,
        personId,
        counterpartyName: personId === null ? name : null,
        reminderDaysBefore: form.reminderDaysBefore,
        charges,
        occurredAt,
        purchaseDate,
        idempotencyKey,
      })
    : await buyInInstallments(
        deps,
        open,
        {
          transactionId: editor.transactionId,
          debtId: editor.debtId,
          walletId: wallet.id,
          categoryId: form.categoryId,
          amountMinor: preview.priceMinor,
          note,
          priority: null,
          personId,
          counterpartyName: personId === null ? name : null,
          dueDate: null,
          ...(form.reminderDaysBefore === null
            ? {}
            : { reminderDaysBefore: form.reminderDaysBefore }),
          debtNote: null,
          downPayment:
            preview.downPaymentMinor > 0
              ? {
                  settlementId: editor.settlementId,
                  movementId: editor.movementId,
                  walletId: wallet.id,
                  amountMinor: preview.downPaymentMinor,
                }
              : null,
          charges,
          occurredAt,
          occurredTz: editor.timeZone,
          occurredLocalDate: purchaseDate,
        },
        idempotencyKey,
      );
  // The first version, unless a retry already saved it.
  const existing = await open.session.debtSchedules.listFor(debt.id);
  if (!existing.versions.some((v) => v.id === scheduleVersionIdOf(debt.id, 1))) {
    const schedule = await scheduleEditor(deps, open, debt.id);
    if (schedule) {
      await saveSchedule(deps, open, schedule, {
        frequency: form.frequency,
        reason: 'created',
        items: preview.items,
      });
    }
  }
  return debt;
}

// ---------------------------------------------------------------------------------------------
// A charge on a debt (D6), a rebate (Q1), a price correction (ADR-021)
// ---------------------------------------------------------------------------------------------

export interface ChargeEditor {
  debt: Debt;
  chargeId: Uuid;
  transactionId: Uuid;
  timeZone: IanaTimeZone;
  /** Active wallets in the debt's currency. */
  wallets: Wallet[];
  expenseCategories: CategoryOption[];
  initial: ChargeForm & { walletId: string; localDateTime: string };
}

export async function chargeEditor(
  deps: AppDeps,
  { session, profile }: OpenProfile,
  debtId: Uuid,
): Promise<ChargeEditor | null> {
  const debt = await session.debts.get(debtId);
  if (!debt || debt.status !== 'posted' || debt.writeOff !== null) return null;
  if (debt.direction !== 'payable') return null;
  const [wallets, categories] = await Promise.all([
    session.wallets.list(),
    session.categories.list(),
  ]);
  const usable = wallets.filter(
    (w) => w.currency === debt.currency && w.archivedAt === null && w.deletedAt === null,
  );
  const expenseCategories = categoryOptionsInTreeOrder(
    categories,
    'expense',
    profile.locale,
    (c) => c.archivedAt === null && c.deletedAt === null,
  );
  const fees = expenseCategories.find((o) => o.category.seedKey === FEES_CATEGORY_KEY);
  return {
    debt,
    chargeId: deps.ids.newId(),
    transactionId: deps.ids.newId(),
    timeZone: profile.timeZone,
    wallets: usable,
    expenseCategories,
    initial: {
      kind: 'latePayment',
      amount: '',
      addedToDebt: true,
      categoryId: fees?.category.id ?? '',
      walletId: usable[0]?.id ?? '',
      localDateTime: localDateTimeOf(deps.clock.now(), profile.timeZone),
    },
  };
}

export async function saveCharge(
  deps: AppDeps,
  open: OpenProfile,
  editor: ChargeEditor,
  form: ChargeEditor['initial'],
  idempotencyKey: Uuid,
): Promise<Debt> {
  const amount = parsePositiveAmount(form.amount, editor.debt.currency);
  if (amount === null) throw new DebtError('amount', 'not a positive amount');
  const wallet = editor.wallets.find((w) => w.id === form.walletId);
  if (!wallet) throw new DebtError('wallet', 'choose a wallet');
  if (!editor.expenseCategories.some((o) => o.category.id === form.categoryId)) {
    throw new DebtError('category', 'choose a category');
  }
  let occurredAt: string;
  try {
    occurredAt = instantOf(form.localDateTime, editor.timeZone);
  } catch {
    throw new DebtError('date', 'not a date');
  }
  return addChargeToDebt(
    deps,
    open,
    editor.debt,
    {
      chargeId: editor.chargeId,
      transactionId: editor.transactionId,
      kind: form.kind,
      amountMinor: amount,
      addedToDebt: form.addedToDebt,
      walletId: wallet.id,
      categoryId: form.categoryId,
      note: null,
    },
    { occurredAt },
    idempotencyKey,
  );
}

/** A typed amount in the debt's currency, for the rebate and price-correction dialogs. */
export function parseDebtAmount(debt: Pick<Debt, 'currency'>, text: string): number | null {
  return parsePositiveAmount(text, debt.currency);
}

/** What is left of each charge added to the debt, for the rebate and early-settlement forms. */
export function rebatableCharges(
  debt: Debt,
): { chargeId: Uuid; kind: DebtChargeKind; leftMinor: number }[] {
  return (debt.charges ?? [])
    .filter((c) => c.addedToDebt && c.status === 'posted')
    .map((c) => ({ chargeId: c.id, kind: c.kind, leftMinor: chargeRemainingOf(c) }))
    .filter((c) => c.leftMinor > 0);
}

// ---------------------------------------------------------------------------------------------
// Early settlement (D4, Q5)
// ---------------------------------------------------------------------------------------------

export interface EarlySettlementForm {
  walletId: string;
  /** By charge id: rebate typed for that charge, or ''. */
  rebates: Record<string, string>;
  discount: string;
  discountReason: string;
  fee: string;
  feeCategoryId: string;
  localDateTime: string;
  note: string;
}

export interface EarlySettlementScreen {
  editor: EarlySettlementEditor;
  timeZone: IanaTimeZone;
  wallets: Wallet[];
  expenseCategories: CategoryOption[];
  charges: ReturnType<typeof rebatableCharges>;
  initial: EarlySettlementForm;
}

export async function earlySettlementScreen(
  deps: AppDeps,
  open: OpenProfile,
  debtId: Uuid,
): Promise<EarlySettlementScreen | null> {
  const editor = await earlySettlementEditor(open, debtId);
  if (!editor) return null;
  const { session, profile } = open;
  const [wallets, categories] = await Promise.all([
    session.wallets.list(),
    session.categories.list(),
  ]);
  const usable = wallets.filter(
    (w) => w.currency === editor.debt.currency && w.archivedAt === null && w.deletedAt === null,
  );
  const kind = editor.debt.direction === 'payable' ? 'expense' : 'income';
  const expenseCategories = categoryOptionsInTreeOrder(
    categories,
    kind,
    profile.locale,
    (c) => c.archivedAt === null && c.deletedAt === null,
  );
  const fees = expenseCategories.find((o) => o.category.seedKey === FEES_CATEGORY_KEY);
  return {
    editor,
    timeZone: profile.timeZone,
    wallets: usable,
    expenseCategories,
    charges: rebatableCharges(editor.debt),
    initial: {
      walletId: usable[0]?.id ?? '',
      rebates: {},
      discount: '',
      discountReason: '',
      fee: '',
      feeCategoryId: kind === 'expense' ? (fees?.category.id ?? '') : '',
      localDateTime: localDateTimeOf(deps.clock.now(), profile.timeZone),
      note: '',
    },
  };
}

/** The confirmation's figures (Q5), or null while a typed amount is not valid. */
export function earlySettlementFormPreview(
  screen: EarlySettlementScreen,
  form: EarlySettlementForm,
): EarlySettlementPreview | null {
  const currency = screen.editor.debt.currency;
  const rebates: number[] = [];
  for (const c of screen.charges) {
    const v = optionalAmount(form.rebates[c.chargeId] ?? '', currency);
    if (v === 'invalid' || (v !== null && v > c.leftMinor)) return null;
    if (v !== null) rebates.push(v);
  }
  const discount = optionalAmount(form.discount, currency);
  const fee = optionalAmount(form.fee, currency);
  if (discount === 'invalid' || fee === 'invalid') return null;
  const preview = earlySettlementPreview(screen.editor.owedMinor, rebates, discount ?? 0, fee ?? 0);
  return preview.finalPaymentMinor > 0 ? preview : null;
}

export async function saveEarlySettlement(
  deps: AppDeps,
  open: OpenProfile,
  screen: EarlySettlementScreen,
  form: EarlySettlementForm,
  idempotencyKey: Uuid,
): Promise<Debt> {
  const preview = earlySettlementFormPreview(screen, form);
  if (!preview) throw new DebtError('settlementMismatch', 'the amounts do not settle the debt');
  const wallet = screen.wallets.find((w) => w.id === form.walletId);
  if (!wallet) throw new DebtError('wallet', 'choose a wallet');
  const currency = screen.editor.debt.currency;
  const reasonText = form.discountReason.trim();
  const reason = reasonText === '' ? null : reasonText;
  if (reason !== null && !WriteOffReasonSchema.safeParse(reason).success) {
    throw new DebtError('note', 'reason is too long');
  }
  if (
    preview.feeMinor > 0 &&
    !screen.expenseCategories.some((o) => o.category.id === form.feeCategoryId)
  ) {
    throw new DebtError('interestCategory', 'choose a category for the fee');
  }
  let occurredAt: string;
  try {
    occurredAt = instantOf(form.localDateTime, screen.timeZone);
  } catch {
    throw new DebtError('date', 'not a date');
  }
  const rebates = screen.charges
    .map((c) => ({
      chargeId: c.chargeId,
      amountMinor: parsePositiveAmount(form.rebates[c.chargeId] ?? '', currency) ?? 0,
    }))
    .filter((r) => r.amountMinor > 0);
  return settleDebtEarly(
    deps,
    open,
    screen.editor,
    {
      walletId: wallet.id,
      rebates,
      discount: preview.discountMinor > 0 ? { amountMinor: preview.discountMinor, reason } : null,
      fee:
        preview.feeMinor > 0
          ? { amountMinor: preview.feeMinor, categoryId: form.feeCategoryId }
          : null,
      note: noteOf(form.note),
      occurredAt,
    },
    idempotencyKey,
  );
}

/** "123.45" in the debt's currency, for prefilled fields. */
export function debtAmountText(debt: Pick<Debt, 'currency'>, minor: number): string {
  return amountText(minor, debt.currency);
}
