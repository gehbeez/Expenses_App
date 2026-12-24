import { UuidSchema } from '@expense-planner/contracts';

// EP-107 (ADR-046): every web screen whose address carries parameters, with the check each
// parameter must pass. A screen moves here when it is migrated (plan, section 2); its address
// is then built only by `screenHref` and read only by `useScreenParams`. The lint rule in
// packages/config/eslint/web-navigation.js lists the same paths.

type Check = (value: string) => boolean;

const uuid: Check = (value) => UuidSchema.safeParse(value).success;
const oneOf =
  (...values: readonly string[]): Check =>
  (value) =>
    values.includes(value);
/** Text typed in a form and handed to another screen, such as S04's note (row 10). */
const text =
  (max: number): Check =>
  (value) =>
    value.length <= max;
/** `type:id`, a record reference such as S04's `edit=transaction:…`. */
const refOf =
  (...types: readonly string[]): Check =>
  (value) => {
    const [type, id, ...rest] = value.split(':');
    return rest.length === 0 && type !== undefined && types.includes(type) && uuid(id ?? '');
  };
/** An S03 filter value, checked by `historyFilterFromParams` (packages/application). */
const filter = text(10_000);
/** A positive amount in minor units, at most 15 digits (F-05.06). */
const minor: Check = (value) => /^[1-9]\d{0,14}$/.test(value);
const localDateTime: Check = (value) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(value);

/** A dashboard's period, custom range and currency, and any choices of its own (PR 14-3). */
function dashboardParams<E extends Record<string, Check>>(extra: E) {
  return { range: text(12), from: text(10), to: text(10), currency: text(3), ...extra };
}

