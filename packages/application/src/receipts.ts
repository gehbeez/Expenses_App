// EP-017 PR A: receipts and purchases paid from several wallets (ADR-022, ADR-052 revision 2).
// Use cases only: the arithmetic is in `packages/domain` (receipts.ts), every write goes through a
// repository, and nothing here moves money on its own. Screens come in PR B.
import type {
  Allocation,
  Attachment,
  CurrencyCode,
  Receipt,
  Transaction,
  TransactionGroup,
  Uuid,
} from '@expense-planner/contracts';
import {
  categoryFields,
  checkAttribution,
  checkedAdd,
  checkedSubtract,
  merchantKey,
  receiptBreakdown,
  receiptMatches,
  receiptPayments,
  receiptProblems,
  refundsOutstanding,
  spreadOverPayments,
  type PurchaseLine,
  type ReceiptBreakdown,
  type ReceiptProblem,
  type ShareInput,
} from '@expense-planner/domain';
import type { AppDeps, OpenProfile } from './onboarding.ts';
import type { ReceiptInputPort, ReceiptSubjectPort } from './ports.ts';
import { setTransactionMerchant } from './merchantLinks.ts';
import { guarded, writeTransactionLinks, type UnsavedLinks } from './transactions.ts';

export type ReceiptIssue =
  /** The receipt does not add up to what was paid, or misses a category (ADR-052). */
  | 'problems'
  /** "For" shares that do not add up to the purchase. */
  | 'shares'
  | 'notFound';

export class ReceiptError extends Error {
  constructor(
    readonly issue: ReceiptIssue,
    message: string,
    readonly problems: readonly ReceiptProblem[] = [],
  ) {
    super(message);
    this.name = 'ReceiptError';
  }
}

// ---------------------------------------------------------------------------------------------
// Purchases paid from several wallets (D8, D10)
// ---------------------------------------------------------------------------------------------

export interface PurchasePaymentInput {
  transactionId: Uuid;
  walletId: Uuid;
  amountMinor: number;
  /** Wallet and card belong to each payment (ADR-052, revision 2). */
  cardId?: Uuid | null;
}

export interface PurchaseInput {
  groupId: Uuid;
  categoryId: Uuid | null;
  allocations?: Allocation[];
  payments: PurchasePaymentInput[];
  note: string | null;
  priority: Transaction['priority'];
  affectsBalance: boolean;
  inReports: boolean;
  occurredAt: string;
  occurredTz: string;
  occurredLocalDate: string;
  /** Purchase-level: on every payment, without double counting (ADR-052, revision 2). */
  personId?: Uuid | null;
  tagIds?: readonly Uuid[];
  eventId?: Uuid | null;
  /** EP-045: the merchant, on every payment (ADR-053). */
  merchantId?: Uuid | null;
  shares?: readonly ShareInput[];
}

export interface SavedPurchase {
  groupId: Uuid;
  /** Each payment, with any of its links that could not be saved (EP-115, F2). */
  payments: { transactionId: Uuid; unsaved?: UnsavedLinks }[];
}

/**
 * "For" shares of each payment (ADR-052, revision 2): a share in percent applies to each payment
 * as it is; shares as amounts are spread over the payments in proportion, exactly, so each person's
 * total over the purchase equals their share and each payment's shares add up to it.
 */
export function sharesPerPayment(
  shares: readonly ShareInput[],
  amounts: readonly number[],
): ShareInput[][] {
  if (shares.length === 0) return amounts.map(() => []);
  if (shares.every((s) => s.shareBp !== null))
    return amounts.map(() => shares.map((s) => ({ ...s })));
  const lines: PurchaseLine[] = shares.map((s) => ({
    categoryId: s.personId,
    amountMinor: s.shareMinor ?? 0,
    note: null,
  }));
  return spreadOverPayments(lines, amounts).map((parts) =>
    parts.map((p) => ({ personId: p.categoryId, shareBp: null, shareMinor: p.amountMinor })),
  );
}

/**
 * Records a purchase paid from several wallets: the group and its payments in one ledger command
 * (atomic, one key), then each payment's links, as S04 saves a transaction's (EP-115, F2). A retry
 * with the same key records nothing more; its links are written again, which changes nothing.
 */
