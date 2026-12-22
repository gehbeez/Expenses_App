// EP-043 PR D (Batch 13; ADR-023, ADR-031, owner 2026-12-22): what S34 Investments, the gold
// holding detail, the buy and sell forms and the S07 investment section read, for web and Android.
// Every write goes through a PR C use case (holdings.ts); this file adds no financial rule.
// Valuation status (Q2) is display only: it never changes a figure, a stored price or a balance.
// A missing price, a missing rate or an unknown cost is never read as zero.
import {
  currencyInfo,
  DecimalRateSchema,
  type CurrencyCode,
  type DecimalRate,
  type GoldForm,
  type GoldPurity,
  type Holding,
  type HoldingPrice,
  type HoldingTrade,
  type IanaTimeZone,
  type LocalDate,
  type Uuid,
  type Wallet,
  type WeightUnit,
} from '@expense-planner/contracts';
import {
  convertAtRate,
  dayNumber,
  deriveTransferRate,
  enteredToGrams,
  holdingPosition,
  instantOf,
  isOversold,
  localDateOf,
  normalizeFineness,
  normalizeWeight,
  samePurity,
  unitsToGrams,
} from '@expense-planner/domain';
import {
  buyGold,
  holdingFigures,
  holdingsView,
  investmentWalletsView,
  sellGold,
  type GoldBuyInput,
  type GoldSellInput,
  type HoldingFigures,
  type InvestmentWalletFigures,
} from './holdings.ts';
import type { AppDeps, OpenProfile } from './onboarding.ts';
import { amountText, parsePositiveAmount } from './transactions.ts';

// ---------------------------------------------------------------------------------------------
// Valuation status (Q2, owner 2026-12-22)
// ---------------------------------------------------------------------------------------------

/**
 * How old the recorded price or rate a value uses is. 0 to 7 days: recent; 8 to 30: estimated;
 * over 30: outdated. Without a price or rate there is no value: unavailable. Display only.
 */
export type ValuationStatus =
  | { kind: 'recent' | 'estimate' | 'outdated'; date: LocalDate; ageDays: number }
  | { kind: 'unavailable' };

export function valuationStatus(date: LocalDate | null, today: LocalDate): ValuationStatus {
  if (date === null) return { kind: 'unavailable' };
  const ageDays = Math.max(0, dayNumber(today) - dayNumber(date));
  return {
    kind: ageDays <= 7 ? 'recent' : ageDays <= 30 ? 'estimate' : 'outdated',
    date,
    ageDays,
  };
}

// ---------------------------------------------------------------------------------------------
// S34 overview
// ---------------------------------------------------------------------------------------------

export interface HoldingRow extends HoldingFigures {
  status: ValuationStatus;
}

/**
 * Gold totals for one cost currency. Remaining cost and realized gains cover every holding (cost
 * is always known for gold: it is what the trades paid). Value and unrealized gain cover only the
 * holdings valued with a price, so `valued` of `count` says how complete they are.
 */
export interface HoldingTotals {
  currency: CurrencyCode;
  /** Holdings with something held, and of those the ones valued with a price. */
  count: number;
  valued: number;
  remainingCostMinor: number;
  /** Remaining cost of the valued holdings only, the base of their unrealized gain. */
  valuedCostMinor: number;
  valueMinor: number;
  unrealizedGainMinor: number;
  realizedGainMinor: number;
  /** A holding waits for review (two devices sold at once); its figures are left out. */
  withheld: number;
}

export interface InvestmentWalletRow extends InvestmentWalletFigures {
  /** The open tracking period, or the last one once tracking ended. */
  period: InvestmentWalletFigures['periods'][number] | null;
  /** The ADR-038 rate's age (Q2); unavailable without a rate. */
  status: ValuationStatus;
  /** Cost per one wallet-currency unit of the costed quantity; null with nothing costed. */
  averageRate: DecimalRate | null;
}

/**
 * Investment wallet totals for one cost currency, over open periods. Cost covers the costed part;
 * `uncosted` counts wallets holding money of unknown cost, which no total treats as zero. Value
 * and unrealized gain cover only wallets with a rate (`valued` of `count`).
 */
