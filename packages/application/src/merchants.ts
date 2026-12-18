// Merchant and product use cases (ADR-053, EP-045): S31, S32 and the merchant and product pickers.
// Nothing here posts or changes an amount: a merchant reaches a record only through an
// `atMerchant` link, a product through a receipt item, and every figure is worked out on read.
import type {
  HistoryFilter,
  LocalDate,
  Merchant,
  Product,
  Receipt,
  Refund,
  Transaction,
  Uuid,
} from '@expense-planner/contracts';
import { EMPTY_HISTORY_FILTER } from '@expense-planner/contracts';
import {
  cleanName,
  localDateOf,
  merchantSpending,
  normalizeMerchantName,
  priceGroups,
  receiptBreakdown,
  type MerchantMonth,
  type PriceGroup,
  type PricePoint,
} from '@expense-planner/domain';
import { isAtMerchant } from './merchantLinks.ts';
import type { AppDeps, OpenProfile } from './onboarding.ts';
import { reportSettings } from './settings.ts';

export type MerchantIssue =
  /** Empty, or longer than 80 characters. */
  | 'name'
  /** A rename onto a name another merchant or product has (ADR-053; no merging, M7). */
  | 'nameInUse'
  /** A rating outside 1 to 5. */
  | 'rating'
  | 'note'
  | 'brand'
  | 'unit'
  | 'conflict'
  | 'notFound'
  | 'upgradeRequired'
  | 'generic';

export class MerchantError extends Error {
  constructor(
    readonly issue: MerchantIssue,
    message: string,
  ) {
    super(message);
    this.name = 'MerchantError';
  }
}

/** What a screen shows for an error from a merchant or product use case. */
export function merchantIssueOf(error: unknown): MerchantIssue {
  if (error instanceof MerchantError) return error.issue;
  if (typeof error !== 'object' || error === null) return 'generic';
  // A repository's NameInUseError; application does not import data-access (ADR-014).
  if ('existingId' in error) return 'nameInUse';
  const code = 'code' in error ? error.code : null;
  if (code === 'VALIDATION_ERROR') return 'name';
  if (code === 'UPGRADE_REQUIRED') return 'upgradeRequired';
  if (code === 'VERSION_CONFLICT') return 'conflict';
  if (code === 'NOT_FOUND') return 'notFound';
  return 'generic';
}

const NAME_MAX = 80;
const NOTE_MAX = 2000;
const UNIT_MAX = 16;

/** The form of S31's editor. */
export interface MerchantForm {
  name: string;
  note: string;
  /** '' or 1 to 5. */
  rating: string;
}

/** The form of S32's editor. */
export interface ProductForm {
  name: string;
  brand: string;
  defaultUnit: string;
}

/** The first field of a merchant form that cannot be saved, or null. */
export function merchantFormProblem(form: MerchantForm): MerchantIssue | null {
  const name = cleanName(form.name);
  if (name.length === 0 || name.length > NAME_MAX) return 'name';
  if (form.note.trim().length > NOTE_MAX) return 'note';
  if (form.rating !== '' && !/^[1-5]$/.test(form.rating)) return 'rating';
  return null;
}

export function productFormProblem(form: ProductForm): MerchantIssue | null {
  const name = cleanName(form.name);
  if (name.length === 0 || name.length > NAME_MAX) return 'name';
  if (cleanName(form.brand).length > NAME_MAX) return 'brand';
  if (cleanName(form.defaultUnit).length > UNIT_MAX) return 'unit';
  return null;
}

const blankToNull = (text: string): string | null => {
  const clean = text.trim();
  return clean === '' ? null : clean;
};

export function merchantFormOf(m: Merchant | null): MerchantForm {
  return {
    name: m?.name ?? '',
    note: m?.note ?? '',
    rating: m?.rating === null || m?.rating === undefined ? '' : String(m.rating),
  };
}

export function productFormOf(p: Product | null): ProductForm {
  return { name: p?.name ?? '', brand: p?.brand ?? '', defaultUnit: p?.defaultUnit ?? '' };
}

const MERCHANTS_CHANGED = ['merchants', 'transactions'] as const;

