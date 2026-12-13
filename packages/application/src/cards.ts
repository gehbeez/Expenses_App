// EP-041 (ADR-032 as amended 2026-12-11; Batch 11 D10, D12, O2): debit and credit cards as labels
// on their wallet's transactions, and the credit panel of a credit wallet. Nothing here posts: a
// card holds no balance, and "paid with" is a metadata link (ADR-020).
import {
  EMPTY_HISTORY_FILTER,
  looksLikeFullNumber,
  type CardNetwork,
  type HistoryFilter,
  type PaymentCard,
  type RecordLink,
  type Transaction,
  type UtcTimestamp,
  type Uuid,
  type Wallet,
  type WalletDetails,
} from '@expense-planner/contracts';
import {
  cardExpired,
  checkedAdd,
  addDays,
  creditFigures,
  localDateOf,
  statementCycle,
  walletCashTotal,
  type CreditFigures,
  type StatementCycle,
} from '@expense-planner/domain';
import { transactionHistory } from './history.ts';
import type { PaymentCardInputPort } from './ports.ts';
import type { AppDeps, OpenProfile } from './onboarding.ts';
import { walletDetailsOf } from './wallets.ts';

export type CardProblem =
  | 'nickname'
  | 'last4'
  | 'expiry'
  | 'kind'
  | 'wallet'
  | 'notFound'
  | 'conflict'
  | 'upgradeRequired'
  /** D10: a card on another wallet than the transaction's, or a transfer or fee. */
  | 'notPayable'
  | 'archived';

export class CardError extends Error {
  constructor(
    readonly problem: CardProblem,
    message: string,
  ) {
    super(message);
    this.name = 'CardError';
  }
}

const codeOf = (error: unknown): unknown =>
  typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;

async function guarded<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    const code = codeOf(error);
    if (code === 'UPGRADE_REQUIRED') throw new CardError('upgradeRequired', String(error));
    if (code === 'VERSION_CONFLICT') throw new CardError('conflict', String(error));
    if (code === 'NOT_FOUND') throw new CardError('notFound', String(error));
    if (code === 'VALIDATION_ERROR') throw new CardError('kind', String(error));
    throw error;
  }
}

/**
 * Saves a card (D10). The contracts refuse a full card number anywhere in its text, and keep at most
 * the last four digits (ADR-032). A new card takes the id its form opened with (EP-109).
 */
export async function saveCard(
  deps: AppDeps,
  { session }: Pick<OpenProfile, 'session'>,
  id: Uuid,
  existing: PaymentCard | null,
  input: PaymentCardInputPort,
): Promise<PaymentCard> {
  const nickname = input.nickname.trim();
  if (nickname === '' || nickname.length > 60) throw new CardError('nickname', 'enter a name');
  // Checked here so a full number is named as such, never stored (ADR-032).
  if (looksLikeFullNumber(nickname)) throw new CardError('nickname', 'never a full card number');
  if (input.last4 !== null && !/^[0-9]{4}$/.test(input.last4)) {
    throw new CardError('last4', 'last four digits only');
  }
  if ((input.expiryMonth === null) !== (input.expiryYear === null)) {
    throw new CardError('expiry', 'month and year together');
  }
  const clean = { ...input, nickname };
  const saved = await guarded(() => {
    if (!existing) return session.cards.create(id, clean);
    return session.cards.update(
      existing.id,
      {
        nickname: clean.nickname,
        network: clean.network,
        last4: clean.last4,
        expiryMonth: clean.expiryMonth,
        expiryYear: clean.expiryYear,
      },
      existing.version,
    );
  });
  deps.events.emit(['cards']);
  return saved;
}

/** The S07 card form as typed (D10). */
export interface CardForm {
  nickname: string;
  network: CardNetwork;
  last4: string;
  /** "1" to "12", or empty with the year empty. */
  expiryMonth: string;
  /** Four digits, or empty with the month empty. */
  expiryYear: string;
}

export function cardFormOf(card: PaymentCard | null): CardForm {
  return {
    nickname: card?.nickname ?? '',
    network: card?.network ?? 'visa',
    last4: card?.last4 ?? '',
    expiryMonth: card?.expiryMonth == null ? '' : String(card.expiryMonth),
    expiryYear: card?.expiryYear == null ? '' : String(card.expiryYear),
  };
}

/**
 * The kind of card a wallet holds (ADR-032): credit on a credit wallet, debit on a bank or `other`
 * wallet, none on cash.
 */
export function walletCardKind(wallet: Pick<Wallet, 'type'>): 'debit' | 'credit' | null {
  if (wallet.type === 'credit') return 'credit';
  if (wallet.type === 'bank' || wallet.type === 'other') return 'debit';
  return null;
}

/**
 * Saves the S07 card form for `wallet`. The month and year come together; nothing else of a number
 * than its last four digits is kept (ADR-032).
 */