export interface InvestmentWalletTotals {
  costCurrency: CurrencyCode;
  count: number;
  valued: number;
  costMinor: number;
  valuedCostMinor: number;
  valueMinor: number;
  unrealizedGainMinor: number;
  /** Realized gains of every period, ended ones included. */
  realizedGainMinor: number;
  uncosted: number;
  incompleteGains: boolean;
}

export interface InvestmentsOverview {
  today: LocalDate;
  /** Holdings with something held, then sold-out ones apart. */
  holdings: HoldingRow[];
  sold: HoldingRow[];
  holdingTotals: HoldingTotals[];
  wallets: InvestmentWalletRow[];
  walletTotals: InvestmentWalletTotals[];
}

const exponentOf = (currency: CurrencyCode) => currencyInfo(currency).exponent;

function averageRateOf(row: InvestmentWalletFigures['periods'][number], currency: CurrencyCode) {
  if (row.costedMinor <= 0 || row.costMinor <= 0) return null;
  try {
    return deriveTransferRate(
      { currency, amountMinor: row.costedMinor },
      { currency: row.costCurrency, amountMinor: row.costMinor },
      { source: exponentOf(currency), destination: exponentOf(row.costCurrency) },
    );
  } catch {
    return null;
  }
}

export function investmentWalletRow(
  figures: InvestmentWalletFigures,
  today: LocalDate,
): InvestmentWalletRow {
  const open = figures.periods.find((p) => p.endedAt === null) ?? null;
  const period = open ?? figures.periods[figures.periods.length - 1] ?? null;
  return {
    ...figures,
    period,
    status: valuationStatus(figures.rate?.setOn ?? null, today),
    averageRate: period === null ? null : averageRateOf(period, figures.wallet.currency),
  };
}

/** S34: gold holdings and investment wallets, with totals per currency (ADR-031). */
export async function investmentsOverview(
  deps: AppDeps,
  open: OpenProfile,
): Promise<InvestmentsOverview> {
  const today = localDateOf(deps.clock.now(), open.profile.timeZone);
  const [gold, walletFigures] = await Promise.all([
    holdingsView(open, today),
    investmentWalletsView(open),
  ]);
  const rows = gold.holdings.map((f): HoldingRow => ({
    ...f,
    status: valuationStatus(f.price?.date ?? null, today),
  }));
  const holdingTotals = new Map<CurrencyCode, HoldingTotals>();
  for (const row of rows) {
    const t = holdingTotals.get(row.holding.currency) ?? {
      currency: row.holding.currency,
      count: 0,
      valued: 0,
      remainingCostMinor: 0,
      valuedCostMinor: 0,
      valueMinor: 0,
      unrealizedGainMinor: 0,
      realizedGainMinor: 0,
      withheld: 0,
    };
    holdingTotals.set(row.holding.currency, t);
    if (row.oversold) {
      t.withheld += 1;
      continue;
    }
    t.realizedGainMinor += row.realizedGainMinor;
    if (row.sold) continue;
    t.count += 1;
    t.remainingCostMinor += row.remainingCostMinor;
    if (row.valueMinor !== null && row.unrealizedGainMinor !== null) {
      t.valued += 1;
      t.valuedCostMinor += row.remainingCostMinor;
      t.valueMinor += row.valueMinor;
      t.unrealizedGainMinor += row.unrealizedGainMinor;
    }
  }
  const wallets = walletFigures.map((f) => investmentWalletRow(f, today));
  const walletTotals = new Map<CurrencyCode, InvestmentWalletTotals>();
  for (const row of wallets) {
    for (const period of row.periods) {
      const t = walletTotals.get(period.costCurrency) ?? {
        costCurrency: period.costCurrency,
        count: 0,
        valued: 0,
        costMinor: 0,
        valuedCostMinor: 0,
        valueMinor: 0,
        unrealizedGainMinor: 0,
        realizedGainMinor: 0,
        uncosted: 0,
        incompleteGains: false,
      };
      walletTotals.set(period.costCurrency, t);
      t.realizedGainMinor += period.realizedGainMinor;
      t.incompleteGains ||= period.incompleteGains;
      if (period.endedAt !== null) continue;
      t.count += 1;
      t.costMinor += period.costMinor;
      if (period.uncostedMinor > 0) t.uncosted += 1;
      if (row.costedValueMinor !== null && row.unrealizedGainMinor !== null) {
        t.valued += 1;
        t.valuedCostMinor += period.costMinor;
        t.valueMinor += row.costedValueMinor;
        t.unrealizedGainMinor += row.unrealizedGainMinor;
      }
    }
  }
  return {
    today,
    holdings: rows.filter((r) => !r.sold),
    sold: rows.filter((r) => r.sold),
    holdingTotals: [...holdingTotals.values()],
    wallets,
    walletTotals: [...walletTotals.values()],
  };
}