/**
 * Saves S31's form: a new merchant, or an edit of `existing`. A new name in use gives the
 * merchant that has it (ADR-053); a rename onto one is refused.
 */
export async function saveMerchant(
  deps: AppDeps,
  { session }: OpenProfile,
  existing: Merchant | null,
  form: MerchantForm,
): Promise<Merchant> {
  const problem = merchantFormProblem(form);
  if (problem) throw new MerchantError(problem, `merchant form: ${problem}`);
  const input = {
    name: form.name,
    note: blankToNull(form.note),
    rating: form.rating === '' ? null : Number(form.rating),
  };
  const saved =
    existing === null
      ? await session.merchants.create(input)
      : await session.merchants.update(existing.id, input, existing.version);
  deps.events.emit(MERCHANTS_CHANGED);
  return saved;
}

/** A merchant made from a picker's search text; a name in use gives that merchant. */
export async function createMerchantNamed(
  deps: AppDeps,
  open: OpenProfile,
  name: string,
): Promise<Merchant> {
  return saveMerchant(deps, open, null, { name, note: '', rating: '' });
}

/** Deletes a merchant and its links; records and receipts are not changed (ADR-053). */
export async function deleteMerchant(
  deps: AppDeps,
  { session }: OpenProfile,
  merchant: Merchant,
): Promise<void> {
  await session.merchants.delete(merchant.id, merchant.version);
  deps.events.emit(MERCHANTS_CHANGED);
}

const PRODUCTS_CHANGED = ['products'] as const;

export async function saveProduct(
  deps: AppDeps,
  { session }: OpenProfile,
  existing: Product | null,
  form: ProductForm,
): Promise<Product> {
  const problem = productFormProblem(form);
  if (problem) throw new MerchantError(problem, `product form: ${problem}`);
  const input = {
    name: form.name,
    brand: blankToNull(form.brand),
    defaultUnit: blankToNull(form.defaultUnit),
  };
  const saved =
    existing === null
      ? await session.products.create(input)
      : await session.products.update(existing.id, input, existing.version);
  deps.events.emit(PRODUCTS_CHANGED);
  return saved;
}

/** A product made from a picker's search text, with the line's unit as its default unit. */
export async function createProductNamed(
  deps: AppDeps,
  open: OpenProfile,
  name: string,
  unit: string,
): Promise<Product> {
  return saveProduct(deps, open, null, { name, brand: '', defaultUnit: unit });
}

/** Deletes a product; receipt items naming it keep their description and price (ADR-053). */
export async function deleteProduct(
  deps: AppDeps,
  { session }: OpenProfile,
  product: Product,
): Promise<void> {
  await session.products.delete(product.id, product.version);
  deps.events.emit(PRODUCTS_CHANGED);
}

/** The incomes and expenses at a merchant, newest first, and the refunds of its expenses. */
export async function merchantRecords(
  { session }: Pick<OpenProfile, 'session'>,
  merchantId: Uuid,
): Promise<{ transactions: Transaction[]; refunds: Refund[] }> {
  const transactions: Transaction[] = [];
  const refunds: Refund[] = [];
  for (const l of await session.links.listByTarget(merchantId)) {
    if (!isAtMerchant(l) || l.sourceType !== 'transaction') continue;
    const t = await session.transactions.get(l.sourceId);
    if (!t) continue;
    transactions.push(t);
    if (t.kind === 'expense') refunds.push(...(await session.refunds.listForOriginal(t.id)));
  }
  transactions.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt) || b.id.localeCompare(a.id));
  return { transactions, refunds };
}

/** The S03 filter that lists exactly what a merchant's figures count: its expenses and refunds. */
export function merchantFilter(merchantId: Uuid, month: string | null = null): HistoryFilter {
  const bounds = month === null ? {} : { from: `${month}-01`, to: lastDayOf(month) };
  return {
    ...EMPTY_HISTORY_FILTER,
    merchantIds: [merchantId],
    types: ['expense', 'refund'],
    ...bounds,
  };
}