export async function saveCardForm(
  deps: AppDeps,
  open: Pick<OpenProfile, 'session'>,
  id: Uuid,
  existing: PaymentCard | null,
  wallet: Wallet,
  form: CardForm,
): Promise<PaymentCard> {
  const last4 = form.last4.trim();
  const month = form.expiryMonth.trim();
  const year = form.expiryYear.trim();
  const expiryMonth = month === '' ? null : /^[0-9]{1,2}$/.test(month) ? Number(month) : NaN;
  const expiryYear = year === '' ? null : /^[0-9]{4}$/.test(year) ? Number(year) : NaN;
  if (
    (expiryMonth !== null && !(expiryMonth >= 1 && expiryMonth <= 12)) ||
    (expiryYear !== null && !(expiryYear >= 2000 && expiryYear <= 2100))
  ) {
    throw new CardError('expiry', 'a month from 1 to 12 and a four-digit year');
  }
  const kind = walletCardKind(wallet);
  if (kind === null) throw new CardError('kind', `a ${wallet.type} wallet holds no card`);
  return saveCard(deps, open, id, existing, {
    walletId: wallet.id,
    kind,
    nickname: form.nickname,
    network: form.network,
    last4: last4 === '' ? null : last4,
    expiryMonth,
    expiryYear,
  });
}

export async function archiveCard(
  deps: AppDeps,
  { session }: Pick<OpenProfile, 'session'>,
  card: PaymentCard,
): Promise<PaymentCard> {
  const result = await guarded(() => session.cards.archive(card.id, card.version));
  deps.events.emit(['cards']);
  return result;
}

export async function restoreCard(
  deps: AppDeps,
  { session }: Pick<OpenProfile, 'session'>,
  card: PaymentCard,
): Promise<PaymentCard> {
  const result = await guarded(() => session.cards.restore(card.id, card.version));
  deps.events.emit(['cards']);
  return result;
}

/** A card as S04 offers it: expired ones warn when chosen (Batch 11 amendment). */
export interface CardChoice {
  card: PaymentCard;
  expired: boolean;
}

/** The live cards of a wallet for S04, with the expired mark for today. */
export async function cardsForWallet(
  deps: AppDeps,
  open: OpenProfile,
  walletId: Uuid,
): Promise<CardChoice[]> {
  const today = localDateOf(deps.clock.now(), open.profile.timeZone);
  return (await open.session.cards.list())
    .filter((c) => c.walletId === walletId && c.archivedAt === null)
    .map((card) => ({ card, expired: cardExpired(card, today) }));
}

/** S07's card list (D10): every card of a wallet, archived ones last, each with its expired mark. */
export async function walletCards(
  deps: AppDeps,
  open: OpenProfile,
  walletId: Uuid,
): Promise<CardChoice[]> {
  const today = localDateOf(deps.clock.now(), open.profile.timeZone);
  return (await open.session.cards.list())
    .filter((c) => c.walletId === walletId)
    .sort((a, b) =>
      (a.archivedAt === null) !== (b.archivedAt === null)
        ? a.archivedAt === null
          ? -1
          : 1
        : a.createdAt < b.createdAt
          ? -1
          : a.createdAt > b.createdAt
            ? 1
            : 0,
    )
    .map((card) => ({ card, expired: cardExpired(card, today) }));
}

const isPaidWith = (l: RecordLink) =>
  l.linkType === 'paidWith' && l.targetType === 'paymentInstrument';

/** Whether a transaction can name a card (D10): an income or expense that is not a fee. */
export function carriesCard(t: Pick<Transaction, 'kind' | 'transferId'>): boolean {
  return (t.kind === 'income' || t.kind === 'expense') && t.transferId === null;
}

/** The card a transaction was paid with, or null. */
export async function cardOfTransaction(
  { session }: Pick<OpenProfile, 'session'>,
  transactionId: Uuid,
): Promise<Uuid | null> {
  const links = await session.links.listBySource(transactionId);
  return links.find(isPaidWith)?.targetId ?? null;
}

/**
 * Sets or clears the card of a transaction (D10): at most one, of the transaction's own wallet.
 * A metadata change that posts nothing; a retry changes nothing. An archived card already on the
 * record stays; a new choice must be live. Returns whether a link changed.
 */
export async function setTransactionCard(
  deps: AppDeps,
  { session }: Pick<OpenProfile, 'session'>,
  transactionId: Uuid,
  cardId: Uuid | null,
  options: { at?: UtcTimestamp } = {},
): Promise<boolean> {
  const t = await session.transactions.get(transactionId);
  if (!t) throw new CardError('notFound', `transaction ${transactionId} not found`);
  const links = (await session.links.listBySource(transactionId)).filter(isPaidWith);
  const current = links[0]?.targetId ?? null;
  if (cardId !== null) {
    if (!carriesCard(t)) throw new CardError('notPayable', `${t.kind} ${t.id} names no card`);
    if (cardId !== current) {
      const card = await session.cards.get(cardId);
      if (!card) throw new CardError('notFound', `card ${cardId} not found`);
      if (card.walletId !== t.walletId) throw new CardError('notPayable', 'card of another wallet');
      if (card.archivedAt !== null) throw new CardError('archived', `card ${cardId} archived`);
    }
  }
  let changed = false;
  for (const l of links) {
    if (l.targetId === cardId) continue;
    await session.links.unlink(l.id);
    changed = true;
  }
  if (cardId !== null && !links.some((l) => l.targetId === cardId)) {
    await session.links.link(
      {
        sourceType: 'transaction',
        sourceId: transactionId,
        linkType: 'paidWith',
        targetType: 'paymentInstrument',
        targetId: cardId,
        shareBp: null,
        shareMinor: null,
      },
      options,
    );
    changed = true;
  }
  if (changed) deps.events.emit(['transactions', 'cards']);
  return changed;
}

