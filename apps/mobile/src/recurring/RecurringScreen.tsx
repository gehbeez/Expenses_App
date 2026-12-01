import {
  pendingOccurrenceList,
  recurringRuleList,
  skipOccurrence,
  upcomingOccurrences,
  type PendingItem,
  type RecurringRuleRow,
  type RuleSort,
  type RuleStatusFilter,
  type UpcomingItem,
  type UpcomingRange,
} from '@expense-planner/application';
import { RADIUS, SPACE, TYPE, describeSchedule, formatLocalDate } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from '../components/Text.tsx';
import { useServices } from '../app-state/AppProvider.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { Button } from '../components/Button.tsx';
import { RecordActions, RecordRow } from '../components/ListRows.tsx';
import { CategoryIcon, EmptyState } from '../components/premium.tsx';
import { Card } from '../components/Card.tsx';
import { ChoiceList } from '../components/ChoiceList.tsx';
import { DateField } from '../components/DateField.tsx';
import { Field } from '../components/Field.tsx';
import { Screen } from '../components/Screen.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDates } from '../language/useDates.ts';
import { useTheme } from '../theme/useTheme.ts';
import { CalendarPanel } from './CalendarPanel.tsx';
import { confirmRoute, recMessage, recProblemOf, ruleEditorRoute, ruleRoute } from './parts.ts';
import { ScreenError } from '../components/ScreenError.tsx';
import { AlertText } from '../components/AlertText.tsx';

const STATUSES: readonly RuleStatusFilter[] = ['all', 'active', 'paused', 'completed', 'cancelled'];

/** S20 recurring transactions (EP-018): rules and pending dates; Upcoming (EP-032) as a tab. */
export function RecurringScreen() {
  const { t } = useLanguage();
  const router = useRouter();
  // Home's "Coming up" opens the Upcoming tab (EP-056).
  const { tab: asked, at } = useLocalSearchParams<{ tab?: string; at?: string }>();
  const [tab, setTab] = useState<'rules' | 'upcoming' | 'calendar'>(
    asked === 'upcoming' || asked === 'calendar' ? asked : 'rules',
  );
  // S20 may already be open in the More stack: a new link still chooses its tab.
  useEffect(() => {
    if (asked === 'upcoming' || asked === 'calendar') setTab(asked);
  }, [asked, at]);
  return (
    <Screen title={t('screen.S20')} testID="screen-S20">
      <View style={styles.actions}>
        <Button
          label={t('rec.add')}
          testID="rec-add"
          onPress={() => router.push(ruleEditorRoute())}
        />
      </View>
      <ChoiceList
        label={t('screen.S20')}
        choices={[
          { value: 'rules', label: t('rec.tab.rules') },
          { value: 'upcoming', label: t('rec.tab.upcoming') },
          { value: 'calendar', label: t('rec.tab.calendar') },
        ]}
        value={tab}
        onChange={(v) => setTab(v as 'rules' | 'upcoming' | 'calendar')}
        testID="rec-tab"
      />
      {tab === 'rules' ? (
        <RulesPanel />
      ) : tab === 'upcoming' ? (
        <UpcomingPanel />
      ) : (
        <CalendarPanel />
      )}
    </Screen>
  );
}

function RulesPanel() {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const colors = useTheme();
  const [text, setText] = useState('');
  const [status, setStatus] = useState<RuleStatusFilter>('all');
  const [sort, setSort] = useState<RuleSort>('next');
  const rules = useQuery({
    queryKey: ['recurring', 'rules', text, status, sort],
    queryFn: () => recurringRuleList(deps, active, { text, status, sort }),
  });
  const pending = useQuery({
    queryKey: ['recurring', 'pending'],
    queryFn: () => pendingOccurrenceList(deps, active),
  });
  const searching = text.trim() !== '' || status !== 'all';
  return (
    <>
      <Text style={[styles.caption, { color: colors.textMuted }]}>{t('rec.hint')}</Text>
      {pending.data && pending.data.length > 0 && (
        <View testID="rec-waiting">
          <Card title={t('rec.waiting')}>
            {pending.data.map((item) => (
              <PendingRow key={item.occurrence.id} item={item} />
            ))}
          </Card>
        </View>
      )}
      <Field label={t('rec.search')} value={text} onChangeText={setText} testID="rec-search" />
      <ChoiceList
        label={t('rec.status')}
        choices={STATUSES.map((s) => ({ value: s, label: t(`rec.status.${s}`) }))}
        value={status}
        onChange={(v) => setStatus(v as RuleStatusFilter)}
        testID="rec-status"
      />
      <ChoiceList
        label={t('rec.sort')}
        choices={[
          { value: 'next', label: t('rec.sort.next') },
          { value: 'name', label: t('rec.sort.name') },
        ]}
        value={sort}
        onChange={(v) => setSort(v as RuleSort)}
        testID="rec-sort"
      />
      {rules.isPending ? (
        <Text style={{ color: colors.textMuted }}>{t('common.loading')}</Text>
      ) : rules.isError ? (
        <ScreenError message={t('error.generic')} onRetry={() => void rules.refetch()} />
      ) : rules.data.length === 0 ? (
        // The screen's Add button is the one action (EP-093), so the empty state names none.
        <View testID="rules-empty">
          <EmptyState
            icon={searching ? 'search' : 'recurring'}
            title={searching ? t('rec.noResults') : t('rec.empty')}
          />
        </View>
      ) : (
        rules.data.map((row) => <RuleRow key={row.rule.id} row={row} />)
      )}
    </>
  );
}

