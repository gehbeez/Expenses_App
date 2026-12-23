// Gold holdings and investment wallets (EP-043 core, Batch 13 PR C; ADR-023, ADR-031, owner
// 2026-12-21). A trade moves cash only through its own ledger command, as a `HOLDING_BUY` or
// `HOLDING_SELL` movement: never income or expense, and no budget changes. Prices and tracking
// periods post nothing. Every figure is worked out on read (domain holdings.ts and
// investments.ts); nothing is stored, and no rate or price is ever inferred.
import {
  currencyInfo,
  type CurrencyCode,
  type DecimalRate,
  type GoldForm,
  type GoldPurity,
  type Holding,
  type HoldingPrice,
  type HoldingTrade,
  type IanaTimeZone,
  type LocalDate,
  type ExchangeRate,
  type Transfer,
  type Uuid,
  type Wallet,
  type WeightUnit,
} from '@expense-planner/contracts';
import {
  convertAtRate,
  enteredToGrams,
  holdingPosition,
  instantOf,
  investmentCosting,
  isOversold,
  isTrackedInvestment,
  localDateOf,
  normalizeFineness,
  normalizeWeight,
  priceFor,
  pureUnits,
  rateFor,
  tradeOrder,
  unitsToGrams,
  valueAtPrice,
  walletFlowsOf,
  type InvestmentPeriodFigures,
  type PositionLine,
  type WalletFlow,
} from '@expense-planner/domain';
import { HOLDING_ENTITIES } from './events.ts';
import type { AppDeps, OpenProfile } from './onboarding.ts';

export type HoldingIssue =
  | 'weight'
  | 'amount'
  | 'purity'
  | 'wallet'
  | 'walletInactive'
  /** Q4: a trade in another currency needs a rate or the converted amount, and only then. */
  | 'conversion'
  /** Section 6: on its date or a later one, more would be sold than held. */
  | 'oversold'
  | 'duplicate'
  /** Q3: a holding with live trades is not deleted; its trades are voided first. */
  | 'hasTrades'
  | 'date'
  /** Q5: only bank and other wallets are tracked as investments. */
  | 'walletType'
  | 'archived'
  | 'tracking'
  | 'notTracking'
  | 'tooSoon'
  | 'costCurrency'
  | 'conflict'
  | 'notFound'
  | 'upgradeRequired'
  | 'generic';

export class HoldingError extends Error {
  constructor(
    readonly issue: HoldingIssue,
    message: string,
  ) {
    super(message);
    this.name = 'HoldingError';
  }
}

const LEDGER_PROBLEMS: Record<string, HoldingIssue> = {
  oversold: 'oversold',
  duplicate: 'duplicate',
  hasTrades: 'hasTrades',
  conversion: 'conversion',
  currency: 'conversion',
  notFound: 'notFound',
};

/** What a screen shows for an error from a holding or investment use case. */
export function holdingIssueOf(error: unknown): HoldingIssue {
  if (error instanceof HoldingError) return error.issue;
  if (typeof error !== 'object' || error === null) return 'generic';
  const message = error instanceof Error ? error.message : '';
  if (message.startsWith('holding:')) {
    return LEDGER_PROBLEMS[message.slice('holding:'.length)] ?? 'generic';
  }
  if (message.startsWith('investment:')) {
    const rule = message.slice('investment:'.length);
    if (
      rule === 'walletType' ||
      rule === 'archived' ||
      rule === 'tracking' ||
      rule === 'notTracking' ||
      rule === 'tooSoon' ||
      rule === 'costCurrency'
    ) {
      return rule;
    }
  }
  if (/^wallet \S+ is (archived|deleted)/.test(message)) return 'walletInactive';
  const code = 'code' in error ? error.code : null;
  if (code === 'UPGRADE_REQUIRED') return 'upgradeRequired';
  if (code === 'VERSION_CONFLICT') return 'conflict';
  if (code === 'NOT_FOUND') return 'notFound';
  return 'generic';
}

async function run<T>(deps: AppDeps, write: () => Promise<T>): Promise<T> {
  try {
    const result = await write();
    deps.events.emit(HOLDING_ENTITIES);
    return result;
  } catch (error) {
    if (error instanceof HoldingError) throw error;
    throw new HoldingError(holdingIssueOf(error), String(error));
  }
}