/** One figure of the current cycle and the S03 filter that lists exactly its records. */
export interface CycleFigure {
  amountMinor: number;
  filter: HistoryFilter;
}

/**
 * The current cycle's figures (D12; owner, 2026-12-13): spent is purchases and charges paid with
 * the card (its expenses, fees and interest included); payments are money paid into the card
 * (transfers into it, and income credited to it); refunds are refunds into it (ADR-025). Transfers
 * out, balance adjustments, opening corrections, debt and capital movements, voided and
 * balance-excluded records are in none of them; they still count in the balance.
 */
export interface CycleTotals {
  spent: CycleFigure;
  payments: CycleFigure;
  refunds: CycleFigure;
}

/** The S03 filters of the cycle's figures: one wallet, the cycle's dates, one direction of cash. */
export function cycleFilters(
  walletId: Uuid,
  from: string,
  to: string,
): Record<keyof CycleTotals, HistoryFilter> {
  const base = { ...EMPTY_HISTORY_FILTER, walletIds: [walletId], from, to };
  return {
    spent: { ...base, types: ['expense'], walletCash: 'out' },
    payments: { ...base, types: ['transfer', 'income'], walletCash: 'in' },
    refunds: { ...base, types: ['refund'], walletCash: 'in' },
  };
}

/** Each figure is summed from the rows its S03 filter lists, so the two always agree. */
async function cycleTotals(
  open: OpenProfile,
  walletId: Uuid,
  from: string,
  to: string,
): Promise<CycleTotals> {
  const filters = cycleFilters(walletId, from, to);
  const figure = async (filter: HistoryFilter): Promise<CycleFigure> => {
    const page = await transactionHistory(open, filter, null, Number.MAX_SAFE_INTEGER);
    const direction = filter.walletCash ?? 'out';
    return { amountMinor: walletCashTotal(page.items, direction, [walletId]), filter };
  };
  return {
    spent: await figure(filters.spent),
    payments: await figure(filters.payments),
    refunds: await figure(filters.refunds),
  };
}

/** S07's credit panel (D12, O2): the terms and the five figures, worked out from the ledger. */
export interface CreditPanel {
  wallet: Wallet;
  /** The terms (option A: their own record); null when none were entered. */
  details: WalletDetails | null;
  cycle: StatementCycle | null;
  figures: CreditFigures;
  /**
   * The current cycle, from the day after the last statement to today, with its spending,
   * payments and refunds (D12); each opens S03 on its own filter. Null without a cycle.
   */
  current: { from: string; to: string; totals: CycleTotals } | null;
  cards: CardChoice[];
}

/**
 * The credit panel of a credit wallet, or null for any other type. Without a statement day the
 * statement figures are not shown (cycle null): the panel keeps limit, outstanding and available.
 */
export async function creditPanel(
  deps: AppDeps,
  open: OpenProfile,
  walletId: Uuid,
): Promise<CreditPanel | null> {
  const wallet = await open.session.wallets.get(walletId);
  if (!wallet || wallet.type !== 'credit') return null;
  const details = await walletDetailsOf(open, walletId);
  const today = localDateOf(deps.clock.now(), open.profile.timeZone);
  const entries = await open.session.wallets.entries(walletId);
  const own = entries.filter((e) => e.walletId === walletId);
  let balance = 0;
  for (const e of own) if (e.affectsBalance) balance = checkedAdd(balance, e.deltaMinor);
  const cycle =
    details?.statementDay != null
      ? statementCycle(details.statementDay, details.paymentDueDay ?? details.statementDay, today)
      : null;
  let statementEnd = 0;
  if (cycle) {
    for (const e of own) {
      if (e.affectsBalance && e.occurredLocalDate <= cycle.lastStatement) {
        statementEnd = checkedAdd(statementEnd, e.deltaMinor);
      }
    }
  }
  const figures = creditFigures({
    limitMinor: details?.creditLimitMinor ?? null,
    balanceMinor: balance,
    statementEndBalanceMinor: cycle ? statementEnd : balance,
    lastStatement: cycle?.lastStatement ?? today,
    entries: cycle ? own : [],
  });
  const from = cycle ? addDays(cycle.lastStatement, 1) : null;
  const current =
    from === null
      ? null
      : { from, to: today, totals: await cycleTotals(open, walletId, from, today) };
  return {
    wallet,
    details,
    cycle,
    figures,
    current,
    cards: await cardsForWallet(deps, open, walletId),
  };
}