/** S07's investment section: the wallet's tracking periods and figures, or null if never tracked. */
export async function investmentWalletDetail(
  deps: AppDeps,
  open: OpenProfile,
  walletId: Uuid,
): Promise<InvestmentWalletRow | null> {
  const today = localDateOf(deps.clock.now(), open.profile.timeZone);
  const figures = (await investmentWalletsView(open)).find((f) => f.wallet.id === walletId);
  return figures ? investmentWalletRow(figures, today) : null;
}

// ---------------------------------------------------------------------------------------------
// Holding detail
// ---------------------------------------------------------------------------------------------

export interface HoldingDetail {
  today: LocalDate;
  figures: HoldingFigures;
  status: ValuationStatus;
  /** Prices of the holding's own form, purity and currency, newest first (no substitution). */
  prices: HoldingPrice[];
  /** Wallets the trades used, by id, for their rows (deleted ones included). */
  wallets: Record<Uuid, Wallet>;
}

/** One holding; null when the address names none of this profile, or a deleted one. */
export async function holdingDetail(
  deps: AppDeps,
  open: OpenProfile,
  holdingId: Uuid,
): Promise<HoldingDetail | null> {
  const { session, profile } = open;
  const holding = await session.holdings.get(holdingId);
  if (!holding || holding.deletedAt !== null || holding.status === 'void') return null;
  const today = localDateOf(deps.clock.now(), profile.timeZone);
  const [trades, prices, wallets] = await Promise.all([
    session.holdings.listTrades(),
    session.holdings.listPrices(),
    session.wallets.list({ includeArchived: true }),
  ]);
  const figures = holdingFigures(holding, trades, prices, today);
  return {
    today,
    figures,
    status: valuationStatus(figures.price?.date ?? null, today),
    prices: prices
      .filter(
        (p) =>
          p.deletedAt === null &&
          p.form === holding.form &&
          p.currency === holding.currency &&
          samePurity(p.purity, holding.purity),
      )
      .sort((a, b) => (a.date !== b.date ? (a.date < b.date ? 1 : -1) : a.id < b.id ? 1 : -1)),
    wallets: Object.fromEntries(wallets.map((w) => [w.id, w])),
  };
}

// ---------------------------------------------------------------------------------------------
// Buy and sell forms
// ---------------------------------------------------------------------------------------------

export type TradeSide = 'buy' | 'sell';

export interface TradeForm {
  /** A new holding's name, form and purity (buy without a holding only). */
  name: string;
  form: GoldForm;
  purityKind: 'karat' | 'fineness';
  karat: string;
  fineness: string;
  currency: CurrencyCode;
  weight: string;
  unit: WeightUnit;
  walletId: string;
  date: LocalDate;
  price: string;
  makingCharges: string;
  tax: string;
  fees: string;
  gross: string;
  sellingCosts: string;
  /** Q4: another currency needs the rate or the converted amount, as the user confirms it. */
  conversionMode: 'rate' | 'amount';
  rate: string;
  rateDate: LocalDate;
  converted: string;
  note: string;
}

export type TradeField =
  | 'purity'
  | 'weight'
  | 'wallet'
  | 'date'
  | 'price'
  | 'makingCharges'
  | 'tax'
  | 'fees'
  | 'gross'
  | 'sellingCosts'
  | 'rate'
  | 'rateDate'
  | 'converted'
  | 'oversold';