const refuse = (issue: HoldingIssue): Promise<never> =>
  Promise.reject(new HoldingError(issue, `invalid ${issue}`));

/** A trade's dates are local dates; the instant is noon there, as assets do (EP-042). */
function whenOn(date: LocalDate, timeZone: IanaTimeZone) {
  const occurredAt = instantOf(`${date}T12:00`, timeZone);
  return { occurredAt, occurredTz: timeZone, occurredLocalDate: localDateOf(occurredAt, timeZone) };
}

function noteOf(text: string): string | null {
  const note = text.trim();
  return note === '' ? null : note;
}

const isAmount = (n: number, min: number) => Number.isSafeInteger(n) && n >= min;

// ---------------------------------------------------------------------------------------------
// Trades (owner, sections 6 and 8; Q3, Q4)
// ---------------------------------------------------------------------------------------------

/** A new holding: form, purity and cost currency are fixed at its first purchase (ADR-031). */
export interface NewGoldHolding {
  name: string;
  form: GoldForm;
  purity: GoldPurity;
  currency: CurrencyCode;
  note: string;
}

/**
 * Q4: a trade in a wallet of another currency than the holding's. The user confirms either the
 * rate (cost-currency units for one wallet-currency unit) or the converted amount; with only a
 * rate, the amount is worked out once, half away from zero, and stored. Never a current rate.
 */
export interface TradeConversionInput {
  rate: DecimalRate | null;
  rateDate: LocalDate;
  convertedMinor: number | null;
}

interface TradeInput {
  weight: string;
  unit: WeightUnit;
  walletId: Uuid;
  date: LocalDate;
  conversion: TradeConversionInput | null;
  note: string;
}

export interface GoldBuyInput extends TradeInput {
  /** The holding bought into, or null to create one with `newHolding`. */
  holding: Holding | null;
  newHolding: NewGoldHolding | null;
  priceMinor: number;
  makingChargesMinor: number;
  taxMinor: number;
  feesMinor: number;
}

export interface GoldSellInput extends TradeInput {
  holding: Holding;
  grossMinor: number;
  sellingCostsMinor: number;
}

function checkedConversion(
  wallet: Wallet,
  currency: CurrencyCode,
  amountMinor: number,
  input: TradeConversionInput | null,
  today: LocalDate,
): (TradeConversionInput & { convertedMinor: number }) | null | 'conversion' {
  if (wallet.currency === currency) return input === null ? null : 'conversion';
  if (input === null || input.rateDate > today) return 'conversion';
  if (input.convertedMinor !== null) {
    return isAmount(input.convertedMinor, 1)
      ? { ...input, convertedMinor: input.convertedMinor }
      : 'conversion';
  }
  if (input.rate === null) return 'conversion';
  const converted = convertAtRate(amountMinor, input.rate, {
    source: currencyInfo(wallet.currency).exponent,
    destination: currencyInfo(currency).exponent,
  });
  return converted >= 1 ? { ...input, convertedMinor: converted } : 'conversion';
}

function checkedWeight(input: TradeInput): { grams: string; entered: string } | null {
  const entered = normalizeWeight(input.weight);
  const grams = entered === null ? null : enteredToGrams(entered, input.unit);
  return entered === null || grams === null ? null : { grams, entered };
}

function newHoldingOf(input: NewGoldHolding): NewGoldHolding | null {
  const purity: GoldPurity | null =
    input.purity.kind === 'karat'
      ? Number.isInteger(input.purity.karat) && input.purity.karat >= 1 && input.purity.karat <= 24
        ? input.purity
        : null
      : ((f) => (f === null ? null : { kind: 'fineness' as const, fineness: f }))(
          normalizeFineness(input.purity.fineness),
        );
  return purity === null ? null : { ...input, purity };
}

/**
 * Buys gold (F5): one `HOLDING_BUY` of price, making charges, tax and fees together, counted once
 * in the cost. The ids come from the form, so a retry with the same key posts nothing more
 * (EP-115). Creates the holding on its first purchase.
 */
