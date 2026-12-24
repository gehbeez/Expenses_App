// S04 transaction editor and S05 transaction details (EP-010). Every save is at most one ledger
// command (record, revise, annotate or void, ADR-002, ADR-020) carrying the form's idempotency
// key; screens never touch balances. Transfers and their optional fee follow ADR-001 and ADR-003.
import {
  MAX_GROUP_PAYMENTS,
  MIN_GROUP_PAYMENTS,
  DecimalRateSchema,
  FEES_CATEGORY_KEY,
  MAX_ALLOCATIONS,
  currencyInfo,
  defaultCategoryLabel,
  type Category,
  type CategoryKind,
  type CurrencyCode,
  type DecimalRate,
  type IanaTimeZone,
  type Locale,
  type Allocation,
  type OccurrenceBlock,
  type PaymentCard,
  type Person,
  type Tag,
  type Event,
  type Priority,
  type RecurringOccurrence,
  type Refund,
  type Transaction,
  type TransactionInput,
  type Transfer,
  type TransferInput,
  type Uuid,
  type UtcTimestamp,
  type Wallet,
  type Merchant,
  type Asset,
} from '@expense-planner/contracts';
import {
  DomainError,
  amountAtRate,
  checkedAdd,
  categoryLines,
  categoryTree,
  changeClass,
  isCategoryArchived,
  mainCategoryOf,
  deriveTransferRate,
  instantOf,
  attributionOf,
  cardExpired,
  divideByAttribution,
  localDateOf,
  type AttributionShare,
  localDateTimeOf,
  parseAmount,
  refundsOutstanding,
  rateFor,
  transferChangeClass,
  type PairRate,
  type RateQuote,
  eventCovers,
} from '@expense-planner/domain';
import { recentCategoryIds } from './categories.ts';
import { conflictCopySource } from './conflicts.ts';
import type { AppDeps, OpenProfile } from './onboarding.ts';
import { ReceiptError, recordPurchase } from './receipts.ts';
import {
  purchaseDetailOf,
  receiptCardOf,
  type PurchaseDetail,
  type ReceiptCard,
} from './receiptScreens.ts';
import { personOfTransaction, setTransactionPerson } from './personLinks.ts';
import { NO_LABELS, labelsEdited, labelsOfTransaction, setTransactionLabels } from './labels.ts';
import { merchantEdited, merchantOfTransaction, setTransactionMerchant } from './merchantLinks.ts';
import { assetEdited, assetOfTransaction, setTransactionAsset } from './assetLinks.ts';
import {
  carriesAttribution,
  setTransactionAttribution,
  sharesOfTransaction,
} from './attribution.ts';
import { cardOfTransaction, carriesCard, setTransactionCard, type CardChoice } from './cards.ts';
import { checkForForm, forFormOf, sameShares, sharesOfForm, type ForForm } from './forShares.ts';
import type { ShareInput } from '@expense-planner/domain';
import type { TransferWithFeePort } from './ports.ts';
import {
  RecurringError,
  confirmOccurrence,
  occurrenceValues,
  type OccurrenceValues,
  type RecurringProblem,
} from './recurring.ts';

export type EntryType = 'expense' | 'income' | 'transfer';

export const NOTE_MAX_LENGTH = 2000;

/** The S04 form as the user edits it. Amounts are unsigned text in the wallet's currency. */
export interface TransactionForm {
  type: EntryType;
  amount: string;
  /** The wallet, or the source wallet of a transfer. */
  walletId: string;
  destinationWalletId: string;
  /** Only for transfers between wallets in different currencies (EP-010). */
  destinationAmount: string;
  categoryId: string;
  /** "YYYY-MM-DDTHH:mm" in the editor's time zone. */
  localDateTime: string;
  priority: Priority | null;
  note: string;
  /** Transfer fee in the source currency; empty means no fee (ADR-003). */
  fee: string;
  /** "Exclude from balance" (ADR-002); not offered for transfers. */
  excludeFromBalance: boolean;
  /**
   * EP-030 "Enter rate": the rate typed for a transfer between currencies, destination units per
   * source unit. Set, it gives the arriving amount and is saved as typed (D2); empty or absent,
   * the rate is worked out from the two amounts.
   */
  rate?: string | undefined;
  /**
   * EP-016 (D5): who an income or expense was with, a person's id or ''. Absent leaves the
   * record's person as it is. Never posts anything (ADR-020).
   */
  personId?: string | undefined;
  /**
   * EP-048 (ADR-022): the lines of a split income or expense, in place of `categoryId`. Absent
   * means not split. Amounts are unsigned text in the wallet's currency, like `amount`.
   */
  split?: SplitLineForm[] | undefined;
  /**
   * EP-039 (ADR-045): the tags of an income or expense. Absent leaves the record's tags as they
   * are. Never posts anything (ADR-020).
   */
  tagIds?: Uuid[] | undefined;
  /** EP-039: the event of an income or expense (D5: one), an event's id or ''. Absent: unchanged. */
  eventId?: string | undefined;
  /**
   * EP-040 (D4, D5): who an expense is for, by percentages or amounts. Absent leaves the record's
   * shares as they are; no lines clears them. Never posts anything (ADR-020).
   */
  forShares?: ForForm | undefined;
  /** EP-041 (D10): the card an income or expense was paid with, a card's id or ''. Absent: unchanged. */
  cardId?: string | undefined;
  /** EP-045 (ADR-053): the merchant of an income or expense, a merchant's id or ''. Absent: unchanged. */
  merchantId?: string | undefined;
  /** EP-042 (A7): the asset an income or expense is for, an asset's id or ''. Absent: unchanged. */
  assetId?: string | undefined;
  /**
   * EP-017 (D8): "Pay from several wallets" on a new expense: 2 to 10 payments in one currency,
   * in place of `walletId`, `amount` and `cardId`. Absent means one wallet.
   */
  payments?: PurchasePaymentForm[] | undefined;
}

/** One payment of a purchase on S04 (EP-017): its wallet, amount and card. */
export interface PurchasePaymentForm {
  walletId: string;
  amount: string;
  /** A card of this wallet, or ''. */
  cardId: string;
}

/** One line of a split on S04 (EP-048). */
export interface SplitLineForm {
  categoryId: string;
  amount: string;
  note: string;
}

export type TransactionField =
  | 'amount'
  | 'wallet'
  | 'destinationWallet'
  | 'destinationAmount'
  | 'category'
  | 'date'
  | 'note'
  | 'fee'
  | 'rate'
  /** EP-048: a split line is incomplete, repeats a category, or the lines do not add up. */
  | 'split'
  /** EP-040: the "For" shares are incomplete or do not add up (ADR-028). */
  | 'for'
  /** EP-041: the card is not one of the wallet's live cards. */
  | 'card'
  /** EP-017: the payments of a purchase are not 2 to 10, valid, in different wallets of one currency. */
  | 'payments';

/**
 * Why a transaction action did not happen. `conflict`: it changed elsewhere since the screen
 * loaded (ADR-007); `voided`: it was voided and can no longer change. `archivedWallet`: a ledger
 * change that would still post to an archived wallet; `moveCurrency`: moving a record to a wallet
 * in another currency, which would change what its amount means.
 */
export type TransactionProblem =
  | TransactionField
  | 'conflict'
  | 'notFound'
  | 'voided'
  | 'feeOfTransfer'
  | 'typeChange'
  | 'archivedWallet'
  | 'moveCurrency'
  /** ADR-025: the change would break what the record's active refunds rely on. */
  | 'refundProtected'
  /** S20 confirmation: the occurrence was already confirmed, skipped or cancelled. */
  | 'occurrenceNotPending'
  /** S20 confirmation: its scheduled date and time have not come yet (D2). */
  | 'occurrenceNotDue'
  | 'upgradeRequired';

export class TransactionError extends Error {
  constructor(
    readonly problem: TransactionProblem,
    message: string,
  ) {
    super(message);
    this.name = 'TransactionError';
  }
}

const codeOf = (error: unknown): unknown =>
  typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;

const REFUND_PROTECTED: ReadonlySet<string> = new Set([
  'refund:originalProtected',
  'refund:hasFeeRefunds',
]);

export async function guarded<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    const code = codeOf(error);
    if (code === 'UPGRADE_REQUIRED') throw new TransactionError('upgradeRequired', String(error));
    if (code === 'VERSION_CONFLICT') throw new TransactionError('conflict', String(error));
    if (code === 'NOT_FOUND') throw new TransactionError('notFound', String(error));
    if (error instanceof Error && REFUND_PROTECTED.has(error.message)) {
      throw new TransactionError('refundProtected', error.message);
    }
    throw error;
  }
}

/** What S04 or S05 is showing: a transaction (income or expense) or a transfer. */
export type EntryRef = { type: 'transaction' | 'transfer'; id: Uuid };

/** What S05 can open: an entry, or a refund (ADR-025), which S04 edits on its own form. */
export type DetailRef = EntryRef | { type: 'refund'; id: Uuid };

export interface CategoryOption {
  category: Category;
  /** Custom name, or the built-in label in the profile language (EP-007). */
  name: string;
  /** The main category: its own id for a main category (ADR-017). */
  mainId: Uuid;
  /** "Main › Sub" for a subcategory, else the name. */
  fullName: string;
}

