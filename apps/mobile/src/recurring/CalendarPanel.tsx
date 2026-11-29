import { calendarToday, calendarView, type CalendarItem } from '@expense-planner/application';
import {
  MIN_TOUCH_TARGET,
  RADIUS,
  SPACE,
  TYPE,
  formatLocalDate,
  formatMonth,
  formatWeekdayShort,
  type MessageKey,
} from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useServices } from '../app-state/AppProvider.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { RecordRow } from '../components/ListRows.tsx';
import { CategoryIcon } from '../components/premium.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { Text } from '../components/Text.tsx';
import { debtRoute } from '../debts/parts.ts';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDates } from '../language/useDates.ts';
import { useTheme } from '../theme/useTheme.ts';
import { recMessage, recProblemOf, ruleRoute } from './parts.ts';

// S20 Calendar (EP-033): a month grid of scheduled, generated and due items. It records nothing
// and has no totals of its own. Rows run in the reading direction, so Arabic mirrors.

const KIND_LABEL: Record<CalendarItem['kind'], MessageKey> = {
  scheduled: 'cal.kind.scheduled',
  pending: 'rec.occ.pending',
  posted: 'rec.occ.posted',
  skipped: 'rec.occ.skipped',
  debt: 'cal.kind.debt',
};

const shift = (at: { year: number; month: number }, by: number) => {
  const index = at.year * 12 + (at.month - 1) + by;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
};