export async function buyGold(
  deps: AppDeps,
  { session, profile }: OpenProfile,
  ids: { holdingId: Uuid; tradeId: Uuid; movementId: Uuid },
  input: GoldBuyInput,
  idempotencyKey: Uuid,
): Promise<HoldingTrade> {
  const today = localDateOf(deps.clock.now(), profile.timeZone);
  if (input.date > today) return refuse('date');
  const weight = checkedWeight(input);
  if (weight === null) return refuse('weight');
  const fresh = input.holding === null ? input.newHolding && newHoldingOf(input.newHolding) : null;
  if (input.holding === null && fresh === null) return refuse('purity');
  const currency = input.holding?.currency ?? fresh!.currency;
  const amounts = [input.makingChargesMinor, input.taxMinor, input.feesMinor];
  if (!isAmount(input.priceMinor, 1) || amounts.some((a) => !isAmount(a, 0))) {
    return refuse('amount');
  }
  const total = input.priceMinor + amounts.reduce((t, a) => t + a, 0);
  if (!Number.isSafeInteger(total)) return refuse('amount');
  const wallet = await session.wallets.get(input.walletId);
  if (!wallet || wallet.deletedAt !== null) return refuse('wallet');
  if (wallet.archivedAt !== null) return refuse('walletInactive');
  const conversion = checkedConversion(wallet, currency, total, input.conversion, today);
  if (conversion === 'conversion') return refuse('conversion');
  return run(deps, () =>
    session.holdings.buy(
      {
        holdingId: input.holding?.id ?? ids.holdingId,
        tradeId: ids.tradeId,
        grams: weight.grams,
        enteredWeight: weight.entered,
        enteredUnit: input.unit,
        cash: { walletId: wallet.id, movementId: ids.movementId, amountMinor: total },
        conversion,
        note: noteOf(input.note),
        holding:
          fresh === null
            ? null
            : {
                name: fresh.name.trim() === '' ? null : fresh.name.trim(),
                form: fresh.form,
                purity: fresh.purity,
                currency: fresh.currency,
                note: noteOf(fresh.note),
              },
        purchase: {
          priceMinor: input.priceMinor,
          makingChargesMinor: input.makingChargesMinor,
          taxMinor: input.taxMinor,
          feesMinor: input.feesMinor,
        },
        ...whenOn(input.date, profile.timeZone),
      },
      idempotencyKey,
    ),
  );
}

/** Sells gold (F5): one `HOLDING_SELL` of gross proceeds less selling costs, never income. */
export async function sellGold(
  deps: AppDeps,
  { session, profile }: OpenProfile,
  ids: { tradeId: Uuid; movementId: Uuid },
  input: GoldSellInput,
  idempotencyKey: Uuid,
): Promise<HoldingTrade> {
  const today = localDateOf(deps.clock.now(), profile.timeZone);
  if (input.date > today) return refuse('date');
  const weight = checkedWeight(input);
  if (weight === null) return refuse('weight');
  if (!isAmount(input.grossMinor, 1) || !isAmount(input.sellingCostsMinor, 0)) {
    return refuse('amount');
  }
  const net = input.grossMinor - input.sellingCostsMinor;
  if (net < 1) return refuse('amount');
  const wallet = await session.wallets.get(input.walletId);
  if (!wallet || wallet.deletedAt !== null) return refuse('wallet');
  if (wallet.archivedAt !== null) return refuse('walletInactive');
  const conversion = checkedConversion(
    wallet,
    input.holding.currency,
    net,
    input.conversion,
    today,
  );
  if (conversion === 'conversion') return refuse('conversion');
  return run(deps, () =>
    session.holdings.sell(
      {
        holdingId: input.holding.id,
        tradeId: ids.tradeId,
        grams: weight.grams,
        enteredWeight: weight.entered,
        enteredUnit: input.unit,
        cash: { walletId: wallet.id, movementId: ids.movementId, amountMinor: net },
        conversion,
        note: noteOf(input.note),
        sale: { grossMinor: input.grossMinor, sellingCostsMinor: input.sellingCostsMinor },
        ...whenOn(input.date, profile.timeZone),
      },
      idempotencyKey,
    ),
  );
}

/**
 * Q3: a correction voids the trade with its cash and keeps it, marked voided; it is entered again
 * as a new trade. Refused when a later sale would then be above what was held.
 */