/** What S04 needs to show and save the form. */
export interface TransactionEditor {
  mode: 'create' | 'edit';
  /**
   * Set when editing: the record and the version the user saw, and its time. The form holds the
   * time to the minute, so an unchanged date keeps the stored instant, seconds included.
   */
  editing: { ref: EntryRef; version: number; localDateTime: string; occurredAt: string } | null;
  /** Record ids chosen once per form, so a repeated save refers to the same records. */
  ids: {
    transaction: Uuid;
    transfer: Uuid;
    fee: Uuid;
    /** EP-017: a purchase from several wallets and its payments, kept for a repeated save. */
    group?: Uuid;
    payments?: Uuid[];
  };
  /** Time zone the date and time are entered in (ADR-005). */
  timeZone: IanaTimeZone;
  /** Active wallets, plus the edited record's wallets if they are archived. */
  wallets: Wallet[];
  /** Categories per kind; an archived category stays listed when the record uses it. */
  categories: Record<CategoryKind, CategoryOption[]>;
  /** The ADR-003 fee category, or null if the user deleted it. */
  feeCategoryId: Uuid | null;
  /** The manual rate table (EP-030), to suggest a rate between two currencies. */
  rates?: readonly RateQuote[];
  /**
   * The date and time a new entry was prefilled with ("now", to the minute), or null when
   * editing. Left unchanged, the entry is dated at the exact moment it is saved, so it never
   * sorts before something created a few seconds earlier, such as the wallet's opening.
   */
  prefilledLocalDateTime: string | null;
  /**
   * Set when the form was filled from a template (EP-015). `replaced` lists defaults that
   * point at an archived or deleted wallet or category and were left empty to be chosen again.
   */
  template: {
    id: Uuid;
    title: string;
    replaced: TemplateReplacement[];
    /** EP-065: opened from an old link to an archived template; S04 offers Restore. */
    archived?: boolean;
  } | null;
  /**
   * Set when the form confirms a pending recurring occurrence (S20, EP-018). Saving posts it with
   * the ids derived from the occurrence (ADR-027); its type cannot change. `replaced` lists values
   * that point at an archived or deleted wallet or category, left empty to be chosen (D3).
   */
  /** EP-022: the conflict this copy closes once saved. */
  conflictKey: string | null;
  /** EP-016: people to choose from, active ones plus the record's own person. */
  people?: Person[];
  /**
   * Phase 2D (P2-2): the categories of the latest posted transactions, newest first, per kind,
   * offered as one-tap choices. Derived from records; nothing is stored. Only categories the
   * form offers are listed.
   */
  recentCategoryIds?: Record<CategoryKind, Uuid[]>;
  /** EP-039: every tag, by name. */
  tags?: Tag[];
  /**
   * EP-039 (D11): events to choose from, active ones plus the record's own, those covering the
   * form's date first (`sortEventChoices` again when the date changes).
   */
  events?: Event[];
  /**
   * EP-041: live cards of every wallet, plus the record's own card if it is archived, each with its
   * expired mark for today (an expired card warns when chosen).
   */
  cards?: CardChoice[];
  /** EP-045: merchants to choose from, by name (ADR-053). */
  merchants?: Merchant[];
  /** EP-042: assets to choose from (not deleted), by name; sold or closed ones last. */
  assets?: Asset[];
  /** EP-040: the record's stored shares, so an unchanged set that needs review still saves (D7). */
  storedShares?: AttributionShare[];
  /** EP-040 (D2): the person marked "This is me", listed first as "Me"; null when none. */
  selfPersonId?: Uuid | null;
  occurrence: {
    id: Uuid;
    ruleTitle: string;
    blockedReason: OccurrenceBlock | null;
    replaced: TemplateReplacement[];
  } | null;
  form: TransactionForm;
}

export type TemplateReplacement = 'wallet' | 'destinationWallet' | 'category';

export type EditorRequest =
  | {
      action: 'create';
      walletId?: Uuid;
      /** EP-043: a transfer's destination, preset by S07's Buy on an investment wallet. */
      toWalletId?: Uuid;
      /**
       * F-05.06 ("Pay card" on S07): the amount to fill in, in minor units of the destination's
       * currency. Used only with a transfer to `toWalletId`, and only when the wallet the money
       * leaves is in that currency; nothing is saved until the user saves.
       */
      amountMinor?: number;
      type?: EntryType;
      templateId?: Uuid;
      occurrenceId?: Uuid;
    }
  | { action: 'edit'; ref: EntryRef }
  /**
   * `conflictKey`: a copy of this device's version of a record whose synced copy was voided on
   * another device (EP-022, D4 "Add as a new transaction"). Saving it closes that conflict.
   */
  | { action: 'duplicate'; ref: EntryRef; conflictKey?: string };

/** Category name in a language: the custom name, or the built-in label (EP-007). */
export function categoryName(category: Category, locale: Locale): string {
  if (category.name !== null) return category.name;
  return category.seedKey === null ? '' : defaultCategoryLabel(category.seedKey, locale);
}

/** Separator between a main category and its subcategory in one label. */
export const CATEGORY_PATH_SEPARATOR = ' › ';

/** An option with its main category and "Main › Sub" label (ADR-017). */
export function categoryOptionOf(
  category: Category,
  byId: ReadonlyMap<Uuid, Category>,
  locale: Locale,
): CategoryOption {
  const name = categoryName(category, locale);
  const mainId = mainCategoryOf(category.id, byId);
  const main = mainId === category.id ? null : byId.get(mainId);
  return {
    category,
    name,
    mainId,
    fullName: main ? `${categoryName(main, locale)}${CATEGORY_PATH_SEPARATOR}${name}` : name,
  };
}

/** Options of one kind in tree order: each main category followed by its subcategories. */
export function categoryOptionsInTreeOrder(
  categories: readonly Category[],
  kind: CategoryKind,
  locale: Locale,
  keep: (category: Category) => boolean = () => true,
): CategoryOption[] {
  const byId = new Map(categories.map((c) => [c.id, c]));
  return categoryTree(categories, kind)
    .flatMap((node) => [node.category, ...node.children])
    .filter(keep)
    .map((category) => categoryOptionOf(category, byId, locale));
}

/** Minor units as plain form text in major units ("12.50"). */
export function amountText(minor: number, currency: CurrencyCode): string {
  const { exponent } = currencyInfo(currency);
  if (exponent === 0) return String(minor);
  const digits = String(minor).padStart(exponent + 1, '0');
  return `${digits.slice(0, -exponent)}.${digits.slice(-exponent)}`;
}

function emptyForm(type: EntryType, walletId: string, localDateTime: string): TransactionForm {
  return {
    type,
    amount: '',
    walletId,
    destinationWalletId: '',
    destinationAmount: '',
    categoryId: '',
    localDateTime,
    priority: null,
    note: '',
    fee: '',
    excludeFromBalance: false,
  };
}

function formOfTransaction(t: Transaction, localDateTime: string): TransactionForm {
  return {
    ...emptyForm(t.kind, t.walletId, localDateTime),
    amount: amountText(t.amountMinor, t.currency),
    categoryId: t.categoryId ?? '',
    priority: t.kind === 'expense' ? t.priority : null,
    note: t.note ?? '',
    excludeFromBalance: !t.affectsBalance,
    ...(t.allocations === undefined
      ? {}
      : {
          split: t.allocations.map((l) => ({
            categoryId: l.categoryId,
            amount: amountText(l.amountMinor, t.currency),
            note: l.note ?? '',
          })),
        }),
  };
}

function formOfTransfer({ transfer: t, fee }: TransferWithFeePort, localDateTime: string) {
  return {
    ...emptyForm('transfer', t.sourceWalletId, localDateTime),
    amount: amountText(t.sourceAmountMinor, t.sourceCurrency),
    destinationWalletId: t.destinationWalletId,
    destinationAmount:
      t.sourceCurrency === t.destinationCurrency
        ? ''
        : amountText(t.destinationAmountMinor, t.destinationCurrency),
    note: t.note ?? '',
    fee: fee ? amountText(fee.amountMinor, fee.currency) : '',
    // A rate typed with "Enter rate" (EP-030) differs from the one the amounts give; keep it, so
    // an unchanged save does not look like a ledger change.
    ...(t.rate !== null && t.rate !== derivedRateOf(t) ? { rate: t.rate } : {}),
  };
}

function derivedRateOf(t: TransferWithFeePort['transfer']): DecimalRate | null {
  try {
    return deriveTransferRate(
      { currency: t.sourceCurrency, amountMinor: t.sourceAmountMinor },
      { currency: t.destinationCurrency, amountMinor: t.destinationAmountMinor },
      {
        source: currencyInfo(t.sourceCurrency).exponent,
        destination: currencyInfo(t.destinationCurrency).exponent,
      },
    );
  } catch (error) {
    if (error instanceof DomainError) return null;
    throw error;
  }
}

interface Loaded {
  form: TransactionForm;
  version: number;
  occurredAt: string;
  occurredTz: IanaTimeZone;
  walletIds: Uuid[];
  /** The record's categories: its one category, or every line's (EP-048). */
  categoryIds: Uuid[];
  feeId: Uuid | null;
  voided: boolean;
  ref: EntryRef;
}

async function loadRecord(open: OpenProfile, ref: EntryRef): Promise<Loaded> {
  const { session } = open;
  if (ref.type === 'transaction') {
    const t = await session.transactions.get(ref.id);
    if (!t) throw new TransactionError('notFound', `transaction ${ref.id} not found`);
    // A fee changes through its transfer (ADR-003).
    if (t.transferId !== null) return loadRecord(open, { type: 'transfer', id: t.transferId });
    return {
      form: formOfTransaction(t, localDateTimeOf(t.occurredAt, t.occurredTz)),
      version: t.version,
      occurredAt: t.occurredAt,
      occurredTz: t.occurredTz,
      walletIds: [t.walletId],
      categoryIds: categoryLines(t).map((l) => l.categoryId),
      feeId: null,
      voided: t.status === 'void',
      ref,
    };
  }
  const found = await session.transactions.getTransfer(ref.id);
  if (!found) throw new TransactionError('notFound', `transfer ${ref.id} not found`);
  const t = found.transfer;
  return {
    form: formOfTransfer(found, localDateTimeOf(t.occurredAt, t.occurredTz)),
    version: t.version,
    occurredAt: t.occurredAt,
    occurredTz: t.occurredTz,
    walletIds: [t.sourceWalletId, t.destinationWalletId],
    categoryIds: [],
    feeId: found.fee?.id ?? null,
    voided: t.status === 'void',
    ref,
  };
}

