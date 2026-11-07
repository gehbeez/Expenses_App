import {
  expenseHistoryTypes,
  dashboard,
  dismissChecklist,
  historyFilterToParams,
  type Checklist,
  type DashboardPeriod,
  type DashboardView,
} from '@expense-planner/application';
import {
  EMPTY_HISTORY_FILTER,
  type CurrencyCode,
  type HistoryFilter,
} from '@expense-planner/contracts';
import {
  RADIUS,
  SPACE,
  TYPE,
  formatAmount,
  formatLocalDate,
  toIsolatedText,
} from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useActiveProfile, useServices } from '../app-state/AppProvider.tsx';
import { RecurringNotice } from '../recurring/CatchUp.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { RefundLines } from '../refunds/RefundLines.tsx';
import { useTheme } from '../theme/useTheme.ts';
import { AmountText } from './AmountText.tsx';
import { Button } from './Button.tsx';
import { Card } from './Card.tsx';
import { ChoiceList } from './ChoiceList.tsx';
import { DateField } from './DateField.tsx';
import { Screen } from './Screen.tsx';
import { ScreenError } from './ScreenError.tsx';
import { AlertText } from './AlertText.tsx';
import { IncompleteNotice } from './IncompleteNotice.tsx';

/** S02 home dashboard (EP-012); same use case and rules as the web. */
export function HomeScreen() {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const colors = useTheme();
  const { session } = useActiveProfile();
  const profile = useQuery({ queryKey: ['profile'], queryFn: () => session.profiles.get() });
  const [period, setPeriod] = useState<DashboardPeriod>({ kind: 'month' });
  const [currency, setCurrency] = useState<CurrencyCode | null>(null);
  const view = useQuery({
    queryKey: ['dashboard', period, currency],
    queryFn: () => dashboard(deps, active, period, currency),
    // Keep the previous summary on screen while another period or currency loads.
    placeholderData: (previous) => previous,
  });
  const name = profile.data?.name;
  return (
    <Screen title={t('screen.S02')} testID="screen-S02">
      <IncompleteNotice count={view.data?.unreadable} />
      {name && (
        <Text style={[styles.greeting, { color: colors.text }]}>
          {t('home.greeting', { name })}
        </Text>
      )}
      <RecurringNotice />
      {view.isPending ? (
        <Text style={{ color: colors.textMuted }}>{t('common.loading')}</Text>
      ) : view.isError ? (
        <ScreenError message={t('error.generic')} onRetry={() => void view.refetch()} />
      ) : view.data.checklist.visible ? (
        <ChecklistCard checklist={view.data.checklist} />
      ) : view.data.summary === null ? (
        <Text style={{ color: colors.textMuted }}>{t('home.empty')}</Text>
      ) : (
        <Summary view={view.data} period={period} onPeriod={setPeriod} onCurrency={setCurrency} />
      )}
    </Screen>
  );
}

const STEP_ROUTES = { wallet: '/wallets/new', expense: '/add', budget: '/budget' } as const;

function ChecklistCard({ checklist }: { checklist: Checklist }) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  return (
    <View testID="checklist">
      <Card title={t('home.checklist.title')}>
        {checklist.steps.map((step, i) => (
          <Pressable
            key={step.id}
            accessibilityRole="link"
            accessibilityState={{ checked: step.done }}
            testID={`step-${step.id}`}
            onPress={() => router.push(STEP_ROUTES[step.id])}
            style={styles.step}
          >
            <Text style={[styles.body, { color: colors.text, flex: 1 }]}>
              {`${i + 1}. ${t(`home.checklist.${step.id}`)}`}
            </Text>
            <Text style={{ color: step.done ? colors.income : colors.textMuted }}>
              {step.done ? `✓ ${t('home.checklist.done')}` : t('home.checklist.todo')}
            </Text>
          </Pressable>
        ))}
        <Button
          kind="secondary"
          label={t('home.checklist.dismiss')}
          onPress={() => void dismissChecklist(deps, active)}
          testID="checklist-dismiss"
        />
      </Card>
    </View>
  );
}

function Bar({ value, max, color }: { value: number; max: number; color: string }) {
  // A negative amount (refunds above expenses, ADR-025) has no share to draw.
  if (value <= 0) return null;
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.bar,
        { backgroundColor: color, width: `${Math.max(1, Math.round((value / max) * 100))}%` },
      ]}
    />
  );
}

