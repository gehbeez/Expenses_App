// Phase 2E (EP-091): S03 shows each active filter as a chip that removes only itself. Shared
// by web and Android so both list the same chips in the same order.
import type { HistoryFilter } from '@expense-planner/contracts';
import type { DateOptions } from './hijri.ts';
import { formatLocalDate, type Language } from './locale.ts';
import { translate, type MessageKey } from './messages/index.ts';

export interface HistoryChip {
  /** Stable within one filter: React key and test id. */
  key: string;
  label: string;
  /** The filter without this chip. */
  remove(filter: HistoryFilter): HistoryFilter;
}

export interface HistoryChipNames {
  wallet(id: string): string | null;
  category(id: string): string | null;
  person(id: string): string | null;
  /** EP-039: optional, so callers without tags or events need not pass them. */
  tag?(id: string): string | null;
  event?(id: string): string | null;
  /** EP-041: optional, as tags and events. */
  card?(id: string): string | null;
  /** EP-045: optional, as tags and events. */
  merchant?(id: string): string | null;
  asset?(id: string): string | null;
}

const without = <T>(list: readonly T[], value: T): T[] => list.filter((v) => v !== value);

export function historyChips(
  filter: HistoryFilter,
  names: HistoryChipNames,
  language: Language,
  dates?: DateOptions,
): HistoryChip[] {
  const t = (key: MessageKey, params?: Record<string, string>) => translate(language, key, params);
  const date = (d: string) => formatLocalDate(d, language, dates);
  const chips: HistoryChip[] = [];
  if (filter.text) {
    chips.push({
      key: 'text',
      label: t('txlist.chip.text', { text: filter.text }),
      remove: (f) => ({ ...f, text: '' }),
    });
  }
  if (filter.from !== null || filter.to !== null) {
    const label =
      filter.from !== null && filter.to !== null
        ? t('txlist.chip.dates', { from: date(filter.from), to: date(filter.to) })
        : filter.from !== null
          ? t('txlist.chip.from', { date: date(filter.from) })
          : t('txlist.chip.until', { date: date(filter.to as string) });
    chips.push({ key: 'dates', label, remove: (f) => ({ ...f, from: null, to: null }) });
  }
  if (filter.minAmount !== null || filter.maxAmount !== null) {
    const label =
      filter.minAmount !== null && filter.maxAmount !== null
        ? t('txlist.chip.amounts', { min: filter.minAmount, max: filter.maxAmount })
        : filter.minAmount !== null
          ? t('txlist.chip.min', { amount: filter.minAmount })
          : t('txlist.chip.max', { amount: filter.maxAmount as string });
    chips.push({
      key: 'amounts',
      label,
      remove: (f) => ({ ...f, minAmount: null, maxAmount: null }),
    });
  }
  for (const type of filter.types) {
    chips.push({
      key: `type-${type}`,
      label: t(`tx.type.${type}`),
      remove: (f) => ({ ...f, types: without(f.types, type) }),
    });
  }
  for (const id of filter.walletIds) {
    chips.push({
      key: `wallet-${id}`,
      label: names.wallet(id) ?? t('common.newerValue'),
      remove: (f) => ({ ...f, walletIds: without(f.walletIds, id) }),
    });
  }
  // EP-041: S07 card cycle drill-downs list only money into or out of the wallet.
  if (filter.walletCash !== null) {
    chips.push({
      key: 'cash',
      label: t(filter.walletCash === 'in' ? 'txlist.chip.cashIn' : 'txlist.chip.cashOut'),
      remove: (f) => ({ ...f, walletCash: null }),
    });
  }
  // EP-057: the S21 drill-down lists only debt-related records.
  if (filter.debtRelated) {
    chips.push({
      key: 'debt',
      label: t('txlist.chip.debtRelated'),
      remove: (f) => ({ ...f, debtRelated: false }),
    });
  }
  for (const currency of filter.currencies) {
    chips.push({
      key: `currency-${currency}`,
      label: currency,
      remove: (f) => ({ ...f, currencies: without(f.currencies, currency) }),
    });
  }
  for (const id of filter.categoryIds) {
    chips.push({
      key: `category-${id}`,
      label: names.category(id) ?? t('common.newerValue'),
      remove: (f) => ({ ...f, categoryIds: without(f.categoryIds, id) }),
    });
  }
  for (const id of filter.personIds) {
    chips.push({
      key: `person-${id}`,
      label: names.person(id) ?? t('common.newerValue'),
      remove: (f) => ({ ...f, personIds: without(f.personIds, id) }),
    });
  }
  for (const id of filter.tagIds) {
    chips.push({
      key: `tag-${id}`,
      label: names.tag?.(id) ?? t('common.newerValue'),
      remove: (f) => ({ ...f, tagIds: without(f.tagIds, id) }),
    });
  }
  for (const id of filter.eventIds) {
    chips.push({
      key: `event-${id}`,
      label: names.event?.(id) ?? t('common.newerValue'),
      remove: (f) => ({ ...f, eventIds: without(f.eventIds, id) }),
    });
  }
  // EP-045: merchants, after events.
  for (const id of filter.merchantIds) {
    chips.push({
      key: `merchant-${id}`,
      label: names.merchant?.(id) ?? t('common.newerValue'),
      remove: (f) => ({ ...f, merchantIds: without(f.merchantIds, id) }),
    });
  }
  // EP-059: assets, after merchants.
  for (const id of filter.assetIds) {
    chips.push({
      key: `asset-${id}`,
      label: names.asset?.(id) ?? t('common.newerValue'),
      remove: (f) => ({ ...f, assetIds: without(f.assetIds, id) }),
    });
  }
  // EP-040: who it is for, after the people it was with; EP-041: cards.
  for (const id of filter.forPersonIds) {
    chips.push({
      key: `for-${id}`,
      label: t('txlist.chip.for', { name: names.person(id) ?? t('common.newerValue') }),
      remove: (f) => ({ ...f, forPersonIds: without(f.forPersonIds, id) }),
    });
  }
  if (filter.forNotAttributed) {
    chips.push({
      key: 'for-none',
      label: t('txlist.chip.for', { name: t('family.notAttributed') }),
      remove: (f) => ({ ...f, forNotAttributed: false }),
    });
  }
  for (const id of filter.cardIds) {
    chips.push({
      key: `card-${id}`,
      label: names.card?.(id) ?? t('common.newerValue'),
      remove: (f) => ({ ...f, cardIds: without(f.cardIds, id) }),
    });
  }
  for (const priority of filter.priorities) {
    chips.push({
      key: `priority-${priority}`,
      label: priority === 'none' ? t('filter.priority.none') : t(`priority.${priority}`),
      remove: (f) => ({ ...f, priorities: without(f.priorities, priority) }),
    });
  }
  return chips;
}