/**
 * Opens S04: a new entry (dated now), an edit of an existing one, or a duplicate. A duplicate
 * copies everything except the date, which is now (FR-005), and gets new ids.
 */
export async function openTransactionEditor(
  deps: AppDeps,
  open: OpenProfile,
  request: EditorRequest,
): Promise<TransactionEditor> {
  const { session, profile } = open;
  const now = deps.clock.now();
  const nowLocal = localDateTimeOf(now, profile.timeZone);
  let loaded: Loaded | null = null;
  const conflictKey = request.action === 'duplicate' ? (request.conflictKey ?? null) : null;
  if (request.action !== 'create') {
    const source = conflictKey === null ? open : await conflictCopySource(open, conflictKey);
    loaded = await loadRecord(source, request.ref);
    if (request.action === 'edit' && loaded.voided) {
      throw new TransactionError('voided', `${loaded.ref.type} ${loaded.ref.id} is void`);
    }
  }
  const editing = request.action === 'edit' && loaded !== null;

  const active = await session.wallets.list();
  const wallets = [...active];
  for (const id of loaded?.walletIds ?? []) {
    if (wallets.some((w) => w.id === id)) continue;
    const wallet = await session.wallets.get(id);
    if (wallet && editing) wallets.push(wallet);
  }

  const all = await session.categories.list({ includeArchived: true });
  const byId = new Map(all.map((c) => [c.id, c]));
  // EP-016: an edited or copied transaction keeps its person; an archived one stays listed.
  const personSource = request.action === 'create' ? null : (loaded?.ref ?? null);
  const personId =
    personSource?.type === 'transaction' ? await personOfTransaction(open, personSource.id) : null;
  const people = (await session.people.list()).filter(
    (p) => p.archivedAt === null || p.id === personId,
  );
  // EP-039: an edited or copied income or expense keeps its tags and event (ADR-045).
  const labels =
    personSource?.type === 'transaction'
      ? await labelsOfTransaction(open, personSource.id)
      : NO_LABELS;
  // EP-040, EP-041: an edited or copied income or expense keeps who it is for and its card.
  const sourceTransaction =
    personSource?.type === 'transaction' ? await session.transactions.get(personSource.id) : null;
  const storedShares =
    sourceTransaction && carriesAttribution(sourceTransaction)
      ? await sharesOfTransaction(open, sourceTransaction.id)
      : [];
  const storedCardId = sourceTransaction
    ? await cardOfTransaction(open, sourceTransaction.id)
    : null;
  // EP-045: an edited or copied income or expense keeps its merchant.
  const storedMerchantId = sourceTransaction
    ? await merchantOfTransaction(open, sourceTransaction.id)
    : null;
  // EP-042: an edited or copied income or expense keeps its asset.
  const storedAssetId = sourceTransaction
    ? await assetOfTransaction(open, sourceTransaction.id)
    : null;
  const today = localDateOf(deps.clock.now(), open.profile.timeZone);
  const cards = (await session.cards.list())
    .filter((c) => c.archivedAt === null || c.id === storedCardId)
    .map((card) => ({ card, expired: cardExpired(card, today) }));
  // ADR-017: archived categories (or subcategories of archived mains) are not offered for new
  // use; an edited record keeps its own category and that category's main category.
  const kept = new Set<Uuid>();
  for (const id of editing ? (loaded?.categoryIds ?? []) : []) {
    kept.add(id);
    kept.add(mainCategoryOf(id, byId));
  }
  const options = (kind: CategoryKind): CategoryOption[] =>
    categoryOptionsInTreeOrder(
      all,
      kind,
      profile.locale,
      (c) => !isCategoryArchived(c.id, byId) || kept.has(c.id),
    );

  let form: TransactionForm;
  let fromTemplate: TransactionEditor['template'] = null;
  let fromOccurrence: TransactionEditor['occurrence'] = null;
  let zone = profile.timeZone;
  const occurrenceId = request.action === 'create' ? (request.occurrenceId ?? null) : null;
  if (occurrenceId !== null) {
    const found = await recurringGuarded(() => occurrenceValues(open, occurrenceId));
    const v = found.values;
    zone = found.rule.timeZone;
    const replaced: TemplateReplacement[] = [];
    const live = (id: Uuid | null, what: TemplateReplacement) => {
      if (id === null) return '';
      if (active.some((w) => w.id === id)) return id;
      replaced.push(what);
      return '';
    };
    const source = live(v.walletId, 'wallet');
    const destination =
      v.type === 'transfer' ? live(v.destinationWalletId, 'destinationWallet') : '';
    // The amount keeps the rule's currency even when its wallet must be chosen again (D3).
    const ruleWallet = await session.wallets.get(v.walletId);
    const text = (minor: number | null) =>
      minor === null || !ruleWallet ? '' : amountText(minor, ruleWallet.currency);
    let categoryId = '';
    if (v.type !== 'transfer' && v.categoryId !== null) {
      if (options(v.type).some((o) => o.category.id === v.categoryId)) categoryId = v.categoryId;
      else replaced.push('category');
    }
    form = {
      type: v.type,
      amount: text(v.amountMinor),
      walletId: source,
      destinationWalletId: destination,
      destinationAmount: '',
      categoryId,
      localDateTime: localDateTimeOf(v.occurredAt, zone),
      priority: v.type === 'expense' ? v.priority : null,
      note: v.note ?? '',
      fee: v.type === 'transfer' ? text(v.feeMinor) : '',
      excludeFromBalance: v.excludeFromBalance,
    };
    fromOccurrence = {
      id: occurrenceId,
      ruleTitle: found.rule.title,
      blockedReason: found.occurrence.blockedReason,
      replaced,
    };
  } else if (loaded) {
    form = editing ? loaded.form : { ...loaded.form, localDateTime: nowLocal };
    if (!editing) {
      // Archived wallets and categories are not offered for a new entry.
      if (!active.some((w) => w.id === form.walletId)) form = { ...form, walletId: '' };
      if (form.destinationWalletId && !active.some((w) => w.id === form.destinationWalletId)) {
        form = { ...form, destinationWalletId: '' };
      }
      if (
        form.type !== 'transfer' &&
        !options(form.type).some((o) => o.category.id === form.categoryId)
      ) {
        form = { ...form, categoryId: '' };
      }
      // A copied split keeps its lines; a line whose category is archived is left to choose.
      if (form.type !== 'transfer' && form.split !== undefined) {
        const offered = new Set(options(form.type).map((o) => o.category.id));
        form = {
          ...form,
          split: form.split.map((l) => (offered.has(l.categoryId) ? l : { ...l, categoryId: '' })),
        };
      }
    }
  } else {
    const req = request as Extract<EditorRequest, { action: 'create' }>;
    const walletId = active.some((w) => w.id === req.walletId)
      ? (req.walletId as Uuid)
      : (active[0]?.id ?? '');
    form = emptyForm(req.type ?? 'expense', walletId, nowLocal);
    const to = req.type === 'transfer' ? active.find((w) => w.id === req.toWalletId) : undefined;
    if (to) {
      // The money cannot leave the wallet it goes to: unless the link named another source,
      // take the first other active wallet. Paying a card (F-05.06) prefers one in the card's
      // currency that is not itself a credit wallet.
      let source = active.find((w) => w.id === req.walletId && w.id !== to.id);
      if (!source) {
        const others = active.filter((w) => w.id !== to.id);
        source =
          (to.type === 'credit'
            ? (others.find((w) => w.currency === to.currency && w.type !== 'credit') ??
              others.find((w) => w.currency === to.currency))
            : undefined) ?? others[0];
      }
      form = { ...form, walletId: source?.id ?? '', destinationWalletId: to.id };
      if (
        source?.currency === to.currency &&
        req.amountMinor !== undefined &&
        Number.isSafeInteger(req.amountMinor) &&
        req.amountMinor > 0
      ) {
        form = { ...form, amount: amountText(req.amountMinor, to.currency) };
      }
    }
    if (req.templateId) {
      // FR-005: a template fills the form, dated now; nothing is saved until the user does.
      const t = await session.templates.get(req.templateId);
      if (!t) throw new TransactionError('notFound', `template ${req.templateId} not found`);
      const replaced: TemplateReplacement[] = [];
      const live = (id: Uuid | null, what: TemplateReplacement) => {
        if (id === null) return '';
        if (active.some((w) => w.id === id)) return id;
        replaced.push(what);
        return '';
      };
      const source = live(t.walletId, 'wallet');
      const currency = (id: string) => active.find((w) => w.id === id)?.currency;
      const text = (minor: number | null, id: string) => {
        const c = currency(id);
        return minor === null || c === undefined ? '' : amountText(minor, c);
      };
      let categoryId = '';
      if (t.type !== 'transfer' && t.categoryId !== null) {
        if (options(t.type).some((o) => o.category.id === t.categoryId)) categoryId = t.categoryId;
        else replaced.push('category');
      }
      const destination =
        t.type === 'transfer' ? live(t.destinationWalletId, 'destinationWallet') : '';
      form = {
        type: t.type,
        amount: text(t.amountMinor, source),
        walletId: source,
        destinationWalletId: destination,
        destinationAmount: text(t.destinationAmountMinor, destination),
        categoryId,
        localDateTime: nowLocal,
        priority: t.type === 'expense' ? t.priority : null,
        note: t.note ?? '',
        fee: t.type === 'transfer' ? text(t.feeMinor, source) : '',
        excludeFromBalance: t.excludeFromBalance,
      };
      fromTemplate = {
        id: t.id,
        title: t.title,
        replaced,
        ...(t.archivedAt ? { archived: true } : {}),
      };
    }
  }

  return {
    mode: editing ? 'edit' : 'create',
    editing:
      editing && loaded
        ? {
            ref: loaded.ref,
            version: loaded.version,
            localDateTime: loaded.form.localDateTime,
            occurredAt: loaded.occurredAt,
          }
        : null,
    ids: {
      transaction: editing && loaded?.ref.type === 'transaction' ? loaded.ref.id : deps.ids.newId(),
      transfer: editing && loaded?.ref.type === 'transfer' ? loaded.ref.id : deps.ids.newId(),
      fee: (editing ? loaded?.feeId : null) ?? deps.ids.newId(),
      group: deps.ids.newId(),
      payments: Array.from({ length: MAX_GROUP_PAYMENTS }, () => deps.ids.newId()),
    },
    // An edit keeps the zone the entry was recorded in (ADR-005); an occurrence uses its rule's.
    timeZone: editing && loaded ? loaded.occurredTz : zone,
    wallets,
    categories: { expense: options('expense'), income: options('income') },
    feeCategoryId: all.find((c) => c.seedKey === FEES_CATEGORY_KEY)?.id ?? null,
    rates: await session.rates.list(),
    // An occurrence keeps its scheduled time unless the user changes it.
    prefilledLocalDateTime: editing || fromOccurrence ? null : nowLocal,
    template: fromTemplate,
    conflictKey,
    occurrence: fromOccurrence,
    people,
    recentCategoryIds: await recentCategoriesOf(open, {
      expense: options('expense'),
      income: options('income'),
    }),
    tags: await session.tags.list(),
    events: sortEventChoices(
      (await session.events.list()).filter((e) => e.archivedAt === null || e.id === labels.eventId),
      form.localDateTime.slice(0, 10),
    ),
    cards,
    merchants: await session.merchants.list(),
    assets: assetChoices(await session.assets.list()),
    storedShares: editing ? storedShares : [],
    selfPersonId: await session.household.selfPersonId(),
    form: {
      ...form,
      personId: personId ?? '',
      tagIds: [...labels.tagIds],
      eventId: labels.eventId ?? '',
      forShares: forFormOf(storedShares, sourceTransaction?.currency ?? 'SAR'),
      cardId: storedCardId ?? '',
      merchantId: storedMerchantId ?? '',
      assetId: storedAssetId ?? '',
    },
  };
}

