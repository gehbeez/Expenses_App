// EP-017 PR B: what S18 (receipt), the S05 receipt card and purchase section, and S03's marks
// read, and S18's form. Web and Android share it; the rules stay in `receipts.ts` and the domain.
import {
  MAX_RECEIPT_LINES,
  QuantitySchema,
  type CurrencyCode,
  type Receipt,
  type Merchant,
  type Product,
  type ReceiptLine,
  type Transaction,
  type TransactionGroup,
  type Uuid,
} from '@expense-planner/contracts';
import {
  checkedAdd,
  DomainError,
  isCategoryArchived,
  merchantKey,
  receiptBreakdown,
  receiptLineTotal,
  receiptMatches,
  receiptPayments,
  receiptProblems,
  refundsOutstanding,
  type ReceiptProblem,
} from '@expense-planner/domain';
import { parseSignedAmountInput } from './amountInput.ts';
import type { AppDeps, OpenProfile } from './onboarding.ts';
import type { ReceiptInputPort } from './ports.ts';
import { merchantOfTransaction } from './merchantLinks.ts';
import { ReceiptError, confirmReceipt, receiptSubjectOf } from './receipts.ts';
import {
  amountText,
  categoryOptionOf,
  categoryOptionsInTreeOrder,
  guarded,
  type CategoryOption,
} from './transactions.ts';

const CHANGED = ['transactions'] as const;
const MAX_MERCHANT = 80;
const MAX_INVOICE = 40;
const MAX_UNIT = 16;
const MAX_DESCRIPTION = 200;
const MAX_NOTE = 500;

// ---------------------------------------------------------------------------------------------
// S05 and S03
// ---------------------------------------------------------------------------------------------

/** Draft, Confirmed, or Needs review when a confirmed receipt no longer matches (ADR-052). */
export type ReceiptState = 'draft' | 'confirmed' | 'needsReview';

/** The receipt card on S05. */
export interface ReceiptCard {
  id: Uuid;
  merchantName: string | null;
  itemCount: number;
  state: ReceiptState;
}

function stateOf(receipt: Receipt, payments: readonly Transaction[]): ReceiptState {
  if (receipt.status === 'draft') return 'draft';
  return receiptMatches(receipt, receiptPayments(payments)) ? 'confirmed' : 'needsReview';
}

const itemCount = (receipt: Receipt) => receipt.lines.filter((l) => l.kind === 'item').length;

/** The receipt of an expense, or of the purchase it belongs to; null when it has none. */
export async function receiptCardOf(
  { session }: Pick<OpenProfile, 'session'>,
  t: Transaction,
): Promise<ReceiptCard | null> {
  if (t.kind !== 'expense') return null;
  const receipt = await session.receipts.forSubject(t.groupId ?? t.id);
  if (!receipt) return null;
  const payments =
    t.groupId === undefined
      ? [t]
      : ((await session.transactions.getGroup(t.groupId))?.payments ?? []);
  return {
    id: receipt.id,
    merchantName: receipt.merchantName,
    itemCount: itemCount(receipt),
    state: stateOf(receipt, payments),
  };
}

/** One payment of a purchase on S05. */
export interface PurchasePaymentRow {
  transaction: Transaction;
  walletName: string;
  refundedMinor: number;
}

/** S05 of a payment that is part of a purchase paid from several wallets (D9, D10). */
export interface PurchaseDetail {
  group: TransactionGroup;
  /** This payment's place among the purchase's payments, from 1. */
  position: number;
  /** Every payment, voided ones included, in id order. */
  payments: PurchasePaymentRow[];
  /** Live payments: Delete whole purchase voids these. */
  liveCount: number;
  /** Live payments only: what still counts. 0 once the purchase is deleted. */
  originalMinor: number;
  refundedMinor: number;
  netMinor: number;
  /** Every payment was deleted: nothing counts in balances or reports. */
  deleted: boolean;
  /** What the purchase came to before it was deleted, from its deleted payments' amounts. */
  deletedOriginalMinor: number;
  /** Delete whole purchase is refused while a live payment has an active refund. */
  hasRefunds: boolean;
}

