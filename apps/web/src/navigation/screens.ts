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

export const SCREENS = {
  /** Row 1: S07 wallet detail. */
  walletDetail: { path: '/wallets/detail/', params: { id: uuid } },
  /** Row 2: S05 transaction, transfer and refund detail. */
  transaction: {
    path: '/transaction/',
    params: { type: oneOf('transaction', 'transfer', 'refund'), id: uuid },
  },
} as const satisfies Record<string, { path: string; params: Record<string, Check> }>;

export type ScreenName = keyof typeof SCREENS;

/** The parameters of a screen; a value that is absent or fails its check is undefined. */
export type ScreenParams<S extends ScreenName> = {
  [K in keyof (typeof SCREENS)[S]['params']]?: string;
};