export async function recordPurchase(
  deps: AppDeps,
  open: OpenProfile,
  input: PurchaseInput,
  idempotencyKey: Uuid,
): Promise<SavedPurchase> {
  const amounts = input.payments.map((p) => p.amountMinor);
  const total = amounts.reduce((sum, a) => checkedAdd(sum, a), 0);
  const shares = input.shares ?? [];
  try {
    checkAttribution(total, shares);
  } catch (error) {
    throw new ReceiptError('shares', String(error));
  }
  await guarded(() =>
    open.session.transactions.recordGroup(
      {
        groupId: input.groupId,
        categoryId: input.categoryId,
        ...(input.allocations === undefined ? {} : { allocations: input.allocations }),
        payments: input.payments.map(({ transactionId, walletId, amountMinor }) => ({
          transactionId,
          walletId,
          amountMinor,
        })),
        note: input.note,
        priority: input.priority,
        affectsBalance: input.affectsBalance,
        inReports: input.inReports,
        occurredAt: input.occurredAt,
        occurredTz: input.occurredTz,
        occurredLocalDate: input.occurredLocalDate,
      },
      idempotencyKey,
    ),
  );
  const perPayment = input.shares === undefined ? null : sharesPerPayment(shares, amounts);
  const saved: SavedPurchase['payments'] = [];
  for (const [j, payment] of input.payments.entries()) {
    const unsaved = await writeTransactionLinks(
      deps,
      open,
      payment.transactionId,
      {
        ...(input.personId === undefined ? {} : { personId: input.personId }),
        ...(input.tagIds === undefined ? {} : { tagIds: input.tagIds }),
        ...(input.eventId === undefined ? {} : { eventId: input.eventId }),
        ...(input.merchantId === undefined ? {} : { merchantId: input.merchantId }),
        ...(perPayment === null ? {} : { shares: perPayment[j] ?? [] }),
        ...(payment.cardId === undefined ? {} : { cardId: payment.cardId }),
      },
      true,
    );
    saved.push(
      unsaved === null
        ? { transactionId: payment.transactionId }
        : { transactionId: payment.transactionId, unsaved },
    );
  }
  return { groupId: input.groupId, payments: saved };
}

export interface PurchasePaymentSummary {
  transaction: Transaction;
  refundedMinor: number;
}

/** A purchase's original, refunded and net amounts, added up from its live payments (D10). */
export interface PurchaseSummary {
  group: TransactionGroup;
  currency: CurrencyCode;
  payments: PurchasePaymentSummary[];
  originalMinor: number;
  refundedMinor: number;
  netMinor: number;
}

/** What a purchase cost, what came back on each payment, and the net (ADR-052, revision 2). */
export async function purchaseSummary(open: OpenProfile, groupId: Uuid): Promise<PurchaseSummary> {
  const found = await open.session.transactions.getGroup(groupId);
  if (!found) throw new ReceiptError('notFound', `purchase ${groupId} not found`);
  const payments: PurchasePaymentSummary[] = [];
  let originalMinor = 0;
  let refundedMinor = 0;
  for (const t of found.payments.filter((p) => p.status === 'posted')) {
    const refunds = await open.session.refunds.listForOriginal(t.id);
    const { refundedMinor: back } = refundsOutstanding(t, refunds);
    payments.push({ transaction: t, refundedMinor: back });
    originalMinor = checkedAdd(originalMinor, t.amountMinor);
    refundedMinor = checkedAdd(refundedMinor, back);
  }
  return {
    group: found.group,
    currency: found.group.currency,
    payments,
    originalMinor,
    refundedMinor,
    netMinor: checkedSubtract(originalMinor, refundedMinor),
  };
}

// ---------------------------------------------------------------------------------------------
// Receipts (ADR-052)
// ---------------------------------------------------------------------------------------------

/** What a receipt describes: one expense, or a purchase with all its live payments. */
interface Paid {
  subject: ReceiptSubjectPort;
  payments: Transaction[];
  /** Every payment, deleted ones included: what the receipt is checked against (receiptPayments). */
  all: Transaction[];
  amountMinor: number;
  /** Installment purchases, debt interest and transfer fees keep one category (revision 2). */
  singleCategoryId?: Uuid | null;
}

const keepsOneCategory = (t: Transaction) =>
  t.financedByDebtId !== undefined ||
  t.debtCharge !== undefined ||
  t.settlementId !== undefined ||
  t.transferId !== null;

/**
 * The expense or purchase a receipt is for. A payment of a purchase is described by the purchase's
 * receipt, so a receipt started from it is the purchase's.
 */