export async function purchaseDetailOf(
  { session }: Pick<OpenProfile, 'session'>,
  t: Transaction,
): Promise<PurchaseDetail | null> {
  if (t.groupId === undefined) return null;
  const found = await session.transactions.getGroup(t.groupId);
  if (!found) return null;
  const rows: PurchasePaymentRow[] = [];
  let originalMinor = 0;
  let refundedMinor = 0;
  let hasRefunds = false;
  let deletedOriginalMinor = 0;
  for (const p of found.payments) {
    const wallet = await session.wallets.get(p.walletId);
    const refunds = await session.refunds.listForOriginal(p.id);
    const back = refundsOutstanding(p, refunds).refundedMinor;
    rows.push({ transaction: p, walletName: wallet?.name ?? '', refundedMinor: back });
    deletedOriginalMinor = checkedAdd(deletedOriginalMinor, p.amountMinor);
    if (p.status !== 'posted') continue;
    originalMinor += p.amountMinor;
    refundedMinor += back;
    if (refunds.some((r) => r.status === 'posted')) hasRefunds = true;
  }
  const liveCount = found.payments.filter((p) => p.status === 'posted').length;
  return {
    group: found.group,
    position: found.payments.findIndex((p) => p.id === t.id) + 1,
    payments: rows,
    liveCount,
    originalMinor,
    refundedMinor,
    netMinor: originalMinor - refundedMinor,
    deleted: liveCount === 0,
    deletedOriginalMinor: liveCount === 0 ? deletedOriginalMinor : 0,
    hasRefunds,
  };
}

// ---------------------------------------------------------------------------------------------
// S18 form
// ---------------------------------------------------------------------------------------------

export type ReceiptLineKind = ReceiptLine['kind'];

/** One line as typed on S18; amounts are text in major units, as everywhere on screens. */
export interface ReceiptLineForm {
  /** Stable for lists while lines move; never stored. */
  key: string;
  kind: ReceiptLineKind;
  description: string;
  /** Items only. */
  quantity: string;
  unit: string;
  unitPrice: string;
  /** Empty means quantity times unit price; a typed total wins (ADR-052). */
  total: string;
  discount: string;
  tax: string;
  taxable: boolean;
  /**
   * Receipt-wide lines: the amount as shown on the receipt. A discount is typed as a positive
   * amount and stored below zero; rounding may be either sign.
   */
  amount: string;
  categoryId: Uuid | null;
  note: string;
  /** EP-045: items only, a product's id or '' (ADR-053). */
  productId: string;
}

export interface ReceiptForm {
  /** EP-045: a merchant's id or ''; when set, the receipt takes the merchant's name. */
  merchantId: string;
  /** Free text, kept for receipts saved without a merchant record (ADR-053). */
  merchantName: string;
  receiptDate: string;
  invoiceNumber: string;
  pricesIncludeTax: boolean;
  lines: ReceiptLineForm[];
}

export type ReceiptFormIssue =
  | 'merchant'
  | 'date'
  | 'invoice'
  | 'noLines'
  | 'tooManyLines'
  | 'description'
  | 'quantity'
  | 'unit'
  | 'unitPrice'
  | 'total'
  | 'discount'
  | 'tax'
  | 'amount'
  | 'note';

export class ReceiptFormError extends Error {
  constructor(
    readonly issue: ReceiptFormIssue,
    /** The line, from 0, or null for the receipt's own fields. */
    readonly line: number | null,
  ) {
    super(`receipt form: ${issue}${line === null ? '' : ` on line ${line + 1}`}`);
    this.name = 'ReceiptFormError';
  }
}

/** A payment S18 describes, with its wallet. */
export interface ReceiptPayment {
  transaction: Transaction;
  walletName: string;
}

/** Another receipt S18 can link to as a possible duplicate. */
export interface OtherReceipt {
  receipt: Receipt;
  /** An expense to open for it: its own, or the purchase's first payment. */
  transactionId: Uuid;
  totalMinor: number;
}

