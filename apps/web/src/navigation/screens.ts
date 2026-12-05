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
const localDateTime: Check = (value) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(value);

export const SCREENS = {
  /** Row 1: S07 wallet detail. */
  walletDetail: { path: '/wallets/detail/', params: { id: uuid } },
  /** Row 2: S05 transaction, transfer and refund detail. */
  transaction: {
    path: '/transaction/',
    params: { type: oneOf('transaction', 'transfer', 'refund'), id: uuid },
  },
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
  /** Row 17: S13 template form; no id creates a template. */
  template: { path: '/template/', params: { id: uuid } },
  /** Row 18: S09 budget form; no id creates a budget. */
  budgetEdit: { path: '/budget/edit/', params: { id: uuid } },
  /** Row 19: S20 recurring rule detail. */
  ruleDetail: { path: '/recurring/', params: { id: uuid } },
} as const satisfies Record<string, { path: string; params: Record<string, Check> }>;

export type ScreenName = keyof typeof SCREENS;

/** The parameters of a screen; a value that is absent or fails its check is undefined. */
export type ScreenParams<S extends ScreenName> = {
  [K in keyof (typeof SCREENS)[S]['params']]?: string;
};