function Summary({
  view,
  period,
  onPeriod,
  onCurrency,
}: {
  view: DashboardView;
  period: DashboardPeriod;
  onPeriod: (p: DashboardPeriod) => void;
  onCurrency: (c: CurrencyCode) => void;
}) {
  const { language, t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const s = view.summary!;
  const money = (amountMinor: number) => ({ currency: s.currency, amountMinor });
  const text = (amountMinor: number) => toIsolatedText(formatAmount(money(amountMinor), language));
  const open = (f: Partial<HistoryFilter>) =>
    router.push({
      pathname: '/more/transactions',
      params: historyFilterToParams({
        ...EMPTY_HISTORY_FILTER,
        from: s.period.from,
        to: s.period.to,
        ...f,
      }),
    });
  const [from, setFrom] = useState(s.period.from);
  const [to, setTo] = useState(s.period.to);
  const [expanded, setExpanded] = useState<string | null>(null);
  const maxCategory = Math.max(1, ...s.expenseCategories.map((c) => c.totalMinor));
  const maxPriority = Math.max(1, ...s.priorities.map((p) => p.totalMinor));
  const empty = s.incomeMinor === 0 && s.grossExpenseMinor === 0 && s.refundsMinor === 0;
  const expenseTypes = expenseHistoryTypes(s.refundsMinor);
  const nameOf = (id: string) => view.categoryNames[id] ?? '';
  const muted = { color: colors.textMuted };

  return (
    <View>
      <ChoiceList
        label={t('home.period')}
        choices={[
          { value: 'week', label: t('home.period.week') },
          { value: 'month', label: t('home.period.month') },
          { value: 'custom', label: t('home.period.custom') },
        ]}
        value={period.kind}
        onChange={(v) =>
          onPeriod(
            v === 'custom' ? { kind: 'custom', period: s.period } : { kind: v as 'week' | 'month' },
          )
        }
        testID="home-period"
      />
      {period.kind === 'custom' && (
        <View>
          <DateField label={t('filter.from')} value={from} onChange={setFrom} testID="home-from" />
          <DateField label={t('filter.to')} value={to} onChange={setTo} testID="home-to" />
          {from > to && (
            <AlertText style={{ color: colors.expense }}>{t('home.error.dates')}</AlertText>
          )}
          <View style={styles.actions}>
            <Button
              kind="secondary"
              label={t('home.apply')}
              disabled={!from || !to || from > to}
              onPress={() => onPeriod({ kind: 'custom', period: { from, to } })}
              testID="home-apply"
            />
          </View>
        </View>
      )}
      {view.currencies.length > 1 && (
        <ChoiceList
          label={t('home.currency')}
          choices={view.currencies.map((c) => ({ value: c, label: c }))}
          value={s.currency}
          onChange={(c) => onCurrency(c as CurrencyCode)}
          testID="home-currency"
        />
      )}
      <Text style={[styles.caption, muted, styles.gap]} testID="home-range">
        {formatLocalDate(s.period.from, language)} – {formatLocalDate(s.period.to, language)}
      </Text>

      <View style={styles.tiles}>
        <View
          style={[styles.tile, { borderColor: colors.border, backgroundColor: colors.surface }]}
        >
          <Text style={[styles.caption, muted]}>{t('home.opening')}</Text>
          <AmountText money={money(s.openingMinor)} />
        </View>
        <View
          testID="tile-closing"
          style={[styles.tile, { borderColor: colors.border, backgroundColor: colors.surface }]}
        >
          <Text style={[styles.caption, muted]}>{t('home.closing')}</Text>
          <AmountText money={money(s.closingMinor)} />
        </View>
        <Pressable
          accessibilityRole="link"
          testID="tile-income"
          onPress={() => open({ types: ['income'] })}
          style={[styles.tile, { borderColor: colors.border, backgroundColor: colors.surface }]}
        >
          <Text style={[styles.caption, muted]}>{t('home.income')}</Text>
          <AmountText money={money(s.incomeMinor)} kind="income" />
        </Pressable>
        <Pressable
          accessibilityRole="link"
          testID="tile-expense"
          onPress={() => open({ types: expenseTypes })}
          style={[styles.tile, { borderColor: colors.border, backgroundColor: colors.surface }]}
        >
          <Text style={[styles.caption, muted]}>
            {t(s.refundsMinor > 0 ? 'report.net' : 'home.expense')}
          </Text>
          <AmountText money={money(s.expenseMinor)} kind="expense" />
          <RefundLines
            currency={s.currency}
            grossMinor={s.grossExpenseMinor}
            refundsMinor={s.refundsMinor}
          />
        </Pressable>
      </View>
      <Text style={[styles.caption, muted, styles.gap]}>
        {t('home.note', { currency: s.currency })}
      </Text>

      {empty ? (
        <Card>
          <Text style={muted}>{t('home.noData')}</Text>
        </Card>
      ) : (
        <>
          {s.priorities.length > 0 && (
            <Card title={t('home.priorities')}>
              {s.priorities.map((p) => (
                <Pressable
                  key={p.priority ?? 'none'}
                  accessibilityRole="link"
                  onPress={() => open({ types: expenseTypes, priorities: [p.priority ?? 'none'] })}
                  style={styles.barRow}
                >
                  <View style={styles.inline}>
                    <Text style={{ color: colors.text }}>
                      {p.priority ? t(`priority.${p.priority}`) : t('filter.priority.none')}
                    </Text>
                    <Text style={{ color: colors.text }}>{text(p.totalMinor)}</Text>
                  </View>
                  <Bar value={p.totalMinor} max={maxPriority} color={colors.expense} />
                </Pressable>
              ))}
            </Card>
          )}
          {s.expenseCategories.length > 0 && (
            <View testID="home-categories">
              <Card title={t('home.categories')}>
                {s.expenseCategories.map((c) => (
                  <View key={c.categoryId}>
                    <Pressable
                      accessibilityRole="link"
                      testID={`home-category-${nameOf(c.categoryId)}`}
                      onPress={() => open({ types: expenseTypes, categoryIds: [c.categoryId] })}
                      style={styles.barRow}
                    >
                      <View style={styles.inline}>
                        <Text style={{ color: colors.text, flexShrink: 1 }}>
                          {nameOf(c.categoryId)}
                        </Text>
                        <Text style={{ color: colors.text }}>{text(c.totalMinor)}</Text>
                      </View>
                      <Bar value={c.totalMinor} max={maxCategory} color={colors.expense} />
                    </Pressable>
                    {c.subcategories.length > 0 && (
                      <Button
                        kind="secondary"
                        label={t(expanded === c.categoryId ? 'cat.collapse' : 'cat.expand', {
                          name: nameOf(c.categoryId),
                        })}
                        onPress={() => setExpanded(expanded === c.categoryId ? null : c.categoryId)}
                      />
                    )}
                    {expanded === c.categoryId && (
                      <View style={styles.subs}>
                        {c.directMinor !== 0 && (
                          <View style={styles.inline}>
                            <Text style={muted}>
                              {t('home.direct', { name: nameOf(c.categoryId) })}
                            </Text>
                            <Text style={muted}>{text(c.directMinor)}</Text>
                          </View>
                        )}
                        {c.subcategories.map((sub) => (
                          <Pressable
                            key={sub.categoryId}
                            accessibilityRole="link"
                            onPress={() =>
                              open({ types: expenseTypes, categoryIds: [sub.categoryId] })
                            }
                            style={[styles.inline, styles.subRow]}
                          >
                            <Text style={{ color: colors.text }}>{nameOf(sub.categoryId)}</Text>
                            <Text style={{ color: colors.text }}>{text(sub.totalMinor)}</Text>
                          </Pressable>
                        ))}
                      </View>
                    )}
                  </View>
                ))}
              </Card>
            </View>
          )}
          <Card title={t('home.trend')}>
            {s.buckets
              .filter((b) => b.incomeMinor > 0 || b.expenseMinor !== 0)
              .map((b) => (
                <Text key={b.from} style={[styles.caption, { color: colors.text }]}>
                  {t('home.bucket', {
                    date:
                      b.from === b.to
                        ? formatLocalDate(b.from, language)
                        : `${formatLocalDate(b.from, language)} – ${formatLocalDate(b.to, language)}`,
                    income: text(b.incomeMinor),
                    expense: text(b.expenseMinor),
                  })}
                </Text>
              ))}
          </Card>
          <View style={styles.actions}>
            <Button kind="secondary" label={t('home.seeTransactions')} onPress={() => open({})} />
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  greeting: { fontSize: TYPE.title.size, lineHeight: TYPE.title.lineHeight },
  body: { fontSize: TYPE.body.size, lineHeight: TYPE.body.lineHeight },
  caption: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
  gap: { marginTop: SPACE.sm },
  step: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm, minHeight: 48 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm, marginTop: SPACE.md },
  tile: {
    flexGrow: 1,
    // Full width: large amounts with their label never overflow a narrow phone.
    flexBasis: '100%',
    padding: SPACE.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.md,
    gap: SPACE.xs,
  },
  barRow: { minHeight: 48, justifyContent: 'center', gap: 4 },
  bar: { height: 8, borderRadius: RADIUS.pill },
  inline: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: SPACE.sm,
  },
  subs: { marginStart: SPACE.lg, gap: SPACE.xs },
  subRow: { minHeight: 44 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm, marginTop: SPACE.md },
});