function lastDayOf(month: string): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const day = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${month}-${String(day).padStart(2, '0')}`;
}

/** One S31 row: a merchant and what was spent there this month, per currency. */
export interface MerchantRow {
  merchant: Merchant;
  thisMonth: MerchantMonth[];
}

export interface MerchantListView {
  /** `YYYY-MM`, local. */
  month: string;
  rows: MerchantRow[];
  /**
   * EP-045 (M3): merchant names typed on receipts that no merchant has, by name; offered to add.
   * Existing receipts are never changed.
   */
  suggestions: string[];
}

/** S31: every merchant, by name, with this month's spending, and names from receipts. */
export async function merchantList(deps: AppDeps, open: OpenProfile): Promise<MerchantListView> {
  const { session, profile } = open;
  const month = localDateOf(deps.clock.now(), profile.timeZone).slice(0, 7);
  const { reporting } = await reportSettings(session);
  const merchants = await session.merchants.list();
  const rows: MerchantRow[] = [];
  for (const merchant of merchants) {
    const { transactions, refunds } = await merchantRecords(open, merchant.id);
    rows.push({
      merchant,
      thisMonth: merchantSpending(transactions, refunds, reporting).filter(
        (m) => m.month === month,
      ),
    });
  }
  const known = new Set(merchants.map((m) => normalizeMerchantName(m.name)));
  const suggested = new Map<string, string>();
  for (const r of await session.receipts.list()) {
    if (r.merchantName === null || r.merchantId !== undefined) continue;
    const key = normalizeMerchantName(r.merchantName);
    if (key === '' || known.has(key) || suggested.has(key)) continue;
    suggested.set(key, cleanName(r.merchantName));
  }
  return {
    month,
    rows,
    suggestions: [...suggested.values()].sort((a, b) => a.localeCompare(b)),
  };
}

/** A product's latest purchase at a merchant, for S31's detail. */
export interface MerchantProductRow {
  product: Product;
  latest: PriceGroup['latest'];
  displayUnit: string | null;
}

export interface MerchantDetail {
  merchant: Merchant;
  /** Spending by month and currency, newest month first; may be below zero in a month. */
  months: MerchantMonth[];
  /** The newest 5 incomes and expenses at it. */
  latest: Transaction[];
  /** Every income and expense at it, for "See all (n)". */
  transactionCount: number;
  products: MerchantProductRow[];
}

/** S31 detail, or null when the merchant is not there (deleted, or another profile's). */
export async function merchantDetail(
  _deps: AppDeps,
  open: OpenProfile,
  id: Uuid,
): Promise<MerchantDetail | null> {
  const merchant = await open.session.merchants.get(id);
  if (!merchant) return null;
  const { reporting } = await reportSettings(open.session);
  const { transactions, refunds } = await merchantRecords(open, id);
  const live = transactions.filter((t) => t.status === 'posted');
  const points = await pricePoints(open);
  const products: MerchantProductRow[] = [];
  for (const product of await open.session.products.list()) {
    const here = points.get(product.id)?.filter((p) => p.merchantId === id) ?? [];
    const groups = priceGroups(here);
    // The most recent purchase there, in whichever currency and unit it was.
    const newest = groups
      .map((g) => ({ g, p: g.latest }))
      .sort((a, b) => (a.p.date < b.p.date ? 1 : a.p.date > b.p.date ? -1 : 0))[0];
    if (newest) products.push({ product, latest: newest.p, displayUnit: newest.g.displayUnit });
  }
  return {
    merchant,
    months: merchantSpending(transactions, refunds, reporting),
    latest: live.slice(0, 5),
    transactionCount: live.length,
    products,
  };
}

/** The S04 and S18 merchant choices: every merchant, by name. */
export async function merchantChoices({ session }: OpenProfile): Promise<Merchant[]> {
  return session.merchants.list();
}

/**
 * Every price point, by product (ADR-053): items with a product on confirmed receipts whose
 * payments are not all voided. The total is the item's after its own discount and tax.
 */
export async function pricePoints(open: OpenProfile): Promise<Map<Uuid, PricePoint[]>> {
  const { session } = open;
  const merchants = new Map((await session.merchants.list()).map((m) => [m.id, m]));
  const byProduct = new Map<Uuid, PricePoint[]>();
  for (const r of await session.receipts.list()) {
    if (r.status !== 'confirmed') continue;
    const lines = r.lines.flatMap((l, i) =>
      l.kind === 'item' && l.productId !== undefined ? [{ line: l, index: i }] : [],
    );
    if (lines.length === 0) continue;
    const date = await receiptDateIfLive(open, r);
    if (date === null) continue;
    const items = receiptBreakdown(r).items;
    const merchant = r.merchantId === undefined ? undefined : merchants.get(r.merchantId);
    for (const { line, index } of lines) {
      const productId = line.productId as Uuid;
      const point: PricePoint = {
        receiptId: r.id,
        date,
        merchantId: merchant?.id ?? null,
        merchantName: merchant?.name ?? r.merchantName,
        currency: r.currency,
        quantity: line.quantity,
        unit: line.unit,
        totalMinor: items.find((it) => it.index === index)?.baseMinor ?? line.totalMinor,
      };
      byProduct.set(productId, [...(byProduct.get(productId) ?? []), point]);
    }
  }
  return byProduct;
}

/** The receipt's date (its own, else its first payment's), or null when every payment is voided. */
async function receiptDateIfLive(
  { session }: Pick<OpenProfile, 'session'>,
  r: Receipt,
): Promise<LocalDate | null> {
  const payments =
    r.groupId !== null
      ? ((await session.transactions.getGroup(r.groupId))?.payments ?? [])
      : await (async () => {
          const t = await session.transactions.get(r.transactionId as Uuid);
          return t ? [t] : [];
        })();
  const live = payments.filter((p) => p.status === 'posted');
  if (live.length === 0) return null;
  return r.receiptDate ?? (live[0] as Transaction).occurredLocalDate;
}

/** One S32 row: a product and its most recent price. */
export interface ProductRow {
  product: Product;
  latest: PriceGroup['latest'] | null;
  displayUnit: string | null;
}

/** S32: every product, by name, with its latest price in any currency and unit. */
export async function productList(open: OpenProfile): Promise<ProductRow[]> {
  const points = await pricePoints(open);
  return (await open.session.products.list()).map((product) => {
    const newest = priceGroups(points.get(product.id) ?? [])
      .map((g) => ({ g, p: g.latest }))
      .sort((a, b) => (a.p.date < b.p.date ? 1 : a.p.date > b.p.date ? -1 : 0))[0];
    return {
      product,
      latest: newest?.p ?? null,
      displayUnit: newest?.g.displayUnit ?? null,
    };
  });
}

export interface ProductDetail {
  product: Product;
  /** Per currency and comparable unit; never converted (ADR-053). */
  groups: PriceGroup[];
}

/** S32 detail, or null when the product is not there. */
export async function productDetail(open: OpenProfile, id: Uuid): Promise<ProductDetail | null> {
  const product = await open.session.products.get(id);
  if (!product) return null;
  const points = await pricePoints(open);
  return { product, groups: priceGroups(points.get(id) ?? []) };
}

/** S31's form: an existing merchant (null for a new one) and its values. */
export interface MerchantEditor {
  merchant: Merchant | null;
  form: MerchantForm;
}

/** Opens S31's form; a merchant id that is not there is `notFound`. */
export async function openMerchantEditor(
  { session }: OpenProfile,
  id: Uuid | null,
): Promise<MerchantEditor> {
  if (id === null) return { merchant: null, form: merchantFormOf(null) };
  const merchant = await session.merchants.get(id);
  if (!merchant) throw new MerchantError('notFound', `merchant ${id} not found`);
  return { merchant, form: merchantFormOf(merchant) };
}

/** S32's form: an existing product (null for a new one) and its values. */
export interface ProductEditor {
  product: Product | null;
  form: ProductForm;
}

export async function openProductEditor(
  { session }: OpenProfile,
  id: Uuid | null,
): Promise<ProductEditor> {
  if (id === null) return { product: null, form: productFormOf(null) };
  const product = await session.products.get(id);
  if (!product) throw new MerchantError('notFound', `product ${id} not found`);
  return { product, form: productFormOf(product) };
}