export interface ReceiptEditor {
  /** The expense S18 was opened from; its address and record binding (ADR-047). */
  openedFrom: Uuid;
  subject: { transactionId: Uuid; groupId: null } | { transactionId: null; groupId: Uuid };
  currency: CurrencyCode;
  payments: ReceiptPayment[];
  paidMinor: number;
  /** Installment purchase, debt interest, debt charge or transfer fee: one category (rev. 2). */
  singleCategory: CategoryOption | null;
  /** Expense categories to choose from: live ones, plus any the receipt already names. */
  categories: CategoryOption[];
  receipt: Receipt | null;
  /** The receipt's id: its own, or the one a new receipt will take. */
  receiptId: Uuid;
  /** The photos of the payments, for the identical-photo warning (D7): their other records. */
  duplicatePhotoTransactionIds: Uuid[];
  others: OtherReceipt[];
  /** EP-045: merchants and products to choose from, by name (ADR-053). */
  merchants: Merchant[];
  products: Product[];
  initial: ReceiptForm;
}

let lineKeys = 0;
/** A key for a new line on screen. */
export function newLineKey(): string {
  lineKeys += 1;
  return `line-${lineKeys}`;
}

/** An empty line of a kind, taking `categoryId` when given (an item takes the payment's). */
export function emptyReceiptLine(kind: ReceiptLineKind, categoryId: Uuid | null): ReceiptLineForm {
  return {
    key: newLineKey(),
    kind,
    description: '',
    quantity: '1',
    unit: '',
    unitPrice: '',
    total: '',
    discount: '',
    tax: '',
    taxable: true,
    amount: '',
    categoryId: kind === 'item' ? categoryId : null,
    note: '',
    productId: '',
  };
}

function lineFormOf(line: ReceiptLine, currency: CurrencyCode): ReceiptLineForm {
  const text = (minor: number) => (minor === 0 ? '' : amountText(minor, currency));
  if (line.kind === 'item') {
    const worked = receiptLineTotal(line.quantity, line.unitPriceMinor);
    return {
      ...emptyReceiptLine('item', line.categoryId),
      description: line.description,
      quantity: line.quantity,
      unit: line.unit ?? '',
      unitPrice: amountText(line.unitPriceMinor, currency),
      total: line.totalMinor === worked ? '' : amountText(line.totalMinor, currency),
      discount: text(line.discountMinor),
      tax: text(line.taxMinor),
      taxable: line.taxable,
      note: line.note ?? '',
      productId: line.productId ?? '',
    };
  }
  const shown = line.kind === 'discount' ? -line.amountMinor : line.amountMinor;
  return {
    ...emptyReceiptLine(line.kind, null),
    description: line.description ?? '',
    amount: shown < 0 ? `-${amountText(-shown, currency)}` : amountText(shown, currency),
    categoryId: line.categoryId,
    note: line.note ?? '',
  };
}

/** The payments' category when they keep one, else the first line's, for a new item. */
function prefillCategory(payments: readonly Transaction[]): Uuid | null {
  const first = payments[0];
  if (!first) return null;
  return first.categoryId ?? first.allocations?.[0]?.categoryId ?? null;
}

/**
 * S18, opened from an expense: its receipt, or the one its purchase has; a new form otherwise.
 * Returns null when the record is not an expense of this profile.
 */