/**
 * EP-039 (D11): events whose dates cover `date` first, then the latest start; nothing is chosen
 * for the user.
 */
export function sortEventChoices(events: readonly Event[], date: string): Event[] {
  return [...events].sort(
    (a, b) =>
      Number(eventCovers(b, date)) - Number(eventCovers(a, date)) ||
      b.startDate.localeCompare(a.startDate) ||
      a.name.localeCompare(b.name),
  );
}

/** The latest posted, non-fee transactions' categories per kind, among the offered options. */
async function recentCategoriesOf(
  { session }: OpenProfile,
  offered: Record<CategoryKind, CategoryOption[]>,
): Promise<Record<CategoryKind, Uuid[]>> {
  const page = await session.transactions.listByOccurred({ limit: 50 });
  const posted = page.items.filter(
    (t) => t.status === 'posted' && t.deletedAt === null && t.transferId === null,
  );
  const of = (kind: CategoryKind) => {
    const usable = new Set(
      offered[kind].filter((o) => o.category.archivedAt === null).map((o) => o.category.id),
    );
    return recentCategoryIds(
      posted.filter((t) => t.kind === kind && t.categoryId !== null && usable.has(t.categoryId)),
    );
  };
  return { expense: of('expense'), income: of('income') };
}

/** A positive amount in minor units of `currency`, or null if the text is not one. */
export function parsePositiveAmount(text: string, currency: CurrencyCode): number | null {
  if (text.trim() === '') return null;
  try {
    const { amountMinor } = parseAmount(text, currencyInfo(currency));
    return amountMinor > 0 ? amountMinor : null;
  } catch (error) {
    if (error instanceof DomainError) return null;
    throw error;
  }
}

/** The instant the form's date and time stand for, for display; null while invalid. */
export function instantOfForm(editor: TransactionEditor, form: TransactionForm): string | null {
  try {
    return instantOf(form.localDateTime, editor.timeZone);
  } catch (error) {
    if (error instanceof DomainError) return null;
    throw error;
  }
}

/** True when the form is a transfer between wallets in different currencies. */
export function isCrossCurrency(editor: TransactionEditor, form: TransactionForm): boolean {
  if (form.type !== 'transfer') return false;
  const source = editor.wallets.find((w) => w.id === form.walletId);
  const destination = editor.wallets.find((w) => w.id === form.destinationWalletId);
  return !!source && !!destination && source.currency !== destination.currency;
}

/** The typed rate of "Enter rate" (EP-030): null when none is typed. */
export function typedTransferRate(
  form: TransactionForm,
): { valid: true; rate: DecimalRate } | { valid: false } | null {
  const text = (form.rate ?? '').trim();
  if (text === '') return null;
  const parsed = DecimalRateSchema.safeParse(text);
  return parsed.success ? { valid: true, rate: parsed.data } : { valid: false };
}

/**
 * The arriving amount at the typed rate (EP-030, AT-07: 100 USD at 3.75 gives 375 SAR), as
 * minor units of the destination currency; null when the amount or rate is missing or invalid,
 * or the result rounds to nothing.
 */
export function destinationAtTypedRate(
  editor: TransactionEditor,
  form: TransactionForm,
): number | null {
  if (!isCrossCurrency(editor, form)) return null;
  const typed = typedTransferRate(form);
  if (typed === null || !typed.valid) return null;
  const rate = typed.rate;
  const source = editor.wallets.find((w) => w.id === form.walletId) as Wallet;
  const destination = editor.wallets.find((w) => w.id === form.destinationWalletId) as Wallet;
  const s = parsePositiveAmount(form.amount, source.currency);
  if (s === null) return null;
  try {
    const minor = amountAtRate(s, rate, {
      source: currencyInfo(source.currency).exponent,
      destination: currencyInfo(destination.currency).exponent,
    });
    return minor > 0 ? minor : null;
  } catch (error) {
    if (error instanceof DomainError) return null;
    throw error;
  }
}

/**
 * The table's rate for the form's two currencies (EP-030), to fill "Enter rate"; the opposite
 * direction is inverted (D2). Null when the table has neither.
 */
export function suggestedTransferRate(
  editor: TransactionEditor,
  form: TransactionForm,
): PairRate | null {
  if (!isCrossCurrency(editor, form)) return null;
  const source = editor.wallets.find((w) => w.id === form.walletId) as Wallet;
  const destination = editor.wallets.find((w) => w.id === form.destinationWalletId) as Wallet;
  return rateFor(editor.rates ?? [], source.currency, destination.currency);
}

/** The rate a cross-currency transfer would record, for display; null when incomplete. */
export function previewTransferRate(
  editor: TransactionEditor,
  form: TransactionForm,
): DecimalRate | null {
  if (!isCrossCurrency(editor, form)) return null;
  const typed = typedTransferRate(form);
  if (typed !== null) {
    return typed.valid && destinationAtTypedRate(editor, form) !== null ? typed.rate : null;
  }
  const source = editor.wallets.find((w) => w.id === form.walletId) as Wallet;
  const destination = editor.wallets.find((w) => w.id === form.destinationWalletId) as Wallet;
  const s = parsePositiveAmount(form.amount, source.currency);
  const d = parsePositiveAmount(form.destinationAmount, destination.currency);
  if (s === null || d === null) return null;
  try {
    return deriveTransferRate(
      { currency: source.currency, amountMinor: s },
      { currency: destination.currency, amountMinor: d },
      {
        source: currencyInfo(source.currency).exponent,
        destination: currencyInfo(destination.currency).exponent,
      },
    );
  } catch (error) {
    if (error instanceof DomainError) return null;
    throw error;
  }
}

type Built =
  { type: 'transaction'; input: TransactionInput } | { type: 'transfer'; input: TransferInput };

/**
 * EP-040 (D5, D7): the shares to save, or null to leave them. Only an expense carries "For". An
 * unchanged set on an edit is left as it is even when it no longer adds up (Needs review, never
 * rescaled); a changed set must add up to the amount.
 */
function sharesToSave(
  editor: TransactionEditor,
  form: TransactionForm,
  built: Built,
): ShareInput[] | null {
  if (form.forShares === undefined || built.type !== 'transaction') return null;
  const isExpense = carriesAttribution({ kind: built.input.kind, transferId: null });
  if (!isExpense) return form.forShares.lines.length === 0 ? null : fail('for');
  const currency = editor.wallets.find((w) => w.id === built.input.walletId)?.currency;
  if (!currency) return fail('wallet');
  const stored = editor.storedShares ?? [];
  const typed = sharesOfForm(form.forShares, currency);
  if (typed !== null && sameShares(typed, stored)) return null;
  return checkForForm(form.forShares, built.input.amountMinor, currency) ?? fail('for');
}

/** EP-041 (D10): the card to save ('' for none), or null to leave it. */
function cardToSave(editor: TransactionEditor, form: TransactionForm, built: Built): string | null {
  if (form.cardId === undefined || built.type !== 'transaction') return null;
  if (!carriesCard({ kind: built.input.kind, transferId: null })) {
    return form.cardId === '' ? null : fail('card');
  }
  if (form.cardId === '') return '';
  const choice = editor.cards?.find((c) => c.card.id === form.cardId);
  if (!choice || choice.card.walletId !== built.input.walletId) fail('card');
  return form.cardId;
}