export function CalendarPanel() {
  const { deps, active } = useServices();
  const { language, t } = useLanguage();
  const dates = useDates();
  const colors = useTheme();
  const [at, setAt] = useState(() => calendarToday(deps, active));
  const [chosen, setChosen] = useState<string | null>(null);
  const view = useQuery({
    queryKey: ['recurring', 'calendar', at.year, at.month],
    queryFn: () => calendarView(deps, active, at),
    retry: false,
  });
  const byDate = useMemo(() => {
    const map = new Map<string, CalendarItem[]>();
    for (const item of view.data?.items ?? []) {
      map.set(item.date, [...(map.get(item.date) ?? []), item]);
    }
    return map;
  }, [view.data]);
  if (view.isPending) return <Text style={{ color: colors.textMuted }}>{t('common.loading')}</Text>;
  if (view.isError) {
    return (
      <ScreenError
        message={t(recMessage(recProblemOf(view.error)))}
        onRetry={() => void view.refetch()}
      />
    );
  }
  const data = view.data;
  const prefix = `${String(data.year)}-${String(data.month).padStart(2, '0')}`;
  const monthText = formatMonth(prefix, language);
  const inMonth = data.today.startsWith(prefix);
  const selected = chosen ?? (inMonth ? data.today : null);
  const items = selected ? (byDate.get(selected) ?? []) : [];
  const go = (next: { year: number; month: number }) => {
    setAt(next);
    setChosen(null);
  };
  return (
    <View testID="calendar" style={styles.gap}>
      <View style={styles.nav}>
        <Button
          kind="secondary"
          size="compact"
          label={t('cal.previous')}
          disabled={!data.hasPrevious}
          testID="cal-previous"
          onPress={() => go(shift(at, -1))}
        />
        <Text
          accessibilityRole="header"
          accessibilityLiveRegion="polite"
          testID="cal-month"
          style={[styles.month, { color: colors.text }]}
        >
          {monthText}
        </Text>
        <Button
          kind="secondary"
          size="compact"
          label={t('cal.next')}
          disabled={!data.hasNext}
          testID="cal-next"
          onPress={() => go(shift(at, 1))}
        />
      </View>
      {!inMonth && (
        <Button
          kind="secondary"
          size="compact"
          label={t('cal.today')}
          testID="cal-today"
          onPress={() => go(calendarToday(deps, active))}
        />
      )}
      <View accessibilityLabel={t('cal.grid', { month: monthText })}>
        <View style={styles.week} importantForAccessibility="no-hide-descendants">
          {data.weeks[0]?.map((_, i) => (
            <Text key={i} style={[styles.weekday, { color: colors.textMuted }]}>
              {formatWeekdayShort((data.weekStart + i) % 7, language)}
            </Text>
          ))}
        </View>
        {data.weeks.map((week, w) => (
          <View key={w} style={styles.week}>
            {week.map((date, d) => {
              if (date === null) return <View key={d} style={styles.cell} />;
              const count = byDate.get(date)?.length ?? 0;
              const isSelected = selected === date;
              const isToday = date === data.today;
              return (
                <Pressable
                  key={d}
                  testID={`cal-day-${date}`}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected }}
                  accessibilityLabel={t('cal.day', {
                    date: formatLocalDate(date, language, dates),
                    count: String(count),
                  })}
                  onPress={() => setChosen(date)}
                  style={[
                    styles.cell,
                    styles.day,
                    {
                      borderColor: isToday ? colors.primary : colors.border,
                      borderWidth: isToday ? 2 : StyleSheet.hairlineWidth,
                      backgroundColor: isSelected ? colors.accent : colors.surface,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: isSelected ? colors.onAccent : colors.text,
                      fontWeight: isSelected || isToday ? '700' : '400',
                    }}
                  >
                    {Number(date.slice(8, 10))}
                  </Text>
                  {count > 0 && (
                    <View
                      style={[
                        styles.mark,
                        { backgroundColor: isSelected ? colors.onAccent : colors.text },
                      ]}
                    />
                  )}
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>
      {selected === null ? (
        <Text style={[styles.caption, { color: colors.textMuted }]}>{t('cal.hint')}</Text>
      ) : (
        <View testID="cal-day">
          <Card title={formatLocalDate(selected, language, dates)}>
            {items.length === 0 ? (
              <Text style={{ color: colors.textMuted }}>{t('cal.empty')}</Text>
            ) : (
              items.map((item, i) => <CalendarRow key={String(i)} item={item} />)
            )}
          </Card>
        </View>
      )}
    </View>
  );
}

function CalendarRow({ item }: { item: CalendarItem }) {
  const { t } = useLanguage();
  const router = useRouter();
  const title =
    item.kind === 'debt'
      ? t(item.direction === 'receivable' ? 'reminder.title.owed' : 'reminder.title.owe', {
          name: item.title,
        })
      : item.title;
  return (
    <RecordRow
      testID={`cal-row-${item.kind}`}
      icon={<CategoryIcon icon={item.kind === 'debt' ? 'bank' : 'recurring'} />}
      title={title}
      amount={
        item.currency !== null && item.amountMinor !== null ? (
          <AmountText
            size="body"
            money={{ currency: item.currency, amountMinor: item.amountMinor }}
            {...(item.type === 'income' || item.type === 'expense' ? { kind: item.type } : {})}
          />
        ) : undefined
      }
      meta={[t(KIND_LABEL[item.kind])]}
      onPress={() => {
        if (item.debtId) router.push(debtRoute(item.debtId));
        else if (item.ruleId) router.push(ruleRoute(item.ruleId));
      }}
    />
  );
}

const styles = StyleSheet.create({
  gap: { gap: SPACE.sm, marginTop: SPACE.sm },
  nav: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm, flexWrap: 'wrap' },
  month: {
    flexGrow: 1,
    flexBasis: 100,
    textAlign: 'center',
    fontSize: TYPE.label.size,
    fontWeight: '600',
  },
  week: { flexDirection: 'row', gap: 2, marginTop: 2 },
  weekday: { flex: 1, textAlign: 'center', fontSize: TYPE.caption.size },
  cell: { flex: 1, minHeight: MIN_TOUCH_TARGET },
  day: { alignItems: 'center', justifyContent: 'center', borderRadius: RADIUS.sm },
  mark: { width: 6, height: 6, borderRadius: 3, marginTop: 2 },
  caption: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
});
