'use client';

import { historyFilterOptions, type FilterOption } from '@expense-planner/application';
import {
  HistoryFilterSchema,
  type CurrencyCode,
  type HistoryFilter,
  type HistoryFilterType,
  type PriorityFilter,
} from '@expense-planner/contracts';
import type { MessageKey } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useServices } from '../app-state/AppProvider.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { personDisplayName } from '@expense-planner/ui';

const TYPES: readonly HistoryFilterType[] = [
  'expense',
  'income',
  'transfer',
  'refund',
  'incomeReturn',
];
const PRIORITIES: readonly PriorityFilter[] = ['essential', 'normal', 'discretionary', 'none'];

type FilterError = 'dates' | 'amounts' | 'amount';
const ERROR_MESSAGES: Record<FilterError, MessageKey> = {
  dates: 'filter.error.dates',
  amounts: 'filter.error.amounts',
  amount: 'filter.error.amount',
};

function toggle<T>(list: readonly T[], value: T): T[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

/**
 * S19 search and filter sheet (EP-011): date range, amount bounds and facets. Nothing
 * applies until "Apply"; "Reset" clears the draft. Facets combine with AND, choices
 * within one with OR (shown as checkboxes).
 */
/** The For facet's "Not attributed" choice, apart from people's ids. */
const NOT_ATTRIBUTED = 'not-attributed';

export function FilterSheet({
  filter,
  onApply,
}: {
  filter: HistoryFilter;
  onApply: (filter: HistoryFilter) => void;
}) {
  const { active } = useServices();
  const { language, t } = useLanguage();
  const options = useQuery({
    queryKey: ['categories', 'filter-options'],
    queryFn: () => historyFilterOptions(active),
  });
  const [draft, setDraft] = useState(filter);
  const [from, setFrom] = useState(filter.from ?? '');
  const [to, setTo] = useState(filter.to ?? '');
  const [min, setMin] = useState(filter.minAmount ?? '');
  const [max, setMax] = useState(filter.maxAmount ?? '');
  const [error, setError] = useState<FilterError | null>(null);

  const submit = () => {
    const result = HistoryFilterSchema.safeParse({
      ...draft,
      from: from || null,
      to: to || null,
      minAmount: min.trim() || null,
      maxAmount: max.trim() || null,
    });
    if (result.success) {
      setError(null);
      onApply(result.data);
      return;
    }
    const issue = result.error.issues[0];
    const field = issue?.path[0];
    // Custom issues are the cross-field checks (start after end, minimum above maximum).
    if (issue?.code === 'custom') setError(field === 'maxAmount' ? 'amounts' : 'dates');
    else setError(field === 'minAmount' || field === 'maxAmount' ? 'amount' : 'dates');
  };

  const checks = (
    legend: string,
    items: readonly { id: string; name: string }[],
    selected: readonly string[],
    onToggle: (id: string) => void,
  ) => (
    <fieldset className="field">
      <legend className="label">{legend}</legend>
      <div className="check-grid">
        {items.map((item) => (
          <label key={item.id} className="check">
            <input
              type="checkbox"
              checked={selected.includes(item.id)}
              onChange={() => onToggle(item.id)}
            />
            <span>{item.name}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
  const categoryList = (list: readonly FilterOption[] | undefined) => list ?? [];

  return (
    // Phase 2E (D1): shown inside the shared Sheet, which gives the title, Close and Escape.
    <div id="filter-sheet" className="filter-sheet" data-screen-id="S19">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        noValidate
      >
        <div className="field-row">
          <div className="field">
            <label className="label" htmlFor="filter-from">
              {t('filter.from')}
            </label>
            <input
              id="filter-from"
              className="input"
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
          </div>
          <div className="field">
            <label className="label" htmlFor="filter-to">
              {t('filter.to')}
            </label>
            <input
              id="filter-to"
              className="input"
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
            />
          </div>
        </div>
        <div className="field-row">
          <div className="field">
            <label className="label" htmlFor="filter-min">
              {t('filter.minAmount')}
            </label>
            <input
              id="filter-min"
              className="input"
              dir="ltr"
              inputMode="decimal"
              value={min}
              aria-describedby="filter-amount-hint"
              onChange={(e) => setMin(e.target.value)}
            />
          </div>
          <div className="field">
            <label className="label" htmlFor="filter-max">
              {t('filter.maxAmount')}
            </label>
            <input
              id="filter-max"
              className="input"
              dir="ltr"
              inputMode="decimal"
              value={max}
              aria-describedby="filter-amount-hint"
              onChange={(e) => setMax(e.target.value)}
            />
          </div>
        </div>
        <p id="filter-amount-hint" className="hint">
          {t('filter.amount.hint')}
        </p>

        {checks(
          t('filter.types'),
          TYPES.map((type) => ({ id: type, name: t(`tx.type.${type}`) })),
          draft.types,
          (id) => setDraft({ ...draft, types: toggle(draft.types, id as HistoryFilterType) }),
        )}
        {options.data &&
          checks(t('filter.wallets'), options.data.wallets, draft.walletIds, (id) =>
            setDraft({ ...draft, walletIds: toggle(draft.walletIds, id) }),
          )}
        {/* EP-052, D5: only when there is a choice. */}
        {options.data &&
          (options.data.currencies.length > 1 || draft.currencies.length > 0) &&
          checks(
            t('filter.currencies'),
            options.data.currencies.map((c) => ({ id: c, name: c })),
            draft.currencies,
            (id) =>
              setDraft({ ...draft, currencies: toggle(draft.currencies, id as CurrencyCode) }),
          )}
        {options.data &&
          checks(
            t('filter.categories'),
            [
              ...categoryList(options.data.categories.expense),
              ...categoryList(options.data.categories.income),
            ],
            draft.categoryIds,
            (id) => setDraft({ ...draft, categoryIds: toggle(draft.categoryIds, id) }),
          )}
        {/* EP-016: only once a person exists. */}
        {options.data &&
          (options.data.people.length > 0 || draft.personIds.length > 0) &&
          checks(
            t('filter.people'),
            options.data.people.map((p) => ({
              ...p,
              name: personDisplayName(p.name, p.id === options.data?.selfPersonId, language),
            })),
            draft.personIds,
            (id) => setDraft({ ...draft, personIds: toggle(draft.personIds, id) }),
          )}
        {/* EP-040 (D3): who expenses are for, with "Not attributed"; once a person exists. */}
        {options.data &&
          (options.data.people.length > 0 || draft.forPersonIds.length > 0) &&
          checks(
            t('filter.for'),
            [
              { id: NOT_ATTRIBUTED, name: t('family.notAttributed') },
              ...options.data.people.map((p) => ({
                id: p.id,
                name: personDisplayName(p.name, p.id === options.data?.selfPersonId, language),
              })),
            ],
            [...draft.forPersonIds, ...(draft.forNotAttributed ? [NOT_ATTRIBUTED] : [])],
            (id) =>
              id === NOT_ATTRIBUTED
                ? setDraft({ ...draft, forNotAttributed: !draft.forNotAttributed })
                : setDraft({ ...draft, forPersonIds: toggle(draft.forPersonIds, id) }),
          )}
        {/* EP-041: only once a card exists. */}
        {options.data &&
          (options.data.cards.length > 0 || draft.cardIds.length > 0) &&
          checks(t('filter.cards'), options.data.cards, draft.cardIds, (id) =>
            setDraft({ ...draft, cardIds: toggle(draft.cardIds, id) }),
          )}
        {/* EP-039: only once a tag or an event exists. */}
        {options.data &&
          (options.data.tags.length > 0 || draft.tagIds.length > 0) &&
          checks(t('filter.tags'), options.data.tags, draft.tagIds, (id) =>
            setDraft({ ...draft, tagIds: toggle(draft.tagIds, id) }),
          )}
        {options.data &&
          (options.data.events.length > 0 || draft.eventIds.length > 0) &&
          checks(t('filter.events'), options.data.events, draft.eventIds, (id) =>
            setDraft({ ...draft, eventIds: toggle(draft.eventIds, id) }),
          )}
        {/* EP-045: only once a merchant exists. */}
        {options.data &&
          (options.data.merchants.length > 0 || draft.merchantIds.length > 0) &&
          checks(t('filter.merchants'), options.data.merchants, draft.merchantIds, (id) =>
            setDraft({ ...draft, merchantIds: toggle(draft.merchantIds, id) }),
          )}
        {/* EP-059: only once an asset exists. */}
        {options.data &&
          (options.data.assets.length > 0 || draft.assetIds.length > 0) &&
          checks(t('filter.assets'), options.data.assets, draft.assetIds, (id) =>
            setDraft({ ...draft, assetIds: toggle(draft.assetIds, id) }),
          )}
        {checks(
          t('filter.priorities'),
          PRIORITIES.map((p) => ({
            id: p,
            name: p === 'none' ? t('filter.priority.none') : t(`priority.${p}`),
          })),
          draft.priorities,
          (id) =>
            setDraft({ ...draft, priorities: toggle(draft.priorities, id as PriorityFilter) }),
        )}

        {error && (
          <p className="field-error" role="alert">
            {t(ERROR_MESSAGES[error])}
          </p>
        )}
        <div className="actions filter-sheet-bar">
          <button
            type="button"
            className="button-secondary"
            onClick={() => {
              setDraft({
                ...draft,
                types: [],
                walletIds: [],
                categoryIds: [],
                priorities: [],
                currencies: [],
                personIds: [],
                tagIds: [],
                eventIds: [],
                merchantIds: [],
                assetIds: [],
                forPersonIds: [],
                forNotAttributed: false,
                cardIds: [],
                walletCash: null,
                debtRelated: false,
              });
              setFrom('');
              setTo('');
              setMin('');
              setMax('');
              setError(null);
            }}
          >
            {t('filter.reset')}
          </button>
          <button type="submit" className="button-primary">
            {t('filter.apply')}
          </button>
        </div>
      </form>
    </div>
  );
}
