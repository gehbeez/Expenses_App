import {
  drillDownFilter,
  expenseHistoryTypes,
  dashboard,
  dismissChecklist,
  historyFilterToParams,
  type Checklist,
  type DashboardPeriod,
  type DashboardView,
  type DashboardWidget,
  type WidgetData,
  type WidgetId,
} from '@expense-planner/application';
import {
  type CurrencyCode,
  type HistoryFilter,
  type HistoryFilterType,
  type Money,
} from '@expense-planner/contracts';
import {
  RADIUS,
  SPACE,
  TYPE,
  formatAmount,
  formatBasisPoints,
  formatLocalDate,
  toIsolatedText,
} from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { Fragment, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from './Text.tsx';
import { useActiveProfile, useServices } from '../app-state/AppProvider.tsx';
import { RecurringNotice } from '../recurring/CatchUp.tsx';
import { ConflictBanner } from '../sync/ConflictReview.tsx';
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
import { AwaitingDataNotice } from '../sync/CloudScreen.tsx';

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
      <ConflictBanner />
      <IncompleteNotice count={view.data?.unreadable} />
      <AwaitingDataNotice />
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

const STEP_ROUTES = {
  wallet: '/wallets/new',
  expense: '/add',
  budget: '/budget',
  export: '/more/settings',
} as const;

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
  const money = (amountMinor: number): Money => ({ currency: s.currency, amountMinor });
  const text = (amountMinor: number) => toIsolatedText(formatAmount(money(amountMinor), language));
  const open = (f: Partial<HistoryFilter>) =>
    router.push({
      pathname: '/more/transactions',
      params: historyFilterToParams(drillDownFilter(s.period, s.currency, f)),
    });
  const [from, setFrom] = useState(s.period.from);
  const [to, setTo] = useState(s.period.to);
  const empty = s.incomeMinor === 0 && s.grossExpenseMinor === 0 && s.refundsMinor === 0;
  const muted = { color: colors.textMuted };
  const ctx: WidgetContext = {
    summary: s,
    categoryNames: view.categoryNames,
    open,
    text,
    money,
    expenseTypes: expenseHistoryTypes(s.refundsMinor),
  };
  const lastCore = view.widgets.filter((w) => CORE.includes(w.id)).at(-1)?.id;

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

      {view.widgets.map((w) => (
        <Fragment key={w.id}>
          {renderWidget(w, ctx)}
          {/* Today's S02 order: no breakdown without activity, then the history link. */}
          {w.id === 'tiles' && empty && (
            <Card>
              <Text style={muted}>{t('home.noData')}</Text>
            </Card>
          )}
          {w.id === lastCore && !empty && (
            <View style={styles.actions}>
              <Button kind="secondary" label={t('home.seeTransactions')} onPress={() => open({})} />
            </View>
          )}
        </Fragment>
      ))}
    </View>
  );
}

// EP-050: one renderer per widget id; a missing renderer is a compile error. Markup of
// today's S02 sections is unchanged.
interface WidgetContext {
  summary: WidgetData['tiles'];
  categoryNames: Record<string, string>;
  open: (filter: Partial<HistoryFilter>) => void;
  text: (amountMinor: number) => string;
  money: (amountMinor: number) => Money;
  expenseTypes: HistoryFilterType[];
}

const CORE: readonly WidgetId[] = ['tiles', 'priorities', 'categories', 'trend'];

type Renderers = {
  [Id in WidgetId]: (props: { data: WidgetData[Id]; ctx: WidgetContext }) => ReactNode;
};

const RENDERERS: Renderers = {
  tiles: TilesWidget,
  priorities: PrioritiesWidget,
  categories: CategoriesWidget,
  trend: TrendWidget,
  balances: BalancesWidget,
  savings: SavingsWidget,
  budgetsMonth: BudgetsMonthWidget,
  debts: DebtsWidget,
};

function renderWidget(widget: DashboardWidget, ctx: WidgetContext): ReactNode {
  const Render = RENDERERS[widget.id] as (props: {
    data: unknown;
    ctx: WidgetContext;
  }) => ReactNode;
  return <Render data={widget.data} ctx={ctx} />;
}