export function voidGoldTrade(
  deps: AppDeps,
  { session }: OpenProfile,
  trade: HoldingTrade,
  idempotencyKey: Uuid,
): Promise<HoldingTrade> {
  return run(deps, () => session.holdings.voidTrade(trade, idempotencyKey));
}

export function annotateHolding(
  deps: AppDeps,
  { session }: OpenProfile,
  holding: Holding,
  input: { name: string; note: string },
  idempotencyKey: Uuid,
): Promise<Holding> {
  const name = input.name.trim();
  return run(deps, () =>
    session.holdings.annotate(
      { holdingId: holding.id, name: name === '' ? null : name, note: noteOf(input.note) },
      holding.version,
      idempotencyKey,
    ),
  );
}

/** Q3: only a holding with no live trade; it is kept, marked deleted, never removed. */
export function deleteHolding(
  deps: AppDeps,
  { session }: OpenProfile,
  holding: Holding,
  idempotencyKey: Uuid,
): Promise<Holding> {
  return run(deps, () => session.holdings.delete(holding.id, holding.version, idempotencyKey));
}

// ---------------------------------------------------------------------------------------------
// Prices (owner, section 7)
// ---------------------------------------------------------------------------------------------

export interface GoldPriceInput {
  form: GoldForm;
  purity: GoldPurity;
  unit: WeightUnit;
  currency: CurrencyCode;
  priceMinor: number;
  date: LocalDate;
  note: string;
}

/** Adds a manual price; the id comes from the form, so a retried add adds one. Posts nothing. */
export async function addGoldPrice(
  deps: AppDeps,
  { session, profile }: OpenProfile,
  id: Uuid,
  input: GoldPriceInput,
): Promise<HoldingPrice> {
  if (input.date > localDateOf(deps.clock.now(), profile.timeZone)) return refuse('date');
  if (!isAmount(input.priceMinor, 1)) return refuse('amount');
  const fresh = newHoldingOf({ ...input, name: '', note: '' });
  if (fresh === null) return refuse('purity');
  return run(deps, () =>
    session.holdings.addPrice(id, { ...input, purity: fresh.purity, note: noteOf(input.note) }),
  );
}

export function deleteGoldPrice(
  deps: AppDeps,
  { session }: OpenProfile,
  price: HoldingPrice,
): Promise<void> {
  return run(deps, () => session.holdings.deletePrice(price.id, price.version));
}

// ---------------------------------------------------------------------------------------------
// Holding figures (sections 6 and 7)
// ---------------------------------------------------------------------------------------------

export interface HoldingFigures {
  holding: Holding;
  /** Gross weight and pure content held, in grams. */
  grams: string;
  pureGrams: string;
  /** Held at zero weight after a sale (Q3); shown, never stored. */
  sold: boolean;
  /** Cost of what is held, in the holding's currency; 0 once sold out. */
  remainingCostMinor: number;
  /** Cost per gram held, half away from zero; null at zero weight. */
  averageCostPerGramMinor: number | null;
  realizedGainMinor: number;
  /** The latest matching price on or before the date, or null: no value without one. */
  price: HoldingPrice | null;
  valueMinor: number | null;
  unrealizedGainMinor: number | null;
  /** Live trades, in trade order, with the position after each. */
  lines: PositionLine<HoldingTrade>[];
  /** Voided trades, kept for the audit trail (Q3). */
  voided: HoldingTrade[];
  /**
   * The stored trades sell more than is held at some point: only possible when two devices sold
   * offline at once; the server refuses the second, so it waits for review. Figures are withheld.
   */
  oversold: boolean;
}