function fail(field: TransactionField): never {
  throw new TransactionError(field, `invalid ${field}`);
}

/** Checks the form and builds the ledger command payload; throws the first problem. */
function build(editor: TransactionEditor, form: TransactionForm, now: string | null): Built {
  const fail = (field: TransactionField): never => {
    throw new TransactionError(field, `invalid ${field}`);
  };
  // Archived wallets are offered only on an edited record, where they already were. Whether the
  // edit may keep one depends on what changed: `saveEdit` decides (EP-076).
  const usable = (id: string) => editor.wallets.find((w) => w.id === id);
  const wallet = usable(form.walletId) ?? fail('wallet');
  if (wallet.archivedAt !== null && !editor.editing) fail('wallet');
  const amountMinor = parsePositiveAmount(form.amount, wallet.currency) ?? fail('amount');
  let occurredAt: string;
  try {
    occurredAt = instantOf(form.localDateTime, editor.timeZone);
  } catch (error) {
    if (error instanceof DomainError) fail('date');
    throw error;
  }
  if (now !== null && form.localDateTime === editor.prefilledLocalDateTime) occurredAt = now;
  if (form.localDateTime === editor.editing?.localDateTime) occurredAt = editor.editing.occurredAt;
  const when = {
    occurredAt: occurredAt!,
    occurredTz: editor.timeZone,
    occurredLocalDate: localDateOf(occurredAt!, editor.timeZone),
  };
  const trimmedNote = form.note.trim();
  if (trimmedNote.length > NOTE_MAX_LENGTH) fail('note');
  const note = trimmedNote === '' ? null : trimmedNote;

  if (form.type === 'transfer') {
    const destination = usable(form.destinationWalletId) ?? fail('destinationWallet');
    if ((destination.archivedAt !== null && !editor.editing) || destination.id === wallet.id) {
      fail('destinationWallet');
    }
    let destinationAmountMinor = amountMinor;
    let rate: DecimalRate | null = null;
    if (destination.currency !== wallet.currency) {
      const typed = typedTransferRate(form);
      if (typed !== null) {
        // D2: the typed rate gives the arriving amount, and is saved as typed (ADR-001: both
        // amounts are stored; the rate never changes with the rate table).
        if (!typed.valid) fail('rate');
        destinationAmountMinor = destinationAtTypedRate(editor, form) ?? fail('rate');
        rate = typed.valid ? typed.rate : null;
      } else {
        destinationAmountMinor =
          parsePositiveAmount(form.destinationAmount, destination.currency) ??
          fail('destinationAmount');
        rate = previewTransferRate(editor, form) ?? fail('destinationAmount');
      }
    }
    let fee: TransferInput['fee'] = null;
    if (form.fee.trim() !== '') {
      const feeMinor = parsePositiveAmount(form.fee, wallet.currency) ?? fail('fee');
      const categoryId = editor.feeCategoryId ?? fail('fee');
      fee = { transactionId: editor.ids.fee, amountMinor: feeMinor, categoryId };
    }
    return {
      type: 'transfer',
      input: {
        transferId: editor.ids.transfer,
        sourceWalletId: wallet.id,
        destinationWalletId: destination.id,
        sourceAmountMinor: amountMinor,
        destinationAmountMinor,
        rate,
        note,
        fee,
        ...when,
      },
    };
  }

  const kind = form.type;
  let categoryId: Uuid | null = null;
  let allocations: Allocation[] | undefined;
  if (form.split !== undefined) {
    // D6: an occurrence's rule keeps one category, so its confirmation is not split.
    if (editor.occurrence) fail('split');
    allocations = splitLinesOf(editor, form, kind, wallet.currency, amountMinor) ?? fail('split');
  } else {
    if (!editor.categories[kind].some((o) => o.category.id === form.categoryId)) fail('category');
    categoryId = form.categoryId;
  }
  return {
    type: 'transaction',
    input: {
      transactionId: editor.ids.transaction,
      kind,
      walletId: wallet.id,
      categoryId,
      ...(allocations === undefined ? {} : { allocations }),
      amountMinor,
      note,
      priority: kind === 'expense' ? form.priority : null,
      affectsBalance: !form.excludeFromBalance,
      inReports: true,
      ...when,
    },
  };
}

/**
 * The stored lines of a split form, or null when any line is incomplete, repeats a category, has a
 * note too long, or the lines do not add up to the amount (EP-048, D5, D8).
 */
function splitLinesOf(
  editor: TransactionEditor,
  form: TransactionForm,
  kind: CategoryKind,
  currency: CurrencyCode,
  amountMinor: number,
): Allocation[] | null {
  const lines = form.split ?? [];
  if (lines.length < 2 || lines.length > MAX_ALLOCATIONS) return null;
  const offered = new Set(editor.categories[kind].map((o) => o.category.id));
  const seen = new Set<string>();
  const result: Allocation[] = [];
  let sum = 0;
  for (const line of lines) {
    if (!offered.has(line.categoryId) || seen.has(line.categoryId)) return null;
    seen.add(line.categoryId);
    const minor = parsePositiveAmount(line.amount, currency);
    if (minor === null) return null;
    const trimmed = line.note.trim();
    if (trimmed.length > NOTE_MAX_LENGTH) return null;
    sum += minor;
    result.push({ categoryId: line.categoryId, amountMinor: minor, note: trimmed || null });
  }
  return Number.isSafeInteger(sum) && sum === amountMinor ? result : null;
}

/**
 * S04's "left to allocate" for a split (D4): the amount minus the lines typed so far, in minor
 * units of the wallet's currency, or null while the amount or a line amount is not a number. A
 * negative value means the lines are over the amount.
 */
export function splitRemainderMinor(
  editor: TransactionEditor,
  form: TransactionForm,
): number | null {
  const wallet = editor.wallets.find((w) => w.id === form.walletId);
  if (!wallet || form.split === undefined) return null;
  const amountMinor = parsePositiveAmount(form.amount, wallet.currency);
  if (amountMinor === null) return null;
  let left = amountMinor;
  for (const line of form.split) {
    if (line.amount.trim() === '') continue;
    const minor = parsePositiveAmount(line.amount, wallet.currency);
    if (minor === null) return null;
    left -= minor;
  }
  return left;
}

/**
 * EP-048 (D6): a split form cannot become a template or a recurring rule, which keep one category,
 * so S04 hides "Save as template" and "Make recurring" while this is true.
 */
export function isSplitForm(form: TransactionForm): boolean {
  return form.type !== 'transfer' && form.split !== undefined;
}

/**
 * Turns Split on (EP-048): the current category becomes the first line with the whole amount, and
 * an empty second line follows. Turning it off keeps the first line's category, or none.
 */
export function withSplit(form: TransactionForm, on: boolean): TransactionForm {
  if (on) {
    if (form.split !== undefined) return form;
    return {
      ...form,
      categoryId: '',
      split: [
        { categoryId: form.categoryId, amount: form.amount, note: '' },
        { categoryId: '', amount: '', note: '' },
      ],
    };
  }
  if (form.split === undefined) return form;
  const { split, ...rest } = form;
  return { ...rest, categoryId: split[0]?.categoryId ?? '' };
}

/** First problem in the S04 form, or null. */
export function transactionFormError(
  editor: TransactionEditor,
  form: TransactionForm,
): TransactionField | null {
  try {
    build(editor, form, null);
    return null;
  } catch (error) {
    if (error instanceof TransactionError) return error.problem as TransactionField;
    throw error;
  }
}

/** One wallet side of a record: what it was on, and where the edit puts it. */
interface WalletLeg {
  currencyWas: CurrencyCode;
  walletNow: Uuid;
}

/**
 * A ledger change (EP-076, EP-078). It cannot post to an archived wallet, but can move a record out
 * of one: the archived wallet gets only the reversal, and the replacement posts to the new wallet
 * (ADR-002). No record changes currency, or its digits would silently mean another amount.
 */
function checkLedgerChange(editor: TransactionEditor, legs: readonly WalletLeg[]): void {
  const walletOf = (id: Uuid) => editor.wallets.find((w) => w.id === id);
  if (legs.some((leg) => (walletOf(leg.walletNow)?.archivedAt ?? null) !== null)) {
    throw new TransactionError(
      'archivedWallet',
      'a ledger change cannot post to an archived wallet',
    );
  }
  if (legs.some((leg) => walletOf(leg.walletNow)?.currency !== leg.currencyWas)) {
    throw new TransactionError('moveCurrency', 'a move must keep the currency');
  }
}

/**
 * Saves an edit by what changed (ADR-020): nothing does nothing, a category or metadata change
 * annotates and posts no ledger entries, and a ledger field revises (reversal and replacement in
 * one commit, ADR-002). A retried save finds its change already there, or replays its key.
 * Returns whether anything was committed.
 */