function TilesWidget({ ctx }: { data: WidgetData['tiles']; ctx: WidgetContext }) {
  const { t } = useLanguage();
  const colors = useTheme();
  const { summary: s, money, open, expenseTypes } = ctx;
  const muted = { color: colors.textMuted };
  return (
    <>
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
    </>
  );
}

function PrioritiesWidget({ data, ctx }: { data: WidgetData['priorities']; ctx: WidgetContext }) {
  const { t } = useLanguage();
  const colors = useTheme();
  const { open, text, expenseTypes } = ctx;
  const maxPriority = Math.max(1, ...data.map((p) => p.totalMinor));
  return (
    <Card title={t('home.priorities')}>
      {data.map((p) => (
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
  );
}

function CategoriesWidget({ data, ctx }: { data: WidgetData['categories']; ctx: WidgetContext }) {
  const { t } = useLanguage();
  const colors = useTheme();
  const { open, text, expenseTypes } = ctx;
  const [expanded, setExpanded] = useState<string | null>(null);
  const maxCategory = Math.max(1, ...data.map((c) => c.totalMinor));
  const nameOf = (id: string) => ctx.categoryNames[id] ?? '';
  const muted = { color: colors.textMuted };
  return (
    <View testID="home-categories">
      <Card title={t('home.categories')}>
        {data.map((c) => (
          <View key={c.categoryId}>
            <Pressable
              accessibilityRole="link"
              testID={`home-category-${nameOf(c.categoryId)}`}
              onPress={() => open({ types: expenseTypes, categoryIds: [c.categoryId] })}
              style={styles.barRow}
            >
              <View style={styles.inline}>
                <Text style={{ color: colors.text, flexShrink: 1 }}>{nameOf(c.categoryId)}</Text>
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
                    <Text style={muted}>{t('home.direct', { name: nameOf(c.categoryId) })}</Text>
                    <Text style={muted}>{text(c.directMinor)}</Text>
                  </View>
                )}
                {c.subcategories.map((sub) => (
                  <Pressable
                    key={sub.categoryId}
                    accessibilityRole="link"
                    onPress={() => open({ types: expenseTypes, categoryIds: [sub.categoryId] })}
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
  );
}

function TrendWidget({ data, ctx }: { data: WidgetData['trend']; ctx: WidgetContext }) {
  const { language, t } = useLanguage();
  const colors = useTheme();
  const { text } = ctx;
  return (
    <Card title={t('home.trend')}>
      {data.map((b) => (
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
  );
}

function Fact({ label, testID, children }: { label: string; testID: string; children: ReactNode }) {
  const colors = useTheme();
  return (
    <View style={styles.inline} testID={testID}>
      <Text style={[styles.caption, { color: colors.textMuted, flexShrink: 1 }]}>{label}</Text>
      {children}
    </View>
  );
}

function BalancesWidget({ data }: { data: WidgetData['balances']; ctx: WidgetContext }) {
  const { t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const money = (amountMinor: number) => ({ currency: data.currency, amountMinor });
  return (
    <View testID="widget-balances">
      <Card title={t('dash.balances')}>
        <Fact label={t('dash.availableCash')} testID="balances-available">
          <AmountText money={money(data.availableCashMinor)} />
        </Fact>
        <Fact label={t('dash.holdings')} testID="balances-holdings">
          <AmountText money={money(data.holdingsMinor)} />
        </Fact>
        {data.restrictedMinor !== null && (
          <Fact label={t('dash.restricted')} testID="balances-restricted">
            <AmountText money={money(data.restrictedMinor)} />
          </Fact>
        )}
        {data.hasCredit && (
          <Fact label={t('dash.creditOwed')} testID="balances-owed">
            <AmountText money={money(data.creditOwedMinor)} />
          </Fact>
        )}
        <Text style={[styles.caption, { color: colors.textMuted }]}>
          {t('dash.balancesNote', { currency: data.currency })}
        </Text>
        <Button
          kind="secondary"
          label={t('dash.seeWallets')}
          onPress={() => router.push('/wallets')}
          testID="balances-open"
        />
      </Card>
    </View>
  );
}

function SavingsWidget({ data, ctx }: { data: WidgetData['savings']; ctx: WidgetContext }) {
  const { t } = useLanguage();
  const colors = useTheme();
  const money = (amountMinor: number) => ({ currency: data.currency, amountMinor });
  return (
    <View testID="widget-savings">
      <Card title={t('dash.savings')}>
        <Fact label={t('dash.operatingSavings')} testID="savings-net">
          <AmountText money={money(data.netMinor)} />
        </Fact>
        <Fact label={t('dash.savingsRate')} testID="savings-rate">
          <Text style={{ color: colors.text, writingDirection: 'ltr' }}>
            {data.rateBp === null ? t('dash.savingsRate.none') : formatBasisPoints(data.rateBp)}
          </Text>
        </Fact>
        <Fact label={t('dash.netCashFlow')} testID="savings-cashflow">
          <AmountText money={money(data.netCashFlowMinor)} />
        </Fact>
        <Text style={[styles.caption, { color: colors.textMuted }]}>{t('dash.savingsNote')}</Text>
        <Button
          kind="secondary"
          label={t('home.seeTransactions')}
          onPress={() => ctx.open({})}
          testID="savings-open"
        />
      </Card>
    </View>
  );
}

function BudgetsMonthWidget({ data }: { data: WidgetData['budgetsMonth']; ctx: WidgetContext }) {
  const { language, t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const percent = Math.floor(Math.max(0, data.utilizationBp) / 100);
  const text = (amountMinor: number) =>
    toIsolatedText(formatAmount({ currency: data.currency, amountMinor }, language));
  const fill =
    data.status === 'exceeded'
      ? colors.expense
      : data.status === 'approaching'
        ? colors.warning
        : colors.primary;
  return (
    <View testID="widget-budgets">
      <Card title={t('dash.budgetsMonth')}>
        <Text style={[styles.caption, { color: colors.textMuted }]}>
          {formatLocalDate(data.month.from, language)} – {formatLocalDate(data.month.to, language)}
        </Text>
        <Text style={{ color: colors.text }} testID="budgets-spent">
          {t('dash.budgetsSpent', {
            spent: text(data.spentMinor),
            budgeted: text(data.budgetedMinor),
          })}
        </Text>
        <View
          accessibilityRole="progressbar"
          accessibilityLabel={t('dash.budgetsMonth')}
          accessibilityValue={{ min: 0, max: 100, now: Math.min(percent, 100) }}
          style={[styles.meter, { backgroundColor: colors.surfaceAlt }]}
        >
          <View
            style={[styles.bar, { backgroundColor: fill, width: `${Math.min(percent, 100)}%` }]}
          />
        </View>
        <Text style={[styles.caption, { color: colors.textMuted }]} testID="budgets-used">
          {`${t('bud.used', { percent: String(percent) })} · ${t('dash.budgetsStatus', {
            approaching: String(data.approaching),
            exceeded: String(data.exceeded),
          })}`}
        </Text>
        <Button
          kind="secondary"
          label={t('dash.seeBudgets')}
          onPress={() => router.push('/budget')}
          testID="budgets-open"
        />
      </Card>
    </View>
  );
}

/** EP-016 (D9): what is owed each way in the S02 currency, while an open debt exists. */
function DebtsWidget({ data }: { data: WidgetData['debts']; ctx: WidgetContext }) {
  const { t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  return (
    <View testID="widget-debts">
      <Card title={t('dash.debts')}>
        <Text style={[styles.caption, { color: colors.textMuted }]}>
          {t('dash.debts.owedToMe')}
        </Text>
        <View testID="debts-owed-to-me">
          <AmountText money={{ currency: data.currency, amountMinor: data.owedToMeMinor }} />
        </View>
        <Text style={[styles.caption, { color: colors.textMuted }]}>{t('dash.debts.iOwe')}</Text>
        <View testID="debts-i-owe">
          <AmountText money={{ currency: data.currency, amountMinor: data.iOweMinor }} />
        </View>
        <Button
          kind="secondary"
          label={t('dash.debts.link')}
          onPress={() => router.push('/more/debts')}
          testID="debts-open"
        />
      </Card>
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
  meter: { height: 8, borderRadius: RADIUS.pill, overflow: 'hidden' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm, marginTop: SPACE.md },
});
