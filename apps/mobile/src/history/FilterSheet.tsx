import { historyFilterOptions } from '@expense-planner/application';
import {
  HistoryFilterSchema,
  type CurrencyCode,
  type HistoryFilter,
  type HistoryFilterType,
  type PriorityFilter,
} from '@expense-planner/contracts';
import { SPACE, TYPE, type MessageKey, personDisplayName } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useServices } from '../app-state/AppProvider.tsx';
import { Button } from '../components/Button.tsx';
import { CheckList } from '../components/CheckList.tsx';
import { DateField } from '../components/DateField.tsx';
import { Field } from '../components/Field.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useTheme } from '../theme/useTheme.ts';
import { AlertText } from '../components/AlertText.tsx';
import { Sheet } from '../components/selectors.tsx';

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
 * S19 search and filter sheet (EP-011); nothing applies until "Apply". It opens in the
 * shared Sheet (Phase 2E, D1), with Reset and Apply kept in view at its bottom.
 */
/** The For facet's "Not attributed" choice, apart from people's ids. */
const NOT_ATTRIBUTED = 'not-attributed';

export function FilterSheet({
  open,
  filter,
  onApply,
  onClose,
}: {
  open: boolean;
  filter: HistoryFilter;
  onApply: (filter: HistoryFilter) => void;
  onClose: () => void;
}) {
  const { active } = useServices();
  const { language, t } = useLanguage();
  const colors = useTheme();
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
    if (issue?.code === 'custom') setError(field === 'maxAmount' ? 'amounts' : 'dates');
    else setError(field === 'minAmount' || field === 'maxAmount' ? 'amount' : 'dates');
  };

  const footer = (
    <View style={styles.bar}>
      <Button label={t('filter.apply')} onPress={submit} testID="filter-apply" />
      <Button
        kind="secondary"
        label={t('filter.reset')}
        testID="filter-reset"
        onPress={() => {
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
      />
    </View>
  );
  return (
    <Sheet open={open} title={t('screen.S19')} onClose={onClose} footer={footer}>
      <View testID="screen-S19">
        <DateField label={t('filter.from')} value={from} onChange={setFrom} testID="filter-from" />
        <DateField label={t('filter.to')} value={to} onChange={setTo} testID="filter-to" />
        <Field
          label={t('filter.minAmount')}
          value={min}
          onChangeText={setMin}
          keyboardType="decimal-pad"
          ltr
          testID="filter-min"
        />
        <Field
          label={t('filter.maxAmount')}
          hint={t('filter.amount.hint')}
          value={max}
          onChangeText={setMax}
          keyboardType="decimal-pad"
          ltr
          testID="filter-max"
        />
        <CheckList
          label={t('filter.types')}
          items={TYPES.map((type) => ({ value: type, label: t(`tx.type.${type}`) }))}
          selected={draft.types}
          onToggle={(v) =>
            setDraft({ ...draft, types: toggle(draft.types, v as HistoryFilterType) })
          }
          testID="filter-type"
        />
        {options.data && (
          <CheckList
            label={t('filter.wallets')}
            items={options.data.wallets.map((w) => ({ value: w.id, label: w.name }))}
            selected={draft.walletIds}
            onToggle={(v) => setDraft({ ...draft, walletIds: toggle(draft.walletIds, v) })}
            testID="filter-wallet"
          />
        )}
        {/* EP-052, D5: only when there is a choice. */}
        {options.data && (options.data.currencies.length > 1 || draft.currencies.length > 0) && (
          <CheckList
            label={t('filter.currencies')}
            items={options.data.currencies.map((c) => ({ value: c, label: c }))}
            selected={draft.currencies}
            onToggle={(v) =>
              setDraft({ ...draft, currencies: toggle(draft.currencies, v as CurrencyCode) })
            }
            testID="filter-currency"
          />
        )}
        {options.data && (
          <CheckList
            label={t('filter.categories')}
            items={[...options.data.categories.expense, ...options.data.categories.income].map(
              (c) => ({ value: c.id, label: c.name }),
            )}
            selected={draft.categoryIds}
            onToggle={(v) => setDraft({ ...draft, categoryIds: toggle(draft.categoryIds, v) })}
            testID="filter-category"
          />
        )}
        {/* EP-040 (D3): who expenses are for, with "Not attributed"; once a person exists. */}
        {options.data && (options.data.people.length > 0 || draft.forPersonIds.length > 0) && (
          <CheckList
            label={t('filter.for')}
            items={[
              { value: NOT_ATTRIBUTED, label: t('family.notAttributed') },
              ...options.data.people.map((o) => ({
                value: o.id,
                label: personDisplayName(o.name, o.id === options.data?.selfPersonId, language),
              })),
            ]}
            selected={[...draft.forPersonIds, ...(draft.forNotAttributed ? [NOT_ATTRIBUTED] : [])]}
            onToggle={(v) =>
              v === NOT_ATTRIBUTED
                ? setDraft({ ...draft, forNotAttributed: !draft.forNotAttributed })
                : setDraft({ ...draft, forPersonIds: toggle(draft.forPersonIds, v) })
            }
            testID="filter-for"
          />
        )}
        {/* EP-041: only once a card exists. */}
        {options.data && (options.data.cards.length > 0 || draft.cardIds.length > 0) && (
          <CheckList
            label={t('filter.cards')}
            items={options.data.cards.map((o) => ({ value: o.id, label: o.name }))}
            selected={draft.cardIds}
            onToggle={(v) => setDraft({ ...draft, cardIds: toggle(draft.cardIds, v) })}
            testID="filter-card"
          />
        )}
        {/* EP-039: only once a tag or an event exists. */}
        {options.data && (options.data.tags.length > 0 || draft.tagIds.length > 0) && (
          <CheckList
            label={t('filter.tags')}
            items={options.data.tags.map((o) => ({ value: o.id, label: o.name }))}
            selected={draft.tagIds}
            onToggle={(v) => setDraft({ ...draft, tagIds: toggle(draft.tagIds, v) })}
            testID="filter-tag"
          />
        )}
        {options.data && (options.data.events.length > 0 || draft.eventIds.length > 0) && (
          <CheckList
            label={t('filter.events')}
            items={options.data.events.map((o) => ({ value: o.id, label: o.name }))}
            selected={draft.eventIds}
            onToggle={(v) => setDraft({ ...draft, eventIds: toggle(draft.eventIds, v) })}
            testID="filter-event"
          />
        )}
        {/* EP-045: only once a merchant exists. */}
        {options.data && (options.data.merchants.length > 0 || draft.merchantIds.length > 0) && (
          <CheckList
            label={t('filter.merchants')}
            items={options.data.merchants.map((o) => ({ value: o.id, label: o.name }))}
            selected={draft.merchantIds}
            onToggle={(v) => setDraft({ ...draft, merchantIds: toggle(draft.merchantIds, v) })}
            testID="filter-merchant"
          />
        )}
        {/* EP-059: only once an asset exists. */}
        {options.data && (options.data.assets.length > 0 || draft.assetIds.length > 0) && (
          <CheckList
            label={t('filter.assets')}
            items={options.data.assets.map((o) => ({ value: o.id, label: o.name }))}
            selected={draft.assetIds}
            onToggle={(v) => setDraft({ ...draft, assetIds: toggle(draft.assetIds, v) })}
            testID="filter-asset"
          />
        )}
        {/* EP-016: only once a person exists. */}
        {options.data && (options.data.people.length > 0 || draft.personIds.length > 0) && (
          <CheckList
            label={t('filter.people')}
            items={options.data.people.map((p) => ({
              value: p.id,
              label: personDisplayName(p.name, p.id === options.data?.selfPersonId, language),
            }))}
            selected={draft.personIds}
            onToggle={(v) => setDraft({ ...draft, personIds: toggle(draft.personIds, v) })}
            testID="filter-person"
          />
        )}
        <CheckList
          label={t('filter.priorities')}
          items={PRIORITIES.map((p) => ({
            value: p,
            label: p === 'none' ? t('filter.priority.none') : t(`priority.${p}`),
          }))}
          selected={draft.priorities}
          onToggle={(v) =>
            setDraft({ ...draft, priorities: toggle(draft.priorities, v as PriorityFilter) })
          }
          testID="filter-priority"
        />
        {error && (
          <AlertText style={[styles.error, { color: colors.expense }]}>
            {t(ERROR_MESSAGES[error])}
          </AlertText>
        )}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  error: { fontSize: TYPE.label.size, marginTop: SPACE.md },
  bar: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm },
});