export async function receiptSubjectOf(open: OpenProfile, transactionId: Uuid): Promise<Paid> {
  const t = await open.session.transactions.get(transactionId);
  if (!t || t.kind !== 'expense') {
    throw new ReceiptError('notFound', `expense ${transactionId} not found`);
  }
  if (t.groupId !== undefined) return paidOfGroup(open, t.groupId);
  return {
    subject: { transactionId: t.id, groupId: null },
    payments: [t],
    all: [t],
    amountMinor: t.status === 'posted' ? t.amountMinor : 0,
    ...(keepsOneCategory(t) ? { singleCategoryId: t.categoryId } : {}),
  };
}

async function paidOfGroup(open: OpenProfile, groupId: Uuid): Promise<Paid> {
  const found = await open.session.transactions.getGroup(groupId);
  if (!found) throw new ReceiptError('notFound', `purchase ${groupId} not found`);
  const live = found.payments.filter((p) => p.status === 'posted');
  return {
    subject: { transactionId: null, groupId },
    payments: live,
    all: found.payments,
    amountMinor: live.reduce((sum, p) => checkedAdd(sum, p.amountMinor), 0),
  };
}

async function paidOfReceipt(open: OpenProfile, receipt: Receipt): Promise<Paid> {
  return receipt.groupId !== null
    ? paidOfGroup(open, receipt.groupId)
    : receiptSubjectOf(open, receipt.transactionId as Uuid);
}

export interface ReceiptView {
  receipt: Receipt;
  breakdown: ReceiptBreakdown;
  /** What stops a confirm, against what was paid now. */
  problems: ReceiptProblem[];
  /** Confirmed, but what was paid no longer matches it: nothing is changed (ADR-052). */
  needsReview: boolean;
  paidMinor: number;
  /** Other receipts with the same merchant, date and total (D7): a warning only. */
  duplicateReceiptIds: Uuid[];
  /** Photos of the payments identical to a photo on another record (this device only, D7). */
  duplicatePhotos: { attachmentId: Uuid; otherSubjectId: Uuid }[];
}

/** S18 and S05: a receipt, its breakdown, whether it still matches, and duplicate warnings. */
export async function receiptView(open: OpenProfile, receiptId: Uuid): Promise<ReceiptView> {
  const receipt = await open.session.receipts.get(receiptId);
  if (!receipt) throw new ReceiptError('notFound', `receipt ${receiptId} not found`);
  const paid = await paidOfReceipt(open, receipt);
  const breakdown = receiptBreakdown(receipt);
  const problems = receiptProblems(receipt, {
    amountMinor: paid.amountMinor,
    ...(paid.singleCategoryId === undefined ? {} : { singleCategoryId: paid.singleCategoryId }),
  });
  const needsReview =
    receipt.status === 'confirmed' && !receiptMatches(receipt, receiptPayments(paid.all));
  const others = (await open.session.receipts.list()).filter((r) => r.id !== receipt.id);
  const key = merchantKey(receipt.merchantName);
  const duplicateReceiptIds =
    receipt.merchantName === null || receipt.receiptDate === null
      ? []
      : others
          .filter(
            (r) =>
              r.receiptDate === receipt.receiptDate &&
              r.currency === receipt.currency &&
              merchantKey(r.merchantName) === key &&
              receiptBreakdown(r).totalMinor === breakdown.totalMinor,
          )
          .map((r) => r.id);
  const paymentIds = new Set(paid.payments.map((p) => p.id));
  const photos = await open.session.attachments.listAll();
  const live = photos.filter((a: Attachment) => a.deletedAt === null);
  const duplicatePhotos = live
    .filter((a) => paymentIds.has(a.subjectId))
    .flatMap((mine) =>
      live
        .filter((a) => a.sha256 === mine.sha256 && !paymentIds.has(a.subjectId))
        .map((other) => ({ attachmentId: mine.id, otherSubjectId: other.subjectId })),
    );
  return {
    receipt,
    breakdown,
    problems,
    needsReview,
    paidMinor: paid.amountMinor,
    duplicateReceiptIds,
    duplicatePhotos,
  };
}

/**
 * Saves a receipt as a draft (D4): creates it for an expense or purchase, or replaces what an
 * existing one says. A draft never changes a payment. The id comes from the form, so a retried
 * save creates one receipt.
 */