export interface TradeEditor {
  side: TradeSide;
  /** The holding traded, or null for a first purchase, which creates one. */
  holding: Holding | null;
  /** The holding's live trades, for the sale preview and the oversold check. */
  trades: HoldingTrade[];
  /** Ids and key made once per opening of the form, so a retry posts nothing more (EP-115). */
  ids: { holdingId: Uuid; tradeId: Uuid; movementId: Uuid; key: Uuid };
  today: LocalDate;
  timeZone: IanaTimeZone;
  baseCurrency: CurrencyCode;
  currencies: CurrencyCode[];
  /** Active wallets. */
  wallets: Wallet[];
  /** What the holding holds today, in grams. */
  heldGrams: string;
  form: TradeForm;
}

export class TradeEditorNotFound extends Error {
  constructor() {
    super('holding not found');
    this.name = 'TradeEditorNotFound';
  }
}

export async function openTradeEditor(
  deps: AppDeps,
  open: OpenProfile,
  request: { side: TradeSide; holdingId: Uuid | null },
): Promise<TradeEditor> {
  const { session, profile } = open;
  const holding = request.holdingId === null ? null : await session.holdings.get(request.holdingId);
  if (
    (request.holdingId !== null &&
      (!holding || holding.deletedAt !== null || holding.status === 'void')) ||
    (request.side === 'sell' && holding === null)
  ) {
    throw new TradeEditorNotFound();
  }
  const [allTrades, allWallets] = await Promise.all([
    holding ? session.holdings.listTrades() : Promise.resolve([]),
    session.wallets.list({ includeArchived: false }),
  ]);
  const trades = allTrades.filter((t) => t.holdingId === holding?.id);
  const wallets = allWallets.filter((w) => w.deletedAt === null && w.archivedAt === null);
  const position = holdingPosition(trades);
  const heldGrams = isOversold(position) ? '0' : unitsToGrams(position.heldUnits);
  const today = localDateOf(deps.clock.now(), profile.timeZone);
  const currency = holding?.currency ?? profile.baseCurrency;
  const wallet = wallets.find((w) => w.currency === currency) ?? wallets[0];
  return {
    side: request.side,
    holding,
    trades,
    ids: {
      holdingId: holding?.id ?? deps.ids.newId(),
      tradeId: deps.ids.newId(),
      movementId: deps.ids.newId(),
      key: deps.ids.newId(),
    },
    today,
    timeZone: profile.timeZone,
    baseCurrency: profile.baseCurrency,
    currencies: [...new Set([profile.baseCurrency, ...allWallets.map((w) => w.currency)])],
    wallets,
    heldGrams,
    form: {
      name: '',
      form: holding?.form ?? 'bar',
      purityKind: holding?.purity.kind ?? 'karat',
      karat: holding?.purity.kind === 'karat' ? String(holding.purity.karat) : '24',
      fineness: holding?.purity.kind === 'fineness' ? holding.purity.fineness : '',
      currency,
      weight: '',
      unit: 'g',
      walletId: wallet?.id ?? '',
      date: today,
      price: '',
      makingCharges: '',
      tax: '',
      fees: '',
      gross: '',
      sellingCosts: '',
      conversionMode: 'rate',
      rate: '',
      rateDate: today,
      converted: '',
      note: '',
    },
  };
}

/** The cost currency of the form: the holding's, or a new holding's chosen currency. */
export const tradeCurrency = (editor: TradeEditor, form: TradeForm): CurrencyCode =>
  editor.holding?.currency ?? form.currency;

export const tradeWallet = (editor: TradeEditor, form: TradeForm): Wallet | null =>
  editor.wallets.find((w) => w.id === form.walletId) ?? null;

/** Whether the chosen wallet is in another currency than the holding (Q4). */
export function tradeNeedsConversion(editor: TradeEditor, form: TradeForm): boolean {
  const wallet = tradeWallet(editor, form);
  return wallet !== null && wallet.currency !== tradeCurrency(editor, form);
}

/** An optional amount: empty is 0; otherwise a non-negative amount, or null when invalid. */
function parseOptional(text: string, currency: CurrencyCode): number | null {
  const trimmed = text.trim();
  if (trimmed === '' || /^0+([.,]0+)?$/.test(trimmed)) return 0;
  return parsePositiveAmount(trimmed, currency);
}

function purityOf(form: TradeForm): GoldPurity | null {
  if (form.purityKind === 'karat') {
    const karat = Number(form.karat.trim());
    return Number.isInteger(karat) && karat >= 1 && karat <= 24 ? { kind: 'karat', karat } : null;
  }
  const fineness = normalizeFineness(form.fineness.trim());
  return fineness === null ? null : { kind: 'fineness', fineness };
}