export async function receiptEditor(
  deps: AppDeps,
  open: OpenProfile,
  transactionId: Uuid,
): Promise<ReceiptEditor | null> {
  const { session, profile } = open;
  let paid;
  try {
    paid = await receiptSubjectOf(open, transactionId);
  } catch (error) {
    if (error instanceof ReceiptError) return null;
    throw error;
  }
  const subjectId = paid.subject.transactionId ?? paid.subject.groupId;
  const payments = paid.payments.length > 0 ? paid.payments : await allPayments(open, paid.subject);
  const currency = payments[0]?.currency ?? profile.baseCurrency;
  const receipt = await session.receipts.forSubject(subjectId);
  const all = await session.categories.list({ includeArchived: true });
  const byId = new Map(all.map((c) => [c.id, c]));
  const used = new Set(
    (receipt?.lines ?? []).flatMap((l) => (l.categoryId === null ? [] : [l.categoryId])),
  );
  const categories = categoryOptionsInTreeOrder(
    all,
    'expense',
    profile.locale,
    (c) => !isCategoryArchived(c.id, byId) || used.has(c.id),
  );
  const single =
    paid.singleCategoryId === undefined || paid.singleCategoryId === null
      ? null
      : (() => {
          const c = byId.get(paid.singleCategoryId);
          return c ? categoryOptionOf(c, byId, profile.locale) : null;
        })();
  const wallets = new Map(
    (await session.wallets.list({ includeArchived: true })).map((w) => [w.id, w]),
  );
  const ids = new Set(payments.map((p) => p.id));
  const photos = (await session.attachments.listAll()).filter((a) => a.deletedAt === null);
  const mine = new Set(photos.filter((a) => ids.has(a.subjectId)).map((a) => a.sha256));
  const duplicatePhotoTransactionIds = [
    ...new Set(
      photos.filter((a) => mine.has(a.sha256) && !ids.has(a.subjectId)).map((a) => a.subjectId),
    ),
  ];
  const others: OtherReceipt[] = [];
  for (const r of await session.receipts.list()) {
    if (r.id === receipt?.id) continue;
    const openId =
      r.transactionId ??
      (await session.transactions.getGroup(r.groupId as Uuid))?.payments[0]?.id ??
      null;
    if (openId === null) continue;
    others.push({ receipt: r, transactionId: openId, totalMinor: receiptBreakdown(r).totalMinor });
  }
  const firstDate = payments[0]?.occurredLocalDate ?? '';
  const prefill = single?.category.id ?? prefillCategory(payments);
  const initial: ReceiptForm = receipt
    ? {
        merchantId: receipt.merchantId ?? '',
        merchantName: receipt.merchantName ?? '',
        receiptDate: receipt.receiptDate ?? firstDate,
        invoiceNumber: receipt.invoiceNumber ?? '',
        pricesIncludeTax: receipt.pricesIncludeTax,
        lines: receipt.lines.map((l) => lineFormOf(l, currency)),
      }
    : {
        merchantId: (await merchantOfTransaction(open, transactionId)) ?? '',
        merchantName: '',
        receiptDate: firstDate,
        invoiceNumber: '',
        pricesIncludeTax: true,
        lines: [emptyReceiptLine('item', prefill)],
      };
  return {
    openedFrom: transactionId,
    subject: paid.subject,
    currency,
    payments: payments.map((p) => ({
      transaction: p,
      walletName: wallets.get(p.walletId)?.name ?? '',
    })),
    paidMinor: paid.amountMinor,
    singleCategory: single,
    categories,
    receipt,
    receiptId: receipt?.id ?? deps.ids.newId(),
    duplicatePhotoTransactionIds,
    others,
    merchants: await session.merchants.list(),
    products: await session.products.list(),
    initial,
  };
}