function RuleRow({ row }: { row: RecurringRuleRow }) {
  const { language, t } = useLanguage();
  const dates = useDates();
  const colors = useTheme();
  const router = useRouter();
  const d = row.version.defaults;
  const details = [t(`tx.type.${d.type}`), row.walletName, row.categoryName].filter(Boolean);
  const badges = [t(`rec.status.${row.status}`), t(`rec.mode.${row.rule.postingMode}`)];
  if (row.pending > 0) badges.push(t('rec.waitingCount', { count: String(row.pending) }));
  const amount = row.currency ? (
    <AmountText
      size="body"
      money={{ currency: row.currency, amountMinor: d.amountMinor }}
      {...(d.type === 'transfer' ? {} : { kind: d.type })}
    />
  ) : undefined;
  return (
    <RecordRow
      testID={`rule-${row.rule.title}`}
      icon={<CategoryIcon icon="recurring" />}
      title={row.rule.title}
      amount={amount}
      onPress={() => router.push(ruleRoute(row.rule.id))}
      meta={[
        details.join(' · '),
        describeSchedule(row.version.schedule, language),
        <Text
          key="status"
          style={[styles.caption, { color: colors.text }]}
          testID={`rule-status-${row.rule.title}`}
        >
          {badges.join(' · ')}
        </Text>,
        `${row.next ? t('rec.next', { date: formatLocalDate(row.next, language, dates) }) : t('rec.noNext')}${
          row.remaining !== null ? ` · ${t('rec.remaining', { count: String(row.remaining) })}` : ''
        }`,
      ]}
    />
  );
}

/** A pending occurrence: confirm on S04 once due, or skip. */
function PendingRow({ item }: { item: PendingItem }) {
  const { deps, active } = useServices();
  const { language, t } = useLanguage();
  const dates = useDates();
  const colors = useTheme();
  const router = useRouter();
  const [problem, setProblem] = useState<string | null>(null);
  const date = formatLocalDate(item.occurrence.scheduledDate, language, dates);
  const key = `${item.title}-${item.occurrence.scheduledDate}`;
  return (
    <RecordRow
      testID={`pending-${key}`}
      icon={<CategoryIcon icon="recurring" />}
      title={item.title}
      amount={
        item.currency ? (
          <AmountText
            size="body"
            money={{ currency: item.currency, amountMinor: item.amountMinor }}
            {...(item.type === 'transfer' ? {} : { kind: item.type })}
          />
        ) : undefined
      }
      meta={[[date, item.walletName, item.categoryName].filter(Boolean).join(' · ')]}
    >
      {item.blockedReason && (
        <Text style={[styles.caption, { color: colors.expense }]}>
          {t(`rec.blocked.${item.blockedReason}`)}
        </Text>
      )}
      <RecordActions>
        {item.due ? (
          <Button
            size="compact"
            label={t('rec.review')}
            testID={`review-${key}`}
            onPress={() => router.push(confirmRoute(item.occurrence.id))}
          />
        ) : (
          <Text style={[styles.caption, { color: colors.textMuted }]}>{t('rec.notDue')}</Text>
        )}
        <Button
          kind="secondary"
          size="compact"
          label={t('rec.skip')}
          testID={`skip-${key}`}
          onPress={() => {
            setProblem(null);
            skipOccurrence(deps, active, item.occurrence.id).catch((e: unknown) =>
              setProblem(t(recMessage(recProblemOf(e)))),
            );
          }}
        />
      </RecordActions>
      {problem && <AlertText style={{ color: colors.expense }}>{problem}</AlertText>}
    </RecordRow>
  );
}

