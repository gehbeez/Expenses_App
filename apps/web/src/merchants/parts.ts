import { merchantFilter, type MerchantIssue } from '@expense-planner/application';
import type { CurrencyCode } from '@expense-planner/contracts';
import type { MessageKey } from '@expense-planner/ui';
import { historyHref } from '../history/HistoryScreen.tsx';
import { screenHref } from '../navigation/screenParams.ts';

// Addresses of S31 and S32 (EP-045; ADR-046: the record in the fragment).
export const merchantsHref = '/more/merchants/';
export const productsHref = '/more/products/';
export const merchantHref = (id: string) => screenHref('merchantDetail', { id });
export const merchantEditHref = (id?: string) => screenHref('merchantEdit', id ? { id } : {});
export const productHref = (id: string) => screenHref('productDetail', { id });
export const productEditHref = (id?: string) => screenHref('productEdit', id ? { id } : {});

/**
 * S03 listing exactly what a merchant's figures count: its expenses and refunds, every date, or
 * one month in one currency (ADR-053: reconciles with S31).
 */
export const merchantHistoryHref = (id: string, month?: string, currency?: CurrencyCode) =>
  historyHref({
    ...merchantFilter(id, month ?? null),
    ...(currency ? { currencies: [currency] } : {}),
  });

/** S03 with every income and expense at the merchant, for "See all". */
export const merchantAllHref = (id: string) =>
  historyHref({ ...merchantFilter(id), types: ['income', 'expense'] });

export const merchantMessageOf = (issue: MerchantIssue): MessageKey => `merchant.error.${issue}`;

/** The fields of the merchant and product forms; any other problem shows next to Save. */
export const MERCHANT_FIELDS: readonly MerchantIssue[] = [
  'name',
  'note',
  'rating',
  'brand',
  'unit',
];
