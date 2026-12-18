import {
  historyFilterToParams,
  merchantFilter,
  type MerchantIssue,
} from '@expense-planner/application';
import type { CurrencyCode } from '@expense-planner/contracts';
import type { MessageKey } from '@expense-planner/ui';

// Routes of S31 and S32 (EP-045): the lists on the More stack, a record and its form above the
// tabs.
export const merchantsRoute = '/more/merchants' as const;
export const productsRoute = '/more/products' as const;
export const merchantRoute = (id: string) => ({ pathname: '/merchant' as const, params: { id } });
export const merchantEditRoute = (id?: string) => ({
  pathname: '/merchant-edit' as const,
  params: id ? { id } : {},
});
export const productRoute = (id: string) => ({ pathname: '/product' as const, params: { id } });
export const productEditRoute = (id?: string) => ({
  pathname: '/product-edit' as const,
  params: id ? { id } : {},
});

/** S03 listing what a merchant's figures count: one month in one currency (ADR-053). */
export const merchantHistoryRoute = (id: string, month?: string, currency?: CurrencyCode) => ({
  pathname: '/transactions' as const,
  params: historyFilterToParams({
    ...merchantFilter(id, month ?? null),
    ...(currency ? { currencies: [currency] } : {}),
  }),
});

/** S03 with every income and expense at the merchant, for "See all". */
export const merchantAllRoute = (id: string) => ({
  pathname: '/transactions' as const,
  params: historyFilterToParams({ ...merchantFilter(id), types: ['income', 'expense'] }),
});

export const merchantMessageOf = (issue: MerchantIssue): MessageKey =>
  `merchant.error.${issue}` as MessageKey;

/** The fields of the merchant and product forms; any other problem shows next to Save. */
export const MERCHANT_FIELDS: readonly MerchantIssue[] = [
  'name',
  'nameInUse',
  'note',
  'rating',
  'brand',
  'unit',
];