function UpcomingPanel() {
  const { deps, active } = useServices();
  const { language, t } = useLanguage();
  const colors = useTheme();
  const [choice, setChoice] = useState<'7' | '30' | 'custom'>('7');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [custom, setCustom] = useState<{ from: string; to: string } | null>(null);
  const range: UpcomingRange | null =
    choice === 'custom' ? custom : { days: choice === '7' ? 7 : 30 };
  const view = useQuery({
    queryKey: ['recurring', 'upcoming', range],
    queryFn: () => upcomingOccurrences(deps, active, range as UpcomingRange),
    enabled: range !== null,
  });
  return (
    <View testID="upcoming">
      <ChoiceList
        label={t('up.range')}
        choices={[
          { value: '7', label: t('up.7') },
          { value: '30', label: t('up.30') },
          { value: 'custom', label: t('up.custom') },
        ]}
        value={choice}
        onChange={(v) => setChoice(v as '7' | '30' | 'custom')}
        testID="up-range"
      />
      {choice === 'custom' && (
        <>
          <DateField label={t('filter.from')} value={from} onChange={setFrom} testID="up-from" />
          <DateField label={t('filter.to')} value={to} onChange={setTo} testID="up-to" />
          <View style={styles.actions}>
            <Button
              label={t('home.apply')}
              testID="up-apply"
              onPress={() => setCustom({ from, to })}
            />
          </View>
        </>
      )}
      {range === null ? null : view.isPending ? (
        <Text style={{ color: colors.textMuted }}>{t('common.loading')}</Text>
      ) : view.isError ? (
        <ScreenError
          message={t(recMessage(recProblemOf(view.error)))}
          onRetry={() => void view.refetch()}
        />
      ) : (
        <>
          <View testID="expected">
            <Card title={t('up.expected')}>
              {view.data.totals.length === 0 && (
                <Text style={{ color: colors.textMuted }}>{t('up.empty')}</Text>
              )}
              {view.data.totals.map((total) => (
                <View key={total.currency} style={styles.gap}>
                  <View style={styles.inline}>
                    <Text style={{ color: colors.text }}>{t('up.expectedIncome')}</Text>
                    <AmountText
                      money={{ currency: total.currency, amountMinor: total.incomeMinor }}
                      kind="income"
                    />
                  </View>
                  <View style={styles.inline} testID={`expected-expense-${total.currency}`}>
                    <Text style={{ color: colors.text }}>{t('up.expectedExpense')}</Text>
                    <AmountText
                      money={{ currency: total.currency, amountMinor: total.expenseMinor }}
                      kind="expense"
                    />
                  </View>
                </View>
              ))}
              <Text style={[styles.caption, { color: colors.textMuted }]}>{t('up.note')}</Text>
            </Card>
          </View>
          {view.data.overdue.length > 0 && (
            <Card title={t('up.overdue')}>
              {view.data.overdue.map((item) => (
                <PendingRow key={item.occurrence.id} item={item} />
              ))}
            </Card>
          )}
          {view.data.items.length === 0 ? (
            <EmptyState icon="calendar" title={t('up.empty')} />
          ) : (
            view.data.items.map((item) => (
              <UpcomingRow key={`${item.ruleId}/${item.date}`} item={item} />
            ))
          )}
          <Text style={[styles.caption, { color: colors.textMuted }]}>
            {formatLocalDate(view.data.from, language)} – {formatLocalDate(view.data.to, language)}
          </Text>
        </>
      )}
    </View>
  );
}

function UpcomingRow({ item }: { item: UpcomingItem }) {
  const { language, t } = useLanguage();
  const dates = useDates();
  return (
    <RecordRow
      testID={`upcoming-${item.title}-${item.date}`}
      icon={<CategoryIcon icon="calendar" />}
      title={item.title}
      amount={
        item.currency ? (
          <AmountText
            size="body"
            money={{ currency: item.currency, amountMinor: item.amountMinor }}
            {...(item.type === 'transfer' ? {} : { kind: item.type })}
          />
        ) : undefined
      }
      meta={[
        [formatLocalDate(item.date, language, dates), item.walletName, item.categoryName]
          .filter(Boolean)
          .join(' · '),
        `${
          item.pending
            ? t('rec.occ.pending')
            : t(item.postingMode === 'automatic' ? 'up.automatic' : 'up.asksFirst')
        }${item.crossCurrency ? ` · ${t('up.arrivingLater')}` : ''}`,
      ]}
    />
  );
}

const styles = StyleSheet.create({
  row: {
    marginTop: SPACE.sm,
    padding: SPACE.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.md,
    gap: 2,
  },
  pending: { gap: 2, paddingVertical: SPACE.xs },
  inline: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: SPACE.sm,
  },
  gap: { gap: SPACE.xs },
  title: { flexShrink: 1, fontSize: TYPE.label.size, fontWeight: '600' },
  caption: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
  empty: { marginTop: SPACE.lg, fontSize: TYPE.body.size },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm, marginTop: SPACE.sm },
});