export function holdingFigures(
  holding: Holding,
  trades: readonly HoldingTrade[],
  prices: readonly HoldingPrice[],
  onDate: LocalDate,
): HoldingFigures {
  const own = trades.filter((t) => t.holdingId === holding.id);
  const voided = own.filter((t) => t.status === 'void').sort(tradeOrder);
  const position = holdingPosition(own);
  const price = priceFor(holding, prices, onDate);
  if (isOversold(position)) {
    return {
      holding,
      grams: '0',
      pureGrams: '0',
      sold: false,
      remainingCostMinor: 0,
      averageCostPerGramMinor: null,
      realizedGainMinor: 0,
      price,
      valueMinor: null,
      unrealizedGainMinor: null,
      lines: [],
      voided,
      oversold: true,
    };
  }
  const held = position.heldUnits;
  const value =
    price === null || held === 0n ? (held === 0n ? 0 : null) : valueAtPrice(held, price);
  return {
    holding,
    grams: unitsToGrams(held),
    pureGrams: unitsToGrams(pureUnits(held, holding.purity)),
    sold: held === 0n && position.lines.length > 0,
    remainingCostMinor: position.remainingCostMinor,
    averageCostPerGramMinor:
      held === 0n
        ? null
        : Number((BigInt(position.remainingCostMinor) * 10_000_000n * 2n + held) / (2n * held)),
    realizedGainMinor: position.realizedGainMinor,
    price,
    valueMinor: held === 0n ? 0 : value,
    unrealizedGainMinor:
      held === 0n ? 0 : value === null ? null : value - position.remainingCostMinor,
    lines: position.lines,
    voided,
    oversold: false,
  };
}

export interface HoldingsView {
  holdings: HoldingFigures[];
  /** Per cost currency: remaining cost, value of priced holdings and their unrealized gain. */
  totals: {
    currency: CurrencyCode;
    remainingCostMinor: number;
    valueMinor: number;
    unrealizedGainMinor: number;
    realizedGainMinor: number;
    /** Holdings left out of value and unrealized gain for want of a price. */
    unpriced: number;
  }[];
}

/** S34's holdings: live holdings, sold-out ones included, valued as of a date. */
export async function holdingsView(open: OpenProfile, onDate: LocalDate): Promise<HoldingsView> {
  const [holdings, trades, prices] = await Promise.all([
    open.session.holdings.list(),
    open.session.holdings.listTrades(),
    open.session.holdings.listPrices(),
  ]);
  const live = holdings.filter((h) => h.deletedAt === null && h.status !== 'void');
  const figures = live.map((h) => holdingFigures(h, trades, prices, onDate));
  const totals = new Map<CurrencyCode, HoldingsView['totals'][number]>();
  for (const f of figures) {
    if (f.oversold) continue;
    const t = totals.get(f.holding.currency) ?? {
      currency: f.holding.currency,
      remainingCostMinor: 0,
      valueMinor: 0,
      unrealizedGainMinor: 0,
      realizedGainMinor: 0,
      unpriced: 0,
    };
    t.realizedGainMinor += f.realizedGainMinor;
    if (f.valueMinor === null) {
      t.unpriced += 1;
    } else {
      t.remainingCostMinor += f.remainingCostMinor;
      t.valueMinor += f.valueMinor;
      t.unrealizedGainMinor += f.unrealizedGainMinor ?? 0;
    }
    totals.set(f.holding.currency, t);
  }
  return { holdings: figures, totals: [...totals.values()] };
}

// ---------------------------------------------------------------------------------------------
// Investment wallets (Q1, Q2, Q5)
// ---------------------------------------------------------------------------------------------

/**
 * Starts tracking a bank or other wallet as an investment (Q5), from now. The cost currency is the
 * profile's base currency, fixed for the period (ADR-031); a wallet already in it cannot be
 * tracked. The opening balance's cost is known (an amount, an explicit 0 included) or unknown
 * (null). Posts nothing and changes no balance; the wallet leaves Available cash.
 */
export async function startInvestmentTracking(
  deps: AppDeps,
  open: OpenProfile,
  wallet: Wallet,
  input: { periodId: Uuid; openingCostMinor: number | null },
): Promise<Wallet> {
  const profile = (await open.session.profiles.get()) ?? open.profile;
  if (profile.baseCurrency === wallet.currency) return refuse('costCurrency');
  if (input.openingCostMinor !== null && !isAmount(input.openingCostMinor, 0)) {
    return refuse('amount');
  }
  return run(deps, () =>
    open.session.wallets.startInvestment(
      wallet.id,
      {
        id: input.periodId,
        costCurrency: profile.baseCurrency,
        openingCostMinor: input.openingCostMinor,
      },
      wallet.version,
    ),
  );
}

/** Q2: ends tracking; history, cost and gains of the period are kept. Posts nothing. */
export function endInvestmentTracking(
  deps: AppDeps,
  { session }: OpenProfile,
  wallet: Wallet,
): Promise<Wallet> {
  return run(deps, () => session.wallets.endInvestment(wallet.id, wallet.version));
}