export async function saveReceiptDraft(
  open: OpenProfile,
  receiptId: Uuid,
  subjectTransactionId: Uuid,
  input: Omit<ReceiptInputPort, 'status'>,
  expectedVersion: number | null,
): Promise<Receipt> {
  const draft = { ...input, status: 'draft' as const };
  return guarded(async () => {
    if (expectedVersion !== null)
      return open.session.receipts.update(receiptId, draft, expectedVersion);
    const paid = await receiptSubjectOf(open, subjectTransactionId);
    return open.session.receipts.create(receiptId, paid.subject, draft);
  });
}

/**
 * Confirms a receipt (ADR-052): it must add up to what was paid, with a category on every item.
 * The receipt is saved first; then each payment's categories are set from it through a category
 * edit, which posts nothing (ADR-020): `transaction.annotate` for one expense, `group.annotate`
 * spread over a purchase's payments. If that edit fails, the receipt reads Needs review and
 * Confirm can be run again; a repeated confirm changes nothing that is in place.
 */
export async function confirmReceipt(
  deps: AppDeps,
  open: OpenProfile,
  receiptId: Uuid,
  expectedVersion: number,
  idempotencyKey: Uuid,
): Promise<Receipt> {
  const current = await open.session.receipts.get(receiptId);
  if (!current) throw new ReceiptError('notFound', `receipt ${receiptId} not found`);
  const paid = await paidOfReceipt(open, current);
  const problems = receiptProblems(current, {
    amountMinor: paid.amountMinor,
    ...(paid.singleCategoryId === undefined ? {} : { singleCategoryId: paid.singleCategoryId }),
  });
  if (problems.length > 0) {
    throw new ReceiptError('problems', `receipt ${receiptId}: ${problems.join(', ')}`, problems);
  }
  const confirmed = await guarded(() =>
    open.session.receipts.update(
      receiptId,
      {
        merchantName: current.merchantName,
        ...(current.merchantId === undefined ? {} : { merchantId: current.merchantId }),
        receiptDate: current.receiptDate,
        invoiceNumber: current.invoiceNumber,
        pricesIncludeTax: current.pricesIncludeTax,
        status: 'confirmed',
        lines: current.lines,
      },
      expectedVersion,
    ),
  );
  // EP-045 (ADR-053): a confirmed receipt with a merchant links its payments to it; a link in
  // place is left as it is, so a repeated confirm writes nothing.
  if (
    confirmed.merchantId !== undefined &&
    (await open.session.merchants.get(confirmed.merchantId))
  ) {
    for (const p of paid.payments) {
      await setTransactionMerchant(deps, open, p.id, confirmed.merchantId);
    }
  }
  // One category kept, or the payments already say what the receipt says: nothing to edit, so a
  // repeated confirm writes nothing.
  if (paid.singleCategoryId !== undefined || receiptMatches(confirmed, paid.payments)) {
    return confirmed;
  }
  const lines: PurchaseLine[] = receiptBreakdown(confirmed).categories.map((c) => ({
    categoryId: c.categoryId as Uuid,
    amountMinor: c.amountMinor,
    note: null,
  }));
  await guarded(async () => {
    if (paid.subject.groupId !== null) {
      await open.session.transactions.annotateGroup(
        {
          groupId: paid.subject.groupId,
          ...categoryFields(lines),
          payments: paid.payments.map((p) => ({ transactionId: p.id, expectedVersion: p.version })),
        },
        idempotencyKey,
      );
      return;
    }
    const t = paid.payments[0] as Transaction;
    await open.session.transactions.annotate(
      { transactionId: t.id, ...categoryFields(lines), note: t.note, priority: t.priority },
      t.version,
      idempotencyKey,
    );
  });
  return confirmed;
}

/** Deletes a receipt only; its payment's categories stay as they are (ADR-052). */
export function deleteReceipt(
  open: OpenProfile,
  receiptId: Uuid,
  expectedVersion: number,
): Promise<Receipt> {
  return guarded(() => open.session.receipts.delete(receiptId, expectedVersion));
}

/** "Delete whole purchase" (D9): voids every live payment; refused while any has active refunds. */
export async function voidPurchase(
  open: OpenProfile,
  groupId: Uuid,
  expectedVersion: number,
  idempotencyKey: Uuid,
): Promise<void> {
  await guarded(() =>
    open.session.transactions.voidGroup(groupId, expectedVersion, idempotencyKey),
  );
}
