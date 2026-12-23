// Dashboard framework v2 (Batch 14, PR 14-3): the period, custom range and currency choices that
// S10, S21 and S23 each drew on their own, now one component. Test ids, labels and order are each
// screen's own, passed in, so a screen moved onto it looks and reads as before.
import { customPeriodOf, type DashboardFilters } from '@expense-planner/application';
import type { CurrencyCode } from '@expense-planner/contracts';
import type { Period } from '@expense-planner/domain';
import { SPACE } from '@expense-planner/ui';
import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useTheme } from '../theme/useTheme.ts';
import { AlertText } from './AlertText.tsx';
import { Button } from './Button.tsx';
import { ChoiceList } from './ChoiceList.tsx';
import { DateField } from './DateField.tsx';

export interface DashboardFilterBarProps<K extends string> {
  /** Prefix of every control's test id: `${testIdPrefix}-range`, `-currency`, `-from`, `-to`. */
  testIdPrefix: string;
  filters: DashboardFilters<K>;
  onChange: (next: DashboardFilters<K>) => void;
  /** The presets in order, `custom` last. */
  ranges: readonly (K | 'custom')[];
  rangeLabel: string;
  rangeText: (range: K | 'custom') => string;
  /** The period the current filters stand for; a custom range starts from it. */
  period: Period | null;
  currencies: readonly CurrencyCode[];
  currency: CurrencyCode | null;
  currencyLabel: string;
  applyLabel: string;
  /** S21 and S23 name their Apply button; S10's has no test id. */
  applyTestID?: string;
  /** False hides the period choice (S21 and S23 before their data loads). */
  controlsShown?: boolean;
  /** Choices of the screen's own, after the custom dates (S10's trend unit). */
  children?: ReactNode;
}

export function DashboardFilterBar<K extends string>(props: DashboardFilterBarProps<K>) {
  const { t } = useLanguage();
  const colors = useTheme();
  const { filters, onChange, testIdPrefix: prefix, period } = props;
  const custom = customPeriodOf(filters.range);
  const [from, setFrom] = useState(custom?.from ?? '');
  const [to, setTo] = useState(custom?.to ?? '');
  // A custom range read from the route (a link, Back) fills the date fields.
  const customFrom = custom?.from;
  const customTo = custom?.to;
  useEffect(() => {
    if (customFrom !== undefined && customTo !== undefined) {
      setFrom(customFrom);
      setTo(customTo);
    }
  }, [customFrom, customTo]);
  return (
    <>
      {props.controlsShown !== false && (
        <ChoiceList
          label={props.rangeLabel}
          choices={props.ranges.map((r) => ({ value: r, label: props.rangeText(r) }))}
          value={filters.range.kind}
          onChange={(v) => {
            const kind = v as K | 'custom';
            if (kind === 'custom') {
              if (period === null) return;
              setFrom(period.from);
              setTo(period.to);
              onChange({ ...filters, range: { kind: 'custom', period } });
            } else onChange({ ...filters, range: { kind } });
          }}
          testID={`${prefix}-range`}
        />
      )}
      {custom && (
        <View>
          <DateField
            label={t('filter.from')}
            value={from}
            onChange={setFrom}
            testID={`${prefix}-from`}
          />
          <DateField label={t('filter.to')} value={to} onChange={setTo} testID={`${prefix}-to`} />
          {from > to && (
            <AlertText style={{ color: colors.expense }}>{t('home.error.dates')}</AlertText>
          )}
          <View style={styles.actions}>
            <Button
              kind="secondary"
              label={props.applyLabel}
              disabled={!from || !to || from > to}
              onPress={() =>
                onChange({ ...filters, range: { kind: 'custom', period: { from, to } } })
              }
              {...(props.applyTestID === undefined ? {} : { testID: props.applyTestID })}
            />
          </View>
        </View>
      )}
      {props.children}
      {props.controlsShown !== false && props.currencies.length > 1 && (
        <ChoiceList
          label={props.currencyLabel}
          choices={props.currencies.map((c) => ({ value: c, label: c }))}
          value={props.currency ?? ''}
          onChange={(c) => onChange({ ...filters, currency: c as CurrencyCode })}
          testID={`${prefix}-currency`}
        />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm, marginTop: SPACE.md },
});