export interface TradePreview {
  /** The wallet's cash: the purchase total, or the net proceeds; null while incomplete. */
  cashMinor: number | null;
  /** The same amount in the holding's currency, after the confirmed conversion. */
  costMinor: number | null;
  /** Sale only: cost removed at the average and the realized gain (ADR-031). */
  costRemovedMinor: number | null;
  realizedGainMinor: number | null;
  /** Sale only: what would be held after it, in grams. */
  heldAfterGrams: string | null;
}

interface Checked {
  problem: TradeField | null;
  input: GoldBuyInput | GoldSellInput | null;
  preview: TradePreview;
}

function checkTrade(editor: TradeEditor, form: TradeForm): Checked {
  const empty: TradePreview = {
    cashMinor: null,
    costMinor: null,
    costRemovedMinor: null,
    realizedGainMinor: null,
    heldAfterGrams: null,
  };
  const fail = (problem: TradeField, preview = empty): Checked => ({
    problem,
    input: null,
    preview,
  });
  const currency = tradeCurrency(editor, form);
  const purity = editor.holding?.purity ?? purityOf(form);
  if (purity === null) return fail('purity');
  const entered = normalizeWeight(form.weight.trim());
  const grams = entered === null ? null : enteredToGrams(entered, form.unit);
  if (grams === null) return fail('weight');
  const wallet = tradeWallet(editor, form);
  if (wallet === null) return fail('wallet');
  if (form.date === '' || form.date > editor.today) return fail('date');
  const walletCurrency = wallet.currency;
  let cash: number;
  let purchase: Pick<
    GoldBuyInput,
    'priceMinor' | 'makingChargesMinor' | 'taxMinor' | 'feesMinor'
  > | null = null;
  let sale: Pick<GoldSellInput, 'grossMinor' | 'sellingCostsMinor'> | null = null;
  if (editor.side === 'buy') {
    const price = parsePositiveAmount(form.price, walletCurrency);
    if (price === null) return fail('price');
    const making = parseOptional(form.makingCharges, walletCurrency);
    if (making === null) return fail('makingCharges');
    const tax = parseOptional(form.tax, walletCurrency);
    if (tax === null) return fail('tax');
    const fees = parseOptional(form.fees, walletCurrency);
    if (fees === null) return fail('fees');
    cash = price + making + tax + fees;
    purchase = { priceMinor: price, makingChargesMinor: making, taxMinor: tax, feesMinor: fees };
  } else {
    const gross = parsePositiveAmount(form.gross, walletCurrency);
    if (gross === null) return fail('gross');
    const costs = parseOptional(form.sellingCosts, walletCurrency);
    if (costs === null || costs >= gross) return fail('sellingCosts');
    cash = gross - costs;
    sale = { grossMinor: gross, sellingCostsMinor: costs };
  }
  if (!Number.isSafeInteger(cash)) return fail(editor.side === 'buy' ? 'price' : 'gross');
  const preview: TradePreview = { ...empty, cashMinor: cash };
  let conversion: GoldBuyInput['conversion'] = null;
  let cost = cash;
  if (walletCurrency !== currency) {
    if (form.rateDate === '' || form.rateDate > editor.today) return fail('rateDate', preview);
    if (form.conversionMode === 'amount') {
      const converted = parsePositiveAmount(form.converted, currency);
      if (converted === null) return fail('converted', preview);
      conversion = { rate: null, rateDate: form.rateDate, convertedMinor: converted };
      cost = converted;
    } else {
      const parsed = DecimalRateSchema.safeParse(form.rate.trim());
      if (!parsed.success) return fail('rate', preview);
      cost = convertAtRate(cash, parsed.data, {
        source: exponentOf(walletCurrency),
        destination: exponentOf(currency),
      });
      if (cost < 1) return fail('rate', preview);
      conversion = { rate: parsed.data, rateDate: form.rateDate, convertedMinor: null };
    }
  }
  preview.costMinor = cost;
  if (editor.side === 'sell') {
    // The sale as it would be stored: dated at noon local time and recorded after every stored
    // trade, so a same-day sale applies last (section 6).
    const trial = holdingPosition([
      ...editor.trades,
      {
        id: editor.ids.tradeId,
        side: 'sell' as const,
        grams,
        amountMinor: cash,
        conversion:
          conversion === null
            ? null
            : { rate: conversion.rate, rateDate: conversion.rateDate, convertedMinor: cost },
        status: 'posted' as const,
        deletedAt: null,
        occurredLocalDate: form.date,
        occurredAt: instantOf(`${form.date}T12:00`, editor.timeZone),
        createdAt: '9999-12-31T23:59:59.999Z',
      },
    ]);
    if (isOversold(trial)) return fail('oversold', preview);
    const line = trial.lines.find((l) => l.trade.id === editor.ids.tradeId);
    preview.costRemovedMinor = line?.costRemovedMinor ?? null;
    preview.realizedGainMinor = line?.realizedGainMinor ?? null;
    preview.heldAfterGrams = unitsToGrams(trial.heldUnits);
  }
  const common = {
    weight: entered!,
    unit: form.unit,
    walletId: wallet.id,
    date: form.date,
    conversion,
    note: form.note,
  };
  const input: GoldBuyInput | GoldSellInput =
    editor.side === 'buy'
      ? {
          ...common,
          ...purchase!,
          holding: editor.holding,
          newHolding:
            editor.holding === null
              ? { name: form.name, form: form.form, purity, currency, note: '' }
              : null,
        }
      : { ...common, ...sale!, holding: editor.holding! };
  return { problem: null, input, preview };
}