async function saveEdit(
  { session }: OpenProfile,
  editor: TransactionEditor,
  built: Built,
  version: number,
  idempotencyKey: Uuid,
): Promise<boolean> {
  const { transactions } = session;
  if (built.type === 'transfer') {
    const { transferId, note } = built.input;
    const found = await transactions.getTransfer(transferId);
    if (!found) throw new TransactionError('notFound', `transfer ${transferId} not found`);
    if (found.transfer.status === 'void') throw new TransactionError('voided', 'already voided');
    const change = transferChangeClass(found.transfer, found.fee, built.input);
    if (change === 'none') return false;
    if (change === 'metadata') {
      await transactions.annotateTransfer({ transferId, note }, version, idempotencyKey);
    } else {
      checkLedgerChange(editor, [
        {
          currencyWas: found.transfer.sourceCurrency,
          walletNow: built.input.sourceWalletId,
        },
        {
          currencyWas: found.transfer.destinationCurrency,
          walletNow: built.input.destinationWalletId,
        },
      ]);
      await transactions.reviseTransfer(built.input, version, idempotencyKey);
    }
    return true;
  }
  const { transactionId, categoryId, allocations, note, priority } = built.input;
  const found = await transactions.get(transactionId);
  if (!found) throw new TransactionError('notFound', `transaction ${transactionId} not found`);
  if (found.status === 'void') throw new TransactionError('voided', 'already voided');
  const change = changeClass(found, built.input);
  if (change === 'none') return false;
  if (change === 'metadata') {
    await transactions.annotate(
      {
        transactionId,
        categoryId,
        ...(allocations === undefined ? {} : { allocations }),
        note,
        priority,
      },
      version,
      idempotencyKey,
    );
  } else {
    checkLedgerChange(editor, [{ currencyWas: found.currency, walletNow: built.input.walletId }]);
    await transactions.revise(built.input, version, idempotencyKey);
  }
  return true;
}

/**
 * Saves S04: records a new entry or saves the edit, by what changed (see `saveEdit`).
 * `idempotencyKey` belongs to the form, so a repeated tap posts nothing more. An edit cannot turn
 * a transaction into a transfer or back. Returns what S05 opens.
 */
export async function saveTransaction(
  deps: AppDeps,
  open: OpenProfile,
  editor: TransactionEditor,
  form: TransactionForm,
  idempotencyKey: Uuid,
): Promise<SavedEntry> {
  const { session } = open;
  if (editor.occurrence) return confirmFromForm(deps, open, editor, form);
  if (form.payments !== undefined)
    return savePurchaseForm(deps, open, editor, form, idempotencyKey);
  const built = build(editor, form, deps.clock.now());
  const editing = editor.editing;
  // A retried save of a form filled from a template must not count as another use.
  const alreadySaved =
    editor.template !== null &&
    !editing &&
    (built.type === 'transfer'
      ? (await session.transactions.getTransfer(editor.ids.transfer)) !== null
      : (await session.transactions.get(editor.ids.transaction)) !== null);
  if (editing && (editing.ref.type === 'transfer') !== (built.type === 'transfer')) {
    throw new TransactionError('typeChange', 'an edit cannot turn a transfer into a transaction');
  }
  const ref: EntryRef =
    built.type === 'transfer'
      ? { type: 'transfer', id: built.input.transferId }
      : { type: 'transaction', id: built.input.transactionId };
  // EP-040, EP-041: "For" and the card are checked before anything is written, so a refused set
  // or card leaves the record as it was; they are saved after it, as the person is (EP-016).
  const shares = sharesToSave(editor, form, built);
  const cardId = cardToSave(editor, form, built);
  const committed = await guarded(async (): Promise<boolean> => {
    if (editing) return saveEdit(open, editor, built, editing.version, idempotencyKey);
    if (built.type === 'transfer') {
      await session.transactions.recordTransfer(built.input, idempotencyKey);
    } else {
      // ADR-020: set once here, and kept through every later change.
      const origin = editor.template ? 'template' : 'manual';
      await session.transactions.record({ ...built.input, origin }, idempotencyKey);
    }
    return true;
  });
  if (committed) deps.events.emit(['transactions', 'ledger']);
  // EP-115 (F2): the record is saved; its links follow as their own writes (EP-016, EP-039,
  // EP-040, EP-041). A failed one never reports the record as failed: it is returned as
  // unsaved, for S05 to name and retry, and nothing posts or is recorded again.
  const links: TransactionLinks = {};
  if (built.type === 'transaction') {
    // A new record has no links yet: an empty choice has nothing to save, so it is not tried
    // and never named as unsaved. An edit may be taking one away, so it is always written.
    if (form.personId !== undefined && (editing || form.personId !== '')) {
      links.personId = form.personId === '' ? null : form.personId;
    }
    if (form.tagIds !== undefined && (editing || form.tagIds.length > 0))
      links.tagIds = form.tagIds;
    if (form.eventId !== undefined && (editing || form.eventId !== '')) {
      links.eventId = form.eventId === '' ? null : form.eventId;
    }
    if (form.merchantId !== undefined && (editing || form.merchantId !== '')) {
      links.merchantId = form.merchantId === '' ? null : form.merchantId;
    }
    if (form.assetId !== undefined && (editing || form.assetId !== '')) {
      links.assetId = form.assetId === '' ? null : form.assetId;
    }
  }
  if (shares !== null) links.shares = shares;
  if (cardId !== null) links.cardId = cardId === '' ? null : cardId;
  const unsaved = await writeTransactionLinks(deps, open, ref.id, links, editing === null);
  if (editor.conflictKey !== null && !editing) {
    // EP-022, D4: the user's version now lives on as a new record.
    await session.sync.dismiss(editor.conflictKey);
    deps.events.emit(['ledger']);
  }
  if (editor.template && !editing && !alreadySaved) {
    // S12 "recent use". The transaction is already saved; a failure here must not undo it.
    await session.templates.markUsed(editor.template.id).then(
      () => deps.events.emit(['templates']),
      () => undefined,
    );
  }
  return unsaved === null ? ref : { ...ref, unsaved };
}

/**
 * EP-017 (D8): S04 "Pay from several wallets": checks every payment, then records the purchase in
 * one command (`recordPurchase`) with its links. Opens the first payment, or the first whose links
 * could not all be saved (EP-115, F2).
 */
async function savePurchaseForm(
  deps: AppDeps,
  open: OpenProfile,
  editor: TransactionEditor,
  form: TransactionForm,
  idempotencyKey: Uuid,
): Promise<SavedEntry> {
  const rows = form.payments ?? [];
  const { group, payments: paymentIds } = editor.ids;
  if (
    editor.editing ||
    form.type !== 'expense' ||
    group === undefined ||
    paymentIds === undefined ||
    rows.length < MIN_GROUP_PAYMENTS ||
    rows.length > MAX_GROUP_PAYMENTS
  ) {
    return fail('payments');
  }
  const wallets = rows.map((r) => editor.wallets.find((w) => w.id === r.walletId));
  const first = wallets[0];
  if (
    !first ||
    wallets.some((w) => !w || w.archivedAt !== null || w.currency !== first.currency) ||
    new Set(rows.map((r) => r.walletId)).size !== rows.length
  ) {
    return fail('payments');
  }
  const amounts = rows.map(
    (r) => parsePositiveAmount(r.amount, first.currency) ?? fail('payments'),
  );
  rows.forEach((r) => {
    if (r.cardId === '') return;
    const choice = editor.cards?.find((c) => c.card.id === r.cardId);
    if (!choice || choice.card.walletId !== r.walletId) fail('card');
  });
  const total = amounts.reduce((sum, a) => checkedAdd(sum, a), 0);
  const whole: TransactionForm = {
    ...form,
    payments: undefined,
    walletId: first.id,
    amount: amountText(total, first.currency),
    cardId: undefined,
  };
  const built = build(editor, whole, deps.clock.now());
  if (built.type !== 'transaction') return fail('payments');
  const shares = sharesToSave(editor, whole, built);
  const { input } = built;
  const saved = await guarded(() =>
    recordPurchase(
      deps,
      open,
      {
        groupId: group,
        categoryId: input.categoryId,
        ...(input.allocations === undefined ? {} : { allocations: input.allocations }),
        payments: rows.map((r, j) => ({
          transactionId: paymentIds[j] as Uuid,
          walletId: r.walletId,
          amountMinor: amounts[j] as number,
          ...(r.cardId === '' ? {} : { cardId: r.cardId }),
        })),
        note: input.note,
        priority: input.priority,
        affectsBalance: input.affectsBalance,
        inReports: input.inReports,
        occurredAt: input.occurredAt,
        occurredTz: input.occurredTz,
        occurredLocalDate: input.occurredLocalDate,
        ...(form.personId === undefined || form.personId === '' ? {} : { personId: form.personId }),
        ...(form.tagIds === undefined || form.tagIds.length === 0 ? {} : { tagIds: form.tagIds }),
        ...(form.eventId === undefined || form.eventId === '' ? {} : { eventId: form.eventId }),
        ...(shares === null || shares.length === 0 ? {} : { shares }),
      },
      idempotencyKey,
    ).catch((error: unknown) => {
      if (error instanceof ReceiptError) fail('for');
      throw error;
    }),
  );
  deps.events.emit(['transactions', 'ledger']);
  const shown = saved.payments.find((p) => p.unsaved !== undefined) ?? saved.payments[0];
  const ref: EntryRef = {
    type: 'transaction',
    id: shown?.transactionId ?? (paymentIds[0] as Uuid),
  };
  return shown?.unsaved === undefined ? ref : { ...ref, unsaved: shown.unsaved };
}

/** EP-115 (F2): the links of a transaction saved with S04, apart from the record itself. */
export interface TransactionLinks {
  personId?: Uuid | null;
  tagIds?: readonly Uuid[];
  eventId?: Uuid | null;
  shares?: readonly ShareInput[];
  cardId?: Uuid | null;
  /** EP-045 (ADR-053). */
  merchantId?: Uuid | null;
  /** EP-042 (A7). */
  assetId?: Uuid | null;
}

/** EP-115 (F2): which links of a saved transaction were not saved, and what they hold. */
export type TransactionLinkPart =
  'person' | 'tags' | 'event' | 'for' | 'card' | 'merchant' | 'asset';

export interface UnsavedLinks {
  readonly parts: readonly TransactionLinkPart[];
  readonly links: TransactionLinks;
}