export function setInvestmentOpeningCost(
  deps: AppDeps,
  { session }: OpenProfile,
  wallet: Wallet,
  openingCostMinor: number | null,
): Promise<Wallet> {
  if (openingCostMinor !== null && !isAmount(openingCostMinor, 0)) return refuse('amount');
  return run(deps, () =>
    session.wallets.setInvestmentOpeningCost(wallet.id, openingCostMinor, wallet.version),
  );
}

export interface InvestmentWalletFigures {
  wallet: Wallet;
  tracking: boolean;
  periods: InvestmentPeriodFigures[];
  /**
   * The open period's value in its cost currency at the user's rate (ADR-038), and its unrealized
   * gain on the known-cost part only. Null without a rate: never inferred.
   */
  rate: { rate: DecimalRate; setOn: LocalDate } | null;
  costedValueMinor: number | null;
  unrealizedGainMinor: number | null;
}

async function allPages<T>(
  read: (after: string | null) => Promise<{ items: T[]; next: string | null }>,
): Promise<T[]> {
  const out: T[] = [];
  let after: string | null = null;
  do {
    const page = await read(after);
    out.push(...page.items);
    after = page.next;
  } while (after !== null);
  return out;
}

/** What the investment wallet costing reads: the tracked wallets, the wallets they trade with,
 * their live flows and transfers, and the user's rates. Shared by S34 and S24's history. */
export interface InvestmentWalletInputs {
  tracked: Wallet[];
  wallets: Wallet[];
  flows: WalletFlow[];
  transfers: Transfer[];
  rates: ExchangeRate[];
}

export async function investmentWalletInputs(open: OpenProfile): Promise<InvestmentWalletInputs> {
  const { session } = open;
  const wallets = await session.wallets.list({ includeArchived: true });
  const tracked = wallets.filter((w) => (w.investmentPeriods ?? []).length > 0);
  if (tracked.length === 0) return { tracked, wallets: [], flows: [], transfers: [], rates: [] };
  const [rates, transfers] = await Promise.all([
    session.rates.list(),
    allPages((after) => session.transactions.listTransfersByOccurred({ after, limit: 500 })),
  ]);
  const trackedIds = new Set(tracked.map((w) => w.id));
  const involved = new Set(trackedIds);
  const live: Transfer[] = transfers.filter(
    (t) =>
      t.status === 'posted' &&
      (trackedIds.has(t.sourceWalletId) || trackedIds.has(t.destinationWalletId)),
  );
  for (const t of live) {
    involved.add(t.sourceWalletId);
    involved.add(t.destinationWalletId);
  }
  const entries = (
    await Promise.all([...trackedIds].map((id) => session.wallets.entries(id)))
  ).flat();
  return {
    tracked,
    wallets: wallets.filter((w) => involved.has(w.id)),
    flows: walletFlowsOf(entries, trackedIds),
    transfers: live,
    rates,
  };
}

/** S34's investment wallets: each tracked period's costing (ADR-031), worked out on read. */
export async function investmentWalletsView(open: OpenProfile): Promise<InvestmentWalletFigures[]> {
  const { tracked, wallets, flows, transfers, rates } = await investmentWalletInputs(open);
  if (tracked.length === 0) return [];
  const costing = investmentCosting({ wallets, flows, transfers });
  return tracked.map((wallet) => {
    const periods = costing.get(wallet.id) ?? [];
    const open = periods.find((p) => p.endedAt === null) ?? null;
    const pair = open === null ? null : rateFor(rates, wallet.currency, open.costCurrency);
    const costedValue =
      open === null || pair === null
        ? null
        : convertAtRate(open.costedMinor, pair.rate, {
            source: currencyInfo(wallet.currency).exponent,
            destination: currencyInfo(open.costCurrency).exponent,
          });
    return {
      wallet,
      tracking: isTrackedInvestment(wallet),
      periods,
      rate: pair === null ? null : { rate: pair.rate, setOn: pair.setOn },
      costedValueMinor: costedValue,
      unrealizedGainMinor:
        costedValue === null || open === null ? null : costedValue - open.costMinor,
    };
  });
}