/** The first problem of the form, so the screen can mark and focus its field. */
export function tradeFormProblem(editor: TradeEditor, form: TradeForm): TradeField | null {
  return checkTrade(editor, form).problem;
}

/** What the trade will move and, for a sale, the cost removed and realized gain. */
export function tradePreview(editor: TradeEditor, form: TradeForm): TradePreview {
  return checkTrade(editor, form).preview;
}

export class TradeFormInvalid extends Error {
  constructor(readonly field: TradeField) {
    super(`invalid ${field}`);
    this.name = 'TradeFormInvalid';
  }
}

/** Saves the trade with the ids and key the form opened with (EP-115). */
export function saveTrade(
  deps: AppDeps,
  open: OpenProfile,
  editor: TradeEditor,
  form: TradeForm,
): Promise<HoldingTrade> {
  const checked = checkTrade(editor, form);
  if (checked.problem !== null || checked.input === null) {
    return Promise.reject(new TradeFormInvalid(checked.problem ?? 'weight'));
  }
  const { holdingId, tradeId, movementId, key } = editor.ids;
  return editor.side === 'buy'
    ? buyGold(deps, open, { holdingId, tradeId, movementId }, checked.input as GoldBuyInput, key)
    : sellGold(deps, open, { tradeId, movementId }, checked.input as GoldSellInput, key);
}

// ---------------------------------------------------------------------------------------------
// Price and tracking forms
// ---------------------------------------------------------------------------------------------

/** A price typed per unit of weight in the holding's currency; null when invalid. */
export function parseGoldPrice(text: string, currency: CurrencyCode): number | null {
  return parsePositiveAmount(text, currency);
}

/**
 * The opening cost of a wallet starting to be tracked (ADR-031): empty is unknown (null), never
 * zero; "0" is an explicit zero; otherwise a positive amount. 'invalid' for anything else.
 */
export function parseOpeningCost(text: string, currency: CurrencyCode): number | null | 'invalid' {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  if (/^0+([.,]0+)?$/.test(trimmed)) return 0;
  return parsePositiveAmount(trimmed, currency) ?? 'invalid';
}

/** The opening cost as the form shows it again: '' when unknown. */
export const openingCostText = (minor: number | null, currency: CurrencyCode): string =>
  minor === null ? '' : amountText(minor, currency);

/** Whether a wallet may be tracked (Q5): bank or other, active, not in the base currency. */
export function canTrackInvestment(wallet: Wallet, baseCurrency: CurrencyCode): boolean {
  return (
    (wallet.type === 'bank' || wallet.type === 'other') &&
    wallet.deletedAt === null &&
    wallet.archivedAt === null &&
    wallet.currency !== baseCurrency
  );
}