/** What S04 saved: the record, and any of its links that could not be saved. */
export type SavedEntry = EntryRef & { readonly unsaved?: UnsavedLinks };

/**
 * Writes a transaction's links one group at a time; a group that fails is returned, the others
 * stay saved. Each write is idempotent, so running it again changes nothing that is in place.
 * A new record's links carry its creation time, so they do not show it as Edited.
 */
export async function writeTransactionLinks(
  deps: AppDeps,
  open: OpenProfile,
  transactionId: Uuid,
  links: TransactionLinks,
  isNew: boolean,
): Promise<UnsavedLinks | null> {
  const parts: TransactionLinkPart[] = [];
  const failed: TransactionLinks = {};
  const attempt = async (work: () => Promise<unknown>, onFail: () => void): Promise<void> => {
    try {
      await work();
    } catch {
      onFail();
    }
  };
  let at: { at?: UtcTimestamp } = {};
  if (isNew) {
    const saved = await open.session.transactions.get(transactionId).catch(() => null);
    if (saved) at = { at: saved.createdAt };
  }
  if (links.personId !== undefined) {
    const personId = links.personId;
    await attempt(
      () => setTransactionPerson(deps, open, transactionId, personId),
      () => {
        parts.push('person');
        failed.personId = personId;
      },
    );
  }
  if (links.tagIds !== undefined || links.eventId !== undefined) {
    const labels = {
      ...(links.tagIds === undefined ? {} : { tagIds: [...links.tagIds] }),
      ...(links.eventId === undefined ? {} : { eventId: links.eventId }),
    };
    await attempt(
      () => setTransactionLabels(deps, open, transactionId, labels, at),
      () => {
        if (links.tagIds !== undefined) {
          parts.push('tags');
          failed.tagIds = links.tagIds;
        }
        if (links.eventId !== undefined) {
          parts.push('event');
          failed.eventId = links.eventId;
        }
      },
    );
  }
  if (links.shares !== undefined) {
    const shares = links.shares;
    await attempt(
      () => setTransactionAttribution(deps, open, transactionId, [...shares], at),
      () => {
        parts.push('for');
        failed.shares = shares;
      },
    );
  }
  if (links.cardId !== undefined) {
    const cardId = links.cardId;
    await attempt(
      () => setTransactionCard(deps, open, transactionId, cardId, at),
      () => {
        parts.push('card');
        failed.cardId = cardId;
      },
    );
  }
  if (links.merchantId !== undefined) {
    const merchantId = links.merchantId;
    await attempt(
      () => setTransactionMerchant(deps, open, transactionId, merchantId, at),
      () => {
        parts.push('merchant');
        failed.merchantId = merchantId;
      },
    );
  }
  if (links.assetId !== undefined) {
    const assetId = links.assetId;
    await attempt(
      () => setTransactionAsset(deps, open, transactionId, assetId, at),
      () => {
        parts.push('asset');
        failed.assetId = assetId;
      },
    );
  }
  return parts.length === 0 ? null : { parts, links: failed };
}

/**
 * EP-115 (F2): S05 "Try again" for links S04 could not save. Writes only those links to the
 * saved transaction; the record itself is never recorded again. Returns what is still unsaved.
 */
export async function retryTransactionLinks(
  deps: AppDeps,
  open: OpenProfile,
  transactionId: Uuid,
  unsaved: UnsavedLinks,
): Promise<UnsavedLinks | null> {
  const t = await open.session.transactions.get(transactionId);
  if (!t) throw new TransactionError('notFound', `transaction ${transactionId} not found`);
  // The links are dated as the record when it has not changed since it was made.
  return writeTransactionLinks(deps, open, transactionId, unsaved.links, t.version === 0);
}

const RECURRING_PROBLEMS: Partial<Record<RecurringProblem, TransactionProblem>> = {
  amount: 'amount',
  wallet: 'wallet',
  destinationWallet: 'destinationWallet',
  destinationAmount: 'destinationAmount',
  category: 'category',
  fee: 'fee',
  note: 'note',
  priority: 'category',
  conflict: 'conflict',
  notFound: 'notFound',
  notPending: 'occurrenceNotPending',
  notDue: 'occurrenceNotDue',
  upgradeRequired: 'upgradeRequired',
};

/** Runs a recurring use case and reports its problem as S04's. */
async function recurringGuarded<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof RecurringError) {
      const problem = RECURRING_PROBLEMS[error.problem];
      if (problem) throw new TransactionError(problem, error.message);
    }
    throw error;
  }
}

const refOfOccurrence = (o: RecurringOccurrence): EntryRef | null =>
  o.transferId !== null
    ? { type: 'transfer', id: o.transferId }
    : o.transactionId !== null
      ? { type: 'transaction', id: o.transactionId }
      : null;

/**
 * S04 as the confirmation of a pending occurrence (ADR-016): posts it with the form's values. A
 * repeated save finds it already posted and opens what it posted.
 */
async function confirmFromForm(
  deps: AppDeps,
  open: OpenProfile,
  editor: TransactionEditor,
  form: TransactionForm,
): Promise<EntryRef> {
  const occurrence = editor.occurrence as NonNullable<TransactionEditor['occurrence']>;
  const existing = await open.session.recurring.getOccurrence(occurrence.id);
  const already = existing?.status === 'posted' ? refOfOccurrence(existing) : null;
  if (already) return already;
  const built = build(editor, form, null);
  const changes: Partial<OccurrenceValues> =
    built.type === 'transfer'
      ? {
          amountMinor: built.input.sourceAmountMinor,
          walletId: built.input.sourceWalletId,
          destinationWalletId: built.input.destinationWalletId,
          destinationAmountMinor:
            built.input.rate === null ? null : built.input.destinationAmountMinor,
          note: built.input.note,
          feeMinor: built.input.fee?.amountMinor ?? null,
          occurredAt: built.input.occurredAt,
        }
      : {
          amountMinor: built.input.amountMinor,
          walletId: built.input.walletId,
          categoryId: built.input.categoryId,
          note: built.input.note,
          priority: built.input.priority,
          excludeFromBalance: !built.input.affectsBalance,
          occurredAt: built.input.occurredAt,
        };
  const posted = await recurringGuarded(() =>
    confirmOccurrence(deps, open, occurrence.id, changes),
  );
  return refOfOccurrence(posted) ?? { type: 'transaction', id: editor.ids.transaction };
}

export type SyncState = 'localOnly';

interface DetailCommon {
  /** True once changed (version above 0), by a revise or a category or metadata edit. */
  edited: boolean;
  voided: boolean;
  createdAt: string;
  updatedAt: string;
  /** Always local only until sync ships (EP-021). */
  syncState: SyncState;
}

export interface TransactionDetail extends DetailCommon {
  type: 'transaction';
  transaction: Transaction;
  wallet: Wallet | null;
  category: CategoryOption | null;
  /** EP-048: the lines of a split, in order; null when not split. */
  split: SplitLineDetail[] | null;
  /** Set when this expense is a transfer's fee (ADR-003): edit and delete go through it. */
  feeOfTransferId: Uuid | null;
  /** What has come back on an expense; null for income, which cannot be refunded. */
  refunds: RefundSummary | null;
  /** ADR-050 (EP-116): what was given back of an income; null for an expense. */
  incomeReturns: IncomeReturnSummary | null;
  /**
   * EP-016: set when this is the interest of a debt payment (ADR-021). Amount, wallet, date and
   * void go through the payment; the category and note can still change.
   */
  interestOfDebtId: Uuid | null;
  /**
   * EP-038: the debt that finances this purchase. Its amount changes only through the debt's price
   * correction, and it is refunded only through a Return (ADR-048); category and note still change.
   */
  financedByDebtId: Uuid | null;
  /** EP-038: the debt this expense is a charge of; it changes only through the debt. */
  chargeOfDebtId: Uuid | null;
  /** EP-016 (D5): who the income or expense was with. */
  person: Person | null;
  /** Batch 11: that person is the one marked "This is me" (shown as "Me (name)"). */
  personIsSelf: boolean;
  /** EP-039 (ADR-045): its tags, by name; a deleted tag is left out. */
  tags: Tag[];
  /** EP-039: its event, or null; an archived event is shown, a deleted one is not. */
  event: Event | null;
  /** EP-040 (D5, D7): who the expense is for, each with the part worked out from the amount. */
  forShares: ForShareDetail[];
  /** `needsReview` when amount shares no longer add up; `unallocatedMinor` is the difference. */
  forStatus: 'none' | 'ok' | 'needsReview';
  unallocatedMinor: number;
  /** EP-041 (D10): the card it was paid with, archived ones included. */
  card: PaymentCard | null;
  /** EP-045 (ADR-053): its merchant; a deleted one is not shown. */
  merchant: Merchant | null;
  /** EP-042 (A7): the asset it is for; a deleted one is not shown. */
  asset: Asset | null;
  /** EP-017: its receipt, or its purchase's; null when there is none (ADR-052). */
  receipt: ReceiptCard | null;
  /** EP-017: the purchase from several wallets it is part of, or null (D9, D10). */
  purchase: PurchaseDetail | null;
}

/** One person of an expense's "For" on S05. */
export interface ForShareDetail {
  personId: Uuid;
  name: string;
  archived: boolean;
  isSelf: boolean;
  shareBp: number | null;
  shareMinor: number | null;
  /** The person's part of the amount (largest remainder, ADR-028). */
  partMinor: number;
}

/** One line of a split on S05. The category is null when it is no longer in this profile. */
export interface SplitLineDetail {
  category: CategoryOption | null;
  amountMinor: number;
  note: string | null;
}

export interface TransferDetail extends DetailCommon {
  type: 'transfer';
  transfer: Transfer;
  source: Wallet | null;
  destination: Wallet | null;
  fee: Transaction | null;
  /** Null when the transfer has no fee (ADR-025). */
  feeRefunds: RefundSummary | null;
}