async function allPayments(
  { session }: Pick<OpenProfile, 'session'>,
  subject: ReceiptEditor['subject'],
): Promise<Transaction[]> {
  if (subject.groupId !== null) {
    return (await session.transactions.getGroup(subject.groupId))?.payments ?? [];
  }
  const t = await session.transactions.get(subject.transactionId);
  return t ? [t] : [];
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function amountOf(
  text: string,
  currency: CurrencyCode,
  issue: ReceiptFormIssue,
  line: number,
  sign: 'positive' | 'any' = 'positive',
): number {
  const minor = parseSignedAmountInput(text, currency);
  if (minor === null || (sign === 'positive' && minor < 0)) throw new ReceiptFormError(issue, line);
  return minor;
}

/**
 * What the form says, as a receipt (status left to the save). Throws `ReceiptFormError` naming
 * the first field that is not valid. A single-category payment's lines all take its category.
 */
export function receiptInputOf(
  editor: Pick<ReceiptEditor, 'currency' | 'singleCategory'> &
    Partial<Pick<ReceiptEditor, 'merchants'>>,
  form: ReceiptForm,
): Omit<ReceiptInputPort, 'status'> {
  const chosen =
    form.merchantId === '' ? undefined : editor.merchants?.find((m) => m.id === form.merchantId);
  const merchant = chosen ? chosen.name : form.merchantName.trim();
  if (merchant.length > MAX_MERCHANT) throw new ReceiptFormError('merchant', null);
  const date = form.receiptDate.trim();
  if (date !== '' && (!DATE.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`)))) {
    throw new ReceiptFormError('date', null);
  }
  const invoice = form.invoiceNumber.trim();
  if (invoice.length > MAX_INVOICE) throw new ReceiptFormError('invoice', null);
  if (form.lines.length === 0) throw new ReceiptFormError('noLines', null);
  if (form.lines.length > MAX_RECEIPT_LINES) throw new ReceiptFormError('tooManyLines', null);
  const single = editor.singleCategory?.category.id ?? null;
  const { currency } = editor;
  const lines = form.lines.map((l, i): ReceiptLine => {
    const description = l.description.trim();
    if (description.length > MAX_DESCRIPTION) throw new ReceiptFormError('description', i);
    const note = l.note.trim();
    if (note.length > MAX_NOTE) throw new ReceiptFormError('note', i);
    const categoryId = single ?? l.categoryId;
    if (l.kind === 'item') {
      if (description === '') throw new ReceiptFormError('description', i);
      const quantity = l.quantity.trim();
      if (!QuantitySchema.safeParse(quantity).success) throw new ReceiptFormError('quantity', i);
      const unit = l.unit.trim();
      if (unit.length > MAX_UNIT) throw new ReceiptFormError('unit', i);
      const unitPriceMinor = amountOf(l.unitPrice, currency, 'unitPrice', i);
      let worked: number;
      try {
        worked = receiptLineTotal(quantity, unitPriceMinor);
      } catch (error) {
        if (error instanceof DomainError) throw new ReceiptFormError('total', i);
        throw error;
      }
      const totalMinor = l.total.trim() === '' ? worked : amountOf(l.total, currency, 'total', i);
      const discountMinor = amountOf(l.discount, currency, 'discount', i);
      if (discountMinor > totalMinor) throw new ReceiptFormError('discount', i);
      return {
        kind: 'item',
        description,
        quantity,
        unit: unit === '' ? null : unit,
        unitPriceMinor,
        totalMinor,
        discountMinor,
        taxMinor: amountOf(l.tax, currency, 'tax', i),
        taxable: l.taxable,
        categoryId,
        note: note === '' ? null : note,
        ...(l.productId === '' ? {} : { productId: l.productId }),
      };
    }
    const typed = amountOf(
      l.amount,
      currency,
      'amount',
      i,
      l.kind === 'rounding' ? 'any' : 'positive',
    );
    return {
      kind: l.kind,
      description: description === '' ? null : description,
      amountMinor: l.kind === 'discount' ? -typed : typed,
      categoryId: single === null ? l.categoryId : null,
      note: note === '' ? null : note,
    };
  });
  return {
    merchantName: merchant === '' ? null : merchant,
    ...(chosen ? { merchantId: chosen.id } : {}),
    receiptDate: date === '' ? null : date,
    invoiceNumber: invoice === '' ? null : invoice,
    pricesIncludeTax: form.pricesIncludeTax,
    lines,
  };
}

/** One category's total as Confirm would set it. */
export interface ReceiptCategoryPreview {
  categoryId: Uuid | null;
  name: string | null;
  amountMinor: number;
}

export interface ReceiptFormPreview {
  totalMinor: number;
  /** Paid less the receipt's total: above zero is left to add, below zero is over. */
  leftMinor: number;
  categories: ReceiptCategoryPreview[];
  /** What stops Confirm; empty when it can confirm. */
  problems: ReceiptProblem[];
  /** VAT that prices already include, shown and not added (rev. 2). */
  taxIncludedMinor: number;
  /** Other receipts with the same merchant, date and total (D7): a warning only. */
  duplicates: OtherReceipt[];
}

/** S18's live figures; null while a line is not yet valid, so typing stays quiet. */
export function receiptFormPreview(
  editor: ReceiptEditor,
  form: ReceiptForm,
): ReceiptFormPreview | null {
  let input;
  try {
    input = receiptInputOf(editor, form);
  } catch (error) {
    if (error instanceof ReceiptFormError) return null;
    throw error;
  }
  const receipt = { ...input, status: 'draft' as const, currency: editor.currency };
  let breakdown;
  try {
    breakdown = receiptBreakdown(receipt);
  } catch (error) {
    if (error instanceof DomainError) return null;
    throw error;
  }
  const names = new Map(editor.categories.map((o) => [o.category.id, o.fullName]));
  const key = merchantKey(input.merchantName);
  return {
    totalMinor: breakdown.totalMinor,
    leftMinor: editor.paidMinor - breakdown.totalMinor,
    categories: breakdown.categories.map((c) => ({
      categoryId: c.categoryId,
      name: c.categoryId === null ? null : (names.get(c.categoryId) ?? null),
      amountMinor: c.amountMinor,
    })),
    problems: receiptProblems(receipt, {
      amountMinor: editor.paidMinor,
      ...(editor.singleCategory ? { singleCategoryId: editor.singleCategory.category.id } : {}),
    }),
    taxIncludedMinor: breakdown.taxIncludedMinor,
    duplicates:
      input.merchantName === null || input.receiptDate === null
        ? []
        : editor.others.filter(
            (o) =>
              o.receipt.receiptDate === input.receiptDate &&
              o.receipt.currency === editor.currency &&
              merchantKey(o.receipt.merchantName) === key &&
              o.totalMinor === breakdown.totalMinor,
          ),
  };
}

/**
 * S18 Save draft or Confirm. Saving writes the receipt as a draft (a confirmed one becomes a draft
 * again when edited and saved as one); Confirm saves it and then sets the payments' categories
 * (`confirmReceipt`). Returns the stored receipt.
 */
/** A receipt without its merchant record, as an input without one clears it (EP-045). */
function withoutMerchant(r: Receipt): Omit<Receipt, 'merchantId'> {
  const rest: Receipt = { ...r };
  delete rest.merchantId;
  return rest;
}

export async function saveReceiptForm(
  deps: AppDeps,
  open: OpenProfile,
  editor: ReceiptEditor,
  form: ReceiptForm,
  action: 'draft' | 'confirm',
  idempotencyKey: Uuid,
): Promise<Receipt> {
  const input = receiptInputOf(editor, form);
  const { session } = open;
  try {
    const current = await session.receipts.get(editor.receiptId);
    const draft = { ...input, status: 'draft' as const };
    let saved: Receipt;
    if (current === null) {
      saved = await guarded(() => session.receipts.create(editor.receiptId, editor.subject, draft));
    } else {
      // The version the form opened with: a change on another device since is a conflict.
      const version = editor.receipt?.version ?? current.version;
      const same =
        current.status === (action === 'confirm' ? 'confirmed' : 'draft') &&
        JSON.stringify({ ...withoutMerchant(current), ...input }) === JSON.stringify(current);
      saved =
        same && action === 'draft'
          ? current
          : await guarded(() => session.receipts.update(editor.receiptId, draft, version));
    }
    if (action === 'confirm') {
      saved = await confirmReceipt(deps, open, saved.id, saved.version, idempotencyKey);
    }
    return saved;
  } finally {
    deps.events.emit(CHANGED);
  }
}

/** S05 and S18: delete the receipt only; the payment's categories stay (ADR-052). */
export async function deleteReceiptOf(
  deps: AppDeps,
  open: OpenProfile,
  receiptId: Uuid,
  expectedVersion: number,
): Promise<void> {
  await guarded(() => open.session.receipts.delete(receiptId, expectedVersion));
  deps.events.emit(CHANGED);
}

/** S05 "Delete whole purchase" (D9): voids every live payment in one command. */
export async function deletePurchase(
  deps: AppDeps,
  open: OpenProfile,
  groupId: Uuid,
  expectedVersion: number,
  idempotencyKey: Uuid,
): Promise<void> {
  await guarded(() =>
    open.session.transactions.voidGroup(groupId, expectedVersion, idempotencyKey),
  );
  deps.events.emit(['transactions', 'ledger', 'wallets']);
}
