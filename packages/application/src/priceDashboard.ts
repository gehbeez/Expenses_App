// EP-062 (S26; Release 2 plan, D7): merchant and product price analytics. Read only. Prices come
// from confirmed receipts (ADR-053), exactly as S32 shows them, and compare only within one
// product, one currency and one comparable unit: never converted between currencies, and never
// between units of different measures. Each group shows its trend, its lowest and latest prices,
// and the lowest price at each merchant.
import type { CurrencyCode, Product, Uuid } from '@expense-planner/contracts';
import {
  merchantPrices,
  priceGroups,
  type MerchantPrice,
  type PriceGroup,
} from '@expense-planner/domain';
import { pricePoints } from './merchants.ts';
import type { AppDeps, OpenProfile } from './onboarding.ts';

export interface PriceDashboardRow {
  product: Product;
  group: PriceGroup;
  /** Lowest price at each merchant in this group, cheapest first. */
  merchants: MerchantPrice[];
}

export interface PriceDashboard {
  /** Currencies with any price; the base currency first. */
  currencies: CurrencyCode[];
  currency: CurrencyCode;
  /** One row per product and comparable unit in the chosen currency, by product name. */
  rows: PriceDashboardRow[];
  /** Products with prices only in other currencies, for a hint. */
  elsewhere: number;
}

/** S26, or null when no product has a price yet. */
export async function priceDashboard(
  _deps: AppDeps,
  open: OpenProfile,
  query: { currency: CurrencyCode | null },
): Promise<PriceDashboard | null> {
  const points = await pricePoints(open);
  const products = new Map<Uuid, Product>(
    (await open.session.products.list()).map((p) => [p.id, p]),
  );
  const groups: { product: Product; group: PriceGroup }[] = [];
  for (const [productId, list] of points) {
    const product = products.get(productId);
    if (!product) continue;
    for (const group of priceGroups(list)) groups.push({ product, group });
  }
  if (groups.length === 0) return null;
  const base = open.profile.baseCurrency;
  const currencies = [...new Set(groups.map((g) => g.group.currency))].sort((a, b) =>
    a === base ? -1 : b === base ? 1 : a < b ? -1 : a > b ? 1 : 0,
  );
  const currency =
    query.currency !== null && currencies.includes(query.currency)
      ? query.currency
      : (currencies[0] ?? base);
  const shown = groups.filter((g) => g.group.currency === currency);
  const here = new Set(shown.map((g) => g.product.id));
  return {
    currencies,
    currency,
    rows: shown
      .map(({ product, group }) => ({ product, group, merchants: merchantPrices(group) }))
      .sort(
        (a, b) =>
          a.product.name.localeCompare(b.product.name) ||
          (a.group.group < b.group.group ? -1 : a.group.group > b.group.group ? 1 : 0),
      ),
    elsewhere: new Set(groups.filter((g) => !here.has(g.product.id)).map((g) => g.product.id)).size,
  };
}