export type EntryDetail = TransactionDetail | TransferDetail;

export interface RefundSummary {
  currency: CurrencyCode;
  refundedMinor: number;
  refundableMinor: number;
  /** Newest first, voided ones included. */
  refunds: Refund[];
}

/** S05: what has come back on an expense, and what still can. */
export async function refundSummary(
  { session }: OpenProfile,
  original: Pick<Transaction, 'id' | 'amountMinor' | 'currency'>,
): Promise<RefundSummary> {
  const refunds = await session.refunds.listForOriginal(original.id);
  const { refundedMinor, refundableMinor } = refundsOutstanding(original, refunds);
  return {
    currency: original.currency,
    refundedMinor,
    refundableMinor,
    refunds: [...refunds].sort((a, b) => (a.occurredAt < b.occurredAt ? 1 : -1)),
  };
}

/** S05 of an income (ADR-050): its returns, and whether it can still be given back here. */
export interface IncomeReturnSummary {
  currency: CurrencyCode;
  returnedMinor: number;
  returnableMinor: number;
  /** False for a payment's charge income, which is returned on S15 (P2). */
  returnable: boolean;
  /** Newest first, voided ones included. */
  returns: Refund[];
}

async function incomeReturnSummary(
  { session }: OpenProfile,
  income: Transaction,
): Promise<IncomeReturnSummary> {
  const returns = (await session.refunds.listForOriginal(income.id)).filter(
    (r) => r.returnsIncome === true,
  );
  const payment =
    income.settlementId === undefined
      ? null
      : await session.debts.getSettlement(income.settlementId);
  // P2: a payment's charge income (or one whose payment is not here) is returned on S15.
  const chargeIncome =
    income.settlementId !== undefined && (!payment || payment.chargeTransactionId === income.id);
  const { refundedMinor, refundableMinor } = refundsOutstanding(income, returns);
  return {
    currency: income.currency,
    returnedMinor: refundedMinor,
    returnableMinor: refundableMinor,
    returnable: !chargeIncome && income.status === 'posted' && refundableMinor > 0,
    returns: [...returns].sort((a, b) => (a.occurredAt < b.occurredAt ? 1 : -1)),
  };
}

async function personOf(open: OpenProfile, transactionId: Uuid): Promise<Person | null> {
  const id = await personOfTransaction(open, transactionId);
  return id === null ? null : await open.session.people.get(id);
}

/** EP-039: a transaction's tags (by name) and event, for S05 and a refund's detail. */
export async function labelsDetailOf(
  open: OpenProfile,
  transactionId: Uuid,
): Promise<{ tags: Tag[]; event: Event | null }> {
  const labels = await labelsOfTransaction(open, transactionId);
  const tags = (await Promise.all(labels.tagIds.map((id) => open.session.tags.get(id))))
    .filter((t): t is Tag => t !== null)
    .sort((a, b) => a.name.localeCompare(b.name));
  const event = labels.eventId === null ? null : await open.session.events.get(labels.eventId);
  return { tags, event };
}

/** EP-040: an expense's "For" on S05, with each person's part and any amount left unallocated. */
async function forDetailOf(
  open: OpenProfile,
  t: Transaction,
): Promise<Pick<TransactionDetail, 'forShares' | 'forStatus' | 'unallocatedMinor'>> {
  if (!carriesAttribution(t)) return { forShares: [], forStatus: 'none', unallocatedMinor: 0 };
  const shares = await sharesOfTransaction(open, t.id);
  const attribution = attributionOf(t.amountMinor, shares);
  const divided = divideByAttribution(t.amountMinor, attribution);
  const selfId = await open.session.household.selfPersonId();
  const forShares: ForShareDetail[] = [];
  for (const share of shares) {
    const person = await open.session.people.get(share.personId);
    forShares.push({
      personId: share.personId,
      name: person?.name ?? '',
      archived: person?.archivedAt != null,
      isSelf: share.personId === selfId,
      shareBp: share.shareBp,
      shareMinor: share.shareMinor,
      partMinor: divided.byPerson.get(share.personId) ?? 0,
    });
  }
  return {
    forShares,
    forStatus: attribution.status,
    unallocatedMinor: attribution.status === 'needsReview' ? divided.unallocatedMinor : 0,
  };
}

async function walletOf(open: OpenProfile, id: Uuid): Promise<Wallet | null> {
  return (await open.session.wallets.get(id)) ?? null;
}

/** S05: everything shown about a transaction or transfer, voided ones included. */
export async function entryDetail(open: OpenProfile, ref: EntryRef): Promise<EntryDetail> {
  const { session, profile } = open;
  if (ref.type === 'transaction') {
    const t = await session.transactions.get(ref.id);
    if (!t) throw new TransactionError('notFound', `transaction ${ref.id} not found`);
    const byId = new Map(
      (await session.categories.list({ includeArchived: true })).map((c) => [c.id, c]),
    );
    const optionOf = (id: Uuid | null) => {
      const c = id === null ? undefined : byId.get(id);
      return c ? categoryOptionOf(c, byId, profile.locale) : null;
    };
    return {
      type: 'transaction',
      transaction: t,
      wallet: await walletOf(open, t.walletId),
      category: optionOf(t.categoryId),
      split:
        t.allocations?.map((l) => ({
          category: optionOf(l.categoryId),
          amountMinor: l.amountMinor,
          note: l.note,
        })) ?? null,
      feeOfTransferId: t.transferId,
      // ADR-048: a financed purchase shows its Returns' refunds (Return is its only way to one),
      // and a charge paid now is refunded like any expense (D4). A charge added to what is owed
      // is lowered only by its rebate (EP-038, Q1), so it has none.
      refunds:
        t.kind === 'expense' && !(t.debtCharge !== undefined && t.financedByDebtId !== undefined)
          ? await refundSummary(open, t)
          : null,
      incomeReturns: t.kind === 'income' ? await incomeReturnSummary(open, t) : null,
      financedByDebtId: t.debtCharge === undefined ? (t.financedByDebtId ?? null) : null,
      chargeOfDebtId: t.debtCharge?.debtId ?? null,
      interestOfDebtId:
        t.settlementId === undefined
          ? null
          : ((await session.debts.getSettlement(t.settlementId))?.debtId ?? null),
      ...(await (async () => {
        const person = await personOf(open, t.id);
        const selfId = person ? await session.household.selfPersonId() : null;
        return { person, personIsSelf: person !== null && person.id === selfId };
      })()),
      ...(await labelsDetailOf(open, t.id)),
      ...(await forDetailOf(open, t)),
      card: await (async () => {
        const id = await cardOfTransaction(open, t.id);
        return id === null ? null : await session.cards.get(id);
      })(),
      merchant: await (async () => {
        const id = await merchantOfTransaction(open, t.id);
        return id === null ? null : await session.merchants.get(id);
      })(),
      asset: await (async () => {
        const id = await assetOfTransaction(open, t.id);
        const asset = id === null ? null : await session.assets.get(id);
        return asset && asset.status === 'posted' && asset.deletedAt === null ? asset : null;
      })(),
      receipt: await receiptCardOf(open, t),
      purchase: await purchaseDetailOf(open, t),
      edited:
        t.status === 'posted' &&
        (t.version > 0 ||
          (await labelsEdited(open, t)) ||
          (await merchantEdited(open, t)) ||
          (await assetEdited(open, t))),
      voided: t.status === 'void',
      createdAt: t.createdAt,
      updatedAt: t.updatedAt,
      syncState: 'localOnly',
    };
  }
  const found = await session.transactions.getTransfer(ref.id);
  if (!found) throw new TransactionError('notFound', `transfer ${ref.id} not found`);
  const t = found.transfer;
  return {
    type: 'transfer',
    transfer: t,
    source: await walletOf(open, t.sourceWalletId),
    destination: await walletOf(open, t.destinationWalletId),
    fee: found.fee,
    feeRefunds: found.fee ? await refundSummary(open, found.fee) : null,
    edited: t.version > 0 && t.status === 'posted',
    voided: t.status === 'void',
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
    syncState: 'localOnly',
  };
}

/**
 * S05 "Delete": voids the entry after the screen's confirmation (EP-010). REVERSAL entries
 * cancel it in the ledger and the record stays as voided (ADR-002). A transfer's fee is
 * voided with it; a fee alone changes only through its transfer (ADR-003).
 */
export async function voidEntry(
  deps: AppDeps,
  { session }: OpenProfile,
  detail: EntryDetail,
  idempotencyKey: Uuid,
): Promise<void> {
  if (detail.voided) throw new TransactionError('voided', 'already voided');
  if (detail.type === 'transaction' && detail.feeOfTransferId !== null) {
    throw new TransactionError('feeOfTransfer', 'a fee is removed by editing its transfer');
  }
  await guarded(async () => {
    if (detail.type === 'transfer') {
      await session.transactions.voidTransfer(
        detail.transfer.id,
        detail.transfer.version,
        idempotencyKey,
      );
    } else {
      await session.transactions.void(
        detail.transaction.id,
        detail.transaction.version,
        idempotencyKey,
      );
    }
  });
  deps.events.emit(['transactions', 'ledger']);
}

/** EP-042: assets S04 offers, not deleted, by name; sold or closed ones after the others. */
export function assetChoices(assets: readonly Asset[]): Asset[] {
  return assets
    .filter((a) => a.status === 'posted' && a.deletedAt === null)
    .sort(
      (a, b) =>
        Number(a.disposal !== null) - Number(b.disposal !== null) ||
        a.name.localeCompare(b.name) ||
        (a.id < b.id ? -1 : 1),
    );
}