export const SCREENS = {
  /** Row 1: S07 wallet detail. */
  walletDetail: { path: '/wallets/detail/', params: { id: uuid } },
  /** Row 3: S04 editor and its refund form; one of the actions below at a time (plan, row 3). */
  add: {
    path: '/add/',
    params: {
      type: oneOf('expense', 'income', 'transfer', 'refund'),
      wallet: uuid,
      /** EP-043: a transfer's destination, from S07's Buy on an investment wallet. */
      to: uuid,
      /** F-05.06: the amount "Pay card" fills in, in the card's minor units. */
      amount: minor,
      template: uuid,
      occurrence: uuid,
      edit: refOf('transaction', 'transfer', 'refund'),
      duplicate: refOf('transaction', 'transfer'),
      /** EP-022, D4: the conflict whose device copy a duplicate starts from. */
      conflict: text(300),
      /** The expense a new refund is for. */
      of: uuid,
    },
  },
  /** Row 2: S05 transaction, transfer and refund detail. */
  transaction: {
    path: '/transaction/',
    params: { type: oneOf('transaction', 'transfer', 'refund'), id: uuid },
  },
  /** ADR-050 (EP-116): return an income; `id` is the income transaction. */
  incomeReturn: { path: '/transaction/return/', params: { id: uuid } },
  /** EP-017: S18 receipt of an expense, or of the purchase it is part of; `id` is the expense. */
  receipt: { path: '/transaction/receipt/', params: { id: uuid } },
  /** Row 4: S15 debt detail. */
  debtDetail: { path: '/debt/', params: { id: uuid } },
  /** Row 5: S15 debt form; `id` edits, `person` and `direction` start a new debt. */
  debtEdit: {
    path: '/debt/edit/',
    params: { id: uuid, person: uuid, direction: oneOf('receivable', 'payable') },
  },
  /** Row 6: S15 payment. */
  debtPay: { path: '/debt/pay/', params: { id: uuid } },
  /** Row 7: EP-038 repayment schedule. */
  debtSchedule: { path: '/debt/schedule/', params: { id: uuid } },
  /** Row 8: EP-038 early settlement. */
  debtSettle: { path: '/debt/settle/', params: { id: uuid } },
  /** Row 9: EP-038 charge. */
  debtCharge: { path: '/debt/charge/', params: { id: uuid } },
  /** ADR-048 (Batch 10 PR B): Return of an installment purchase; `id` is the purchase. */
  debtReturn: { path: '/debt/return/', params: { id: uuid } },
  /** ADR-049 (EP-113): return a paid charge on money lent; `id` is the debt. */
  debtChargeReturn: { path: '/debt/charge-return/', params: { id: uuid, charge: uuid } },
  /** Row 10: EP-038 Buy in installments, with what S04 hands over. */
  debtInstallments: {
    path: '/debt/installments/',
    params: {
      amount: text(40),
      category: uuid,
      wallet: uuid,
      note: text(500),
      at: localDateTime,
    },
  },
  /** EP-057: S15 debts; `show=closed` opens its Closed filter (the S21 "Closed debts" link). */
  debts: { path: '/more/debts/', params: { show: oneOf('closed') } },
  /** Row 11: S14 person detail. */
  personDetail: { path: '/person/', params: { id: uuid } },
  /** Row 12: S14 person form; no id adds a person. */
  personEdit: { path: '/person/edit/', params: { id: uuid } },
  /** Row 13: S28 goal detail. */
  goalDetail: { path: '/goal/', params: { id: uuid } },
  /** Row 14: S28 goal form; no id creates a goal. */
  goalEdit: { path: '/goal/edit/', params: { id: uuid } },
  /** Row 15: S29 event detail. */
  eventDetail: { path: '/event/', params: { id: uuid } },
  /** Row 16: S29 event form; no id creates an event. */
  eventEdit: { path: '/event/edit/', params: { id: uuid } },
  /** EP-045: S31 merchant detail. */
  merchantDetail: { path: '/merchant/', params: { id: uuid } },
  /** EP-045: S31 merchant form; no id adds a merchant. */
  merchantEdit: { path: '/merchant/edit/', params: { id: uuid } },
  /** EP-045: S32 product detail. */
  productDetail: { path: '/product/', params: { id: uuid } },
  /** EP-045: S32 product form; no id adds a product. */
  productEdit: { path: '/product/edit/', params: { id: uuid } },
  /** EP-042: S33 asset detail. */
  assetDetail: { path: '/asset/', params: { id: uuid } },
  /** EP-042: S33 asset form; no id adds an asset. */
  assetEdit: { path: '/asset/edit/', params: { id: uuid } },
  /** EP-043: S34 gold holding detail. */
  holdingDetail: { path: '/holding/', params: { id: uuid } },
  /** EP-043: buy into or sell from a holding; buy without an id starts a new holding. */
  holdingTrade: { path: '/holding/trade/', params: { id: uuid, side: oneOf('buy', 'sell') } },
  /** Row 17: S13 template form; no id creates a template. */
  template: { path: '/template/', params: { id: uuid } },
  /** Row 18: S09 budget form; no id creates a budget. */
  budgetEdit: { path: '/budget/edit/', params: { id: uuid } },
  /** Batch 11 (EP-040, D6): S08 member budget form; no id adds one, `person` presets its person. */
  memberBudgetEdit: { path: '/budget/member/', params: { id: uuid, person: uuid } },
  /** Row 19: S20 recurring rule detail. */
  ruleDetail: { path: '/recurring/', params: { id: uuid } },
  /** Row 20: S20 rule editor; `id` edits, the others start a rule ("Make recurring"). */
  ruleEdit: {
    path: '/recurring/edit/',
    params: {
      id: uuid,
      template: uuid,
      entry: refOf('transaction', 'transfer'),
      draft: oneOf('1'),
    },
  },
  /**
   * Row 21: S03 with its S19 filters. Each value is read again by `historyFilterFromParams`,
   * which drops what its schema refuses, one filter at a time, as before.
   */
  history: {
    path: '/more/transactions/',
    params: {
      q: filter,
      from: filter,
      to: filter,
      min: filter,
      max: filter,
      type: filter,
      wallet: filter,
      category: filter,
      priority: filter,
      currency: filter,
      person: filter,
      tag: filter,
      event: filter,
      merchant: filter,
      /** EP-059: S23 drill-downs, records linked to assets. */
      asset: filter,
      for: filter,
      forNone: filter,
      card: filter,
      /** EP-041: S07 card cycle drill-downs, money into or out of the wallet. */
      cash: filter,
      debt: filter,
    },
  },
  /** Row 22: S20 list and its tabs. */
  recurringList: {
    path: '/more/recurring/',
    params: { tab: oneOf('rules', 'upcoming', 'calendar') },
  },
  // Batch 14, PR 14-3: dashboard filters (packages/application dashboardFilters.ts), which checks
  // each value again and falls back to its default; here only their length is bounded.
  /** S08 budgets: the month shown. */
  budgets: { path: '/budget/', params: { month: text(7) } },
  /** S10 statistics: period, currency and trend unit. */
  statistics: { path: '/more/statistics/', params: dashboardParams({ unit: text(5) }) },
  /** S21 Debt & Installment dashboard. */
  debtOverview: { path: '/more/debt-overview/', params: dashboardParams({}) },
  /** S23 Assets dashboard. */
  assetOverview: { path: '/more/asset-overview/', params: dashboardParams({}) },
  /** S24 Investment dashboard and S27 Net worth (PR 14-4): only the currency. */
  investmentOverview: { path: '/more/investment-overview/', params: { currency: text(3) } },
  netWorth: { path: '/more/net-worth/', params: { currency: text(3) } },
  /** S25 Events & Trips (PR 14-5): period and currency; S26 prices: only the currency. */
  eventOverview: { path: '/more/event-overview/', params: dashboardParams({}) },
  priceOverview: { path: '/more/price-overview/', params: { currency: text(3) } },
} as const satisfies Record<string, { path: string; params: Record<string, Check> }>;

export type ScreenName = keyof typeof SCREENS;

/** The parameters of a screen; a value that is absent or fails its check is undefined. */
export type ScreenParams<S extends ScreenName> = {
  [K in keyof (typeof SCREENS)[S]['params']]?: string;
};
