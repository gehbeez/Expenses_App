import { Fact } from './Fact.tsx';
import { GoalsCard } from '../goals/GoalScreens.tsx';
import {
  anyAttribution,
  drillDownFilter,
  expenseHistoryTypes,
  incomeHistoryTypes,
  dashboard,
  dismissChecklist,
  historyFilterToParams,
  homeLayout,
  transactionHistory,
  walletBalanceView,
  walletOverview,
  type HistoryRow,
  type WalletOverview,
  type Checklist,
  type DashboardPeriod,
  type DashboardView,
  type DashboardWidget,
  type HomeSectionId,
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
  categoryIconName,
  formatAmount,
  formatBasisPoints,
  formatDateTime,
  formatLocalDate,
  formatShortDate,
  preferredDashboardPath,
  takeStartRedirect,
  toIsolatedText,
  type CategoryLook,
} from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Text } from './Text.tsx';
import { useActiveProfile, useServices } from '../app-state/AppProvider.tsx';
import { RecurringNotice } from '../recurring/CatchUp.tsx';
import { ConflictBanner } from '../sync/ConflictReview.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDates } from '../language/useDates.ts';
import { IncomeReturnLines, RefundLines } from '../refunds/RefundLines.tsx';
import { useTheme } from '../theme/useTheme.ts';
import { AmountText } from './AmountText.tsx';
import { Button } from './Button.tsx';
import { Card } from './Card.tsx';
import { ChoiceList } from './ChoiceList.tsx';
import {
  FinancialSummaryCard,
  FinancialTrendChart,
  PremiumBalanceCard,
  SpendingDonutChart,
  TransactionListItem,
  type ChartSlice,
} from './premium.tsx';
import { QuickActions, WalletCard } from './selectors.tsx';
import { historyRowParts } from '../history/HistoryScreen.tsx';
import { detailRoute } from '../transactions/parts.ts';
import { DateField } from './DateField.tsx';
import { Screen } from './Screen.tsx';
import { ScreenError } from './ScreenError.tsx';
import { useCategoryLooks } from './categoryLooks.ts';
import { AlertText } from './AlertText.tsx';
import { IncompleteNotice } from './IncompleteNotice.tsx';
import { AwaitingDataNotice } from '../sync/CloudScreen.tsx';
import { CommitmentsWidget, CustomizeHome } from './homeLayout.tsx';

/** S02 home dashboard (EP-012); same use case and rules as the web. */
export function HomeScreen() {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const colors = useTheme();
  const { session } = useActiveProfile();
  const profile = useQuery({ queryKey: ['profile'], queryFn: () => session.profiles.get() });
  // Null: the period and currency the phone preferences open with (EP-053; Android is a phone).
  const [period, setPeriod] = useState<DashboardPeriod | null>(null);
  const [currency, setCurrency] = useState<CurrencyCode | null>(null);
  const view = useQuery({
    queryKey: ['dashboard', period, currency, 'phone'],
    queryFn: () => dashboard(deps, active, period, currency, { formFactor: 'phone' }),
    // Keep the previous summary on screen while another period or currency loads.
    placeholderData: (previous) => previous,
  });
  // F-15.16 (D1): once per app run, a start on Home opens the preferred dashboard. Pushed, so
  // Back or the Home tab returns to Home.
  const router = useRouter();
  const preferred = view.data?.preferences.preferredDashboard;
  const loaded = view.data !== undefined;
  useEffect(() => {
    if (!loaded || !takeStartRedirect()) return;
    const path = preferredDashboardPath(preferred);
    if (path) router.push(path);
  }, [loaded, preferred, router]);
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
        <Summary
          view={view.data}
          period={view.data.period}
          onPeriod={setPeriod}
          onCurrency={setCurrency}
        />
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

/** At large text sizes the grids take one column (EP-025, font scale 1.3 and up). */
function useLargeText(): boolean {
  return useWindowDimensions().fontScale >= 1.3;
}

const HOME_RECENT = 5;
const HOME_WALLETS = 4;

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
  const { active } = useServices();
  const { language, t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const large = useLargeText();
  const s = view.summary!;
  const money = (amountMinor: number): Money => ({ currency: s.currency, amountMinor });
  const text = (amountMinor: number) => toIsolatedText(formatAmount(money(amountMinor), language));
  const open = (f: Partial<HistoryFilter>) =>
    router.push({
      pathname: '/transactions',
      params: historyFilterToParams(drillDownFilter(s.period, s.currency, f)),
    });
  const [from, setFrom] = useState(s.period.from);
  const [to, setTo] = useState(s.period.to);
  const looks = useCategoryLooks();
  // The same reads as S06 and S03, so Home shows what those screens show (D1, D2).
  const wallets = useQuery({
    queryKey: ['wallets', 'overview'],
    queryFn: () => walletOverview(active),
  });
  const recentFilter = drillDownFilter(s.period, s.currency);
  const recent = useQuery({
    queryKey: ['transactions', 'home-recent', recentFilter],
    queryFn: () => transactionHistory(active, recentFilter, null, HOME_RECENT),
  });
  // EP-058 (section 3): the link to S22 shows once any expense is for someone.
  const attributed = useQuery({
    queryKey: ['family', 'exists'],
    queryFn: () => anyAttribution(active),
  });
  const empty = s.incomeMinor === 0 && s.grossExpenseMinor === 0 && s.refundsMinor === 0;
  const muted = { color: colors.textMuted };
  const widgets = widgetMap(view.widgets);
  const ctx: WidgetContext = {
    summary: s,
    categoryNames: view.categoryNames,
    looks,
    open,
    text,
    money,
    expenseTypes: expenseHistoryTypes(s.refundsMinor),
  };
  /** One Home section, in the order the phone preferences give (EP-053, D3). */
  const section = (id: HomeSectionId): ReactNode => {
    switch (id) {
      case 'quickActions':
        return (
          <QuickActions
            actions={[
              {
                id: 'expense',
                icon: 'expense',
                label: t('ds.quick.expense'),
                onPress: () => router.push({ pathname: '/add', params: { type: 'expense' } }),
              },
              {
                id: 'income',
                icon: 'income',
                label: t('ds.quick.income'),
                onPress: () => router.push({ pathname: '/add', params: { type: 'income' } }),
              },
              {
                id: 'transfer',
                icon: 'transfer',
                label: t('ds.quick.transfer'),
                onPress: () => router.push({ pathname: '/add', params: { type: 'transfer' } }),
              },
              {
                id: 'template',
                icon: 'template',
                label: t('ds.quick.template'),
                onPress: () => router.push('/more/templates'),
              },
            ]}
          />
        );
      case 'wallets':
        return wallets.data && <WalletsSection overview={wallets.data} />;
      case 'recent':
        return recent.data && <RecentSection rows={recent.data.rows} ctx={ctx} />;
      case 'commitments':
        return widgets.commitments && <CommitmentsWidget data={widgets.commitments} />;
      case 'categories':
        return widgets.categories && <CategoriesWidget data={widgets.categories} ctx={ctx} />;
      case 'trend':
        return widgets.trend && <TrendWidget data={widgets.trend} ctx={ctx} />;
      case 'budgetsMonth':
        return widgets.budgetsMonth && <BudgetsMonthWidget data={widgets.budgetsMonth} />;
      case 'savings':
        return widgets.savings && <SavingsWidget data={widgets.savings} ctx={ctx} />;
      case 'priorities':
        return widgets.priorities && <PrioritiesWidget data={widgets.priorities} ctx={ctx} />;
      case 'debts':
        return widgets.debts && <DebtsWidget data={widgets.debts} />;
      case 'goals':
        return (
          widgets.goals && <GoalsCard summaries={widgets.goals.goals} count={widgets.goals.count} />
        );
    }
  };
  const periods = [
    { value: 'week', label: t('home.period.week') },
    { value: 'month', label: t('home.period.month') },
    { value: 'custom', label: t('home.period.custom') },
  ] as const;

  return (
    <View>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={t('home.period')}
        style={[styles.segments, large && styles.column]}
      >
        {periods.map((p) => {
          const selected = period.kind === p.value;
          return (
            <Pressable
              key={p.value}
              testID={`home-period-${p.value}`}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              onPress={() =>
                onPeriod(
                  p.value === 'custom' ? { kind: 'custom', period: s.period } : { kind: p.value },
                )
              }
              style={[
                styles.segment,
                large && styles.segmentRow,
                {
                  backgroundColor: selected ? colors.accent : colors.surfaceAlt,
                  borderColor: selected ? colors.accent : colors.border,
                },
              ]}
            >
              <Text
                style={[
                  styles.label,
                  styles.center,
                  // Full width: a label sized to its text loses its last Arabic word here.
                  styles.stretch,
                  { color: selected ? colors.onAccent : colors.text },
                  selected && styles.bold,
                ]}
              >
                {selected ? `✓ ${p.label}` : p.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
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
      {attributed.data === true && (
        <View style={styles.actions}>
          <Button
            kind="secondary"
            size="compact"
            label={t('family.homeLink')}
            onPress={() => router.push('/more/family')}
            testID="home-family-link"
          />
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

      <HeroCard ctx={ctx} widgets={widgets} />
      <FigureNotes ctx={ctx} widgets={widgets} />
      {empty && (
        <Card>
          <Text style={muted}>{t('home.noData')}</Text>
        </Card>
      )}
      {homeLayout(view.preferences).map((id) => {
        const node = section(id);
        return node ? <Fragment key={id}>{node}</Fragment> : null;
      })}
      <CustomizeHome
        prefs={view.preferences}
        currencies={view.currencies}
        baseCurrency={active.profile.baseCurrency}
      />
    </View>
  );
}

// EP-050: one component per widget id. PR 2C (EP-089) lays them out as the Premium Fintech
// Home: the summary and balances share the hero card; every figure is the widget's data.
interface WidgetContext {
  summary: WidgetData['tiles'];
  categoryNames: Record<string, string>;
  looks: ReadonlyMap<string, CategoryLook>;
  open: (filter: Partial<HistoryFilter>) => void;
  text: (amountMinor: number) => string;
  money: (amountMinor: number) => Money;
  expenseTypes: HistoryFilterType[];
}

/** The widgets on display, by id; a missing one has no data and is not shown. */
type WidgetMap = { [Id in WidgetId]?: WidgetData[Id] };

function widgetMap(widgets: readonly DashboardWidget[]): WidgetMap {
  const map: Record<string, unknown> = {};
  for (const w of widgets) map[w.id] = w.data;
  return map;
}

function HeroFact({
  label,
  testID,
  children,
}: {
  label: string;
  testID: string;
  children: ReactNode;
}) {
  const colors = useTheme();
  const large = useLargeText();
  return (
    <View style={[styles.heroFact, large && styles.full]} testID={testID}>
      <Text style={[styles.caption, { color: colors.onHeroMuted }]}>{label}</Text>
      {children}
    </View>
  );
}

const HERO_RULE = 'rgba(255,255,255,0.12)';

/**
 * The hero (P2-5): available cash as of today, then the period's income, expenses and net
 * cash flow, its opening and closing balance, and the other wallet figures, each labelled;
 * holdings and liabilities are never mixed.
 */
function HeroCard({ ctx, widgets }: { ctx: WidgetContext; widgets: WidgetMap }) {
  const { t } = useLanguage();
  const colors = useTheme();
  const large = useLargeText();
  const { summary: s, money, open, expenseTypes } = ctx;
  const balances = widgets.balances;
  const savings = widgets.savings;
  const onHero = colors.onHero;
  return (
    <PremiumBalanceCard
      label={balances ? t('dash.availableCash') : t('home.closing')}
      money={money(balances ? balances.availableCashMinor : s.closingMinor)}
      compact={large}
      amountTestID={balances ? 'balances-available' : undefined}
    >
      <Pressable
        accessibilityRole="link"
        testID="tile-income"
        onPress={() => open({ types: incomeHistoryTypes(s.incomeReturnsMinor) })}
        style={[styles.heroTile, large && styles.full]}
      >
        <FinancialSummaryCard
          label={t(s.incomeReturnsMinor > 0 ? 'report.netIncome' : 'home.income')}
          money={money(s.incomeMinor)}
          tone="income"
          onHero
        />
        <IncomeReturnLines
          currency={s.currency}
          grossMinor={s.grossIncomeMinor}
          returnedMinor={s.incomeReturnsMinor}
          onHero
        />
      </Pressable>
      <Pressable
        accessibilityRole="link"
        testID="tile-expense"
        onPress={() => open({ types: expenseTypes })}
        style={[styles.heroTile, large && styles.full]}
      >
        <FinancialSummaryCard
          label={t(s.refundsMinor > 0 ? 'report.net' : 'home.expense')}
          money={money(s.expenseMinor)}
          tone="expense"
          onHero
        />
        <RefundLines
          currency={s.currency}
          grossMinor={s.grossExpenseMinor}
          refundsMinor={s.refundsMinor}
          onHero
        />
      </Pressable>
      <View style={[styles.heroLines, { borderTopColor: HERO_RULE }]}>
        <HeroFact label={t('home.opening')} testID="tile-opening">
          <AmountText money={money(s.openingMinor)} size="label" color={onHero} fill />
        </HeroFact>
        <HeroFact label={t('home.closing')} testID="tile-closing">
          <AmountText money={money(s.closingMinor)} size="label" color={onHero} fill />
        </HeroFact>
        {savings && (
          <HeroFact label={t('dash.netCashFlow')} testID="savings-cashflow">
            <AmountText money={money(savings.netCashFlowMinor)} size="label" color={onHero} fill />
          </HeroFact>
        )}
      </View>
      {balances && (
        <View testID="widget-balances" style={[styles.heroLines, { borderTopColor: HERO_RULE }]}>
          <HeroFact label={t('dash.holdings')} testID="balances-holdings">
            <AmountText money={money(balances.holdingsMinor)} size="label" color={onHero} fill />
          </HeroFact>
          {balances.restrictedMinor !== null && (
            <HeroFact label={t('dash.restricted')} testID="balances-restricted">
              <AmountText
                money={money(balances.restrictedMinor)}
                size="label"
                color={onHero}
                fill
              />
            </HeroFact>
          )}
          {/* EP-043 (ADR-031): investment wallets, counted once, never as available cash. */}
          {balances.investmentMinor !== null && (
            <HeroFact label={t('dash.investment')} testID="balances-investment">
              <AmountText
                money={money(balances.investmentMinor)}
                size="label"
                color={onHero}
                fill
              />
            </HeroFact>
          )}
          {balances.hasCredit && (
            <HeroFact label={t('dash.creditOwed')} testID="balances-owed">
              <AmountText
                money={money(balances.creditOwedMinor)}
                size="label"
                color={onHero}
                fill
              />
            </HeroFact>
          )}
        </View>
      )}
    </PremiumBalanceCard>
  );
}

/** What the hero's figures count, behind one button so the hero stays compact. */
function FigureNotes({ ctx, widgets }: { ctx: WidgetContext; widgets: WidgetMap }) {
  const { t } = useLanguage();
  const colors = useTheme();
  const [shown, setShown] = useState(false);
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: shown }}
        onPress={() => setShown(!shown)}
        testID="home-about"
        style={styles.disclosure}
      >
        <Text style={[styles.label, { color: colors.textMuted }]}>
          {`${shown ? '▾' : '▸'} ${t('home.about')}`}
        </Text>
      </Pressable>
      {shown && (
        <View style={styles.gapSm}>
          {widgets.balances && (
            <Text style={[styles.caption, { color: colors.textMuted }]}>
              {t('dash.balancesNote', { currency: ctx.summary.currency })}
            </Text>
          )}
          <Text style={[styles.caption, { color: colors.textMuted }]}>
            {t('home.note', { currency: ctx.summary.currency })}
          </Text>
        </View>
      )}
    </View>
  );
}

/** Up to four active wallets, each in its own currency, as S06 shows them (D1). */
function WalletsSection({ overview }: { overview: WalletOverview }) {
  const { t } = useLanguage();
  const router = useRouter();
  const large = useLargeText();
  if (overview.active.length === 0) return null;
  const listed = overview.active.length + overview.archived.length;
  return (
    <View testID="home-wallets">
      <Card title={t('screen.S06')}>
        <View style={styles.walletGrid}>
          {overview.active.slice(0, HOME_WALLETS).map(({ wallet, balanceMinor }) => (
            <View key={wallet.id} style={[styles.walletCell, large && styles.full]}>
              <WalletCard
                name={wallet.name}
                type={wallet.type}
                currency={wallet.currency}
                view={walletBalanceView(wallet.type, balanceMinor)}
                onPress={() => router.push(`/wallets/${wallet.id}`)}
                testID={`home-wallet-${wallet.name}`}
              />
            </View>
          ))}
        </View>
        <Button
          kind="secondary"
          label={t('home.allWallets', { count: String(listed) })}
          onPress={() => router.push('/wallets')}
          testID="balances-open"
        />
      </Card>
    </View>
  );
}

/** The newest rows of the S03 list that "See transactions" opens (D2), so they match it. */
function RecentSection({ rows, ctx }: { rows: readonly HistoryRow[]; ctx: WidgetContext }) {
  const { language, t } = useLanguage();
  const dates = useDates();
  const router = useRouter();
  if (rows.length === 0) return null;
  return (
    <View testID="home-recent">
      <Card title={t('home.recent')}>
        {rows.slice(0, HOME_RECENT).map((row) => {
          const p = historyRowParts(row, t);
          const look = p.categoryId ? ctx.looks.get(p.categoryId) : undefined;
          return (
            <TransactionListItem
              key={row.ref.id}
              icon={look?.icon ?? categoryIconName(null)}
              colorKey={look?.key}
              title={p.title}
              meta={`${p.where} · ${formatDateTime(p.at.occurredAt, p.at.occurredTz, language, dates)}`}
              money={p.money}
              {...(p.kind ? { kind: p.kind } : {})}
              onPress={() => router.push(detailRoute(row.ref))}
              transfer={row.record.type === 'transfer'}
              voided={p.voided}
              {...(p.voided ? { status: t('tx.voided') } : {})}
              testID="recent-row"
            />
          );
        })}
        <Button
          kind="secondary"
          label={t('home.seeTransactions')}
          onPress={() => ctx.open({})}
          testID="home-see-transactions"
        />
      </Card>
    </View>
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

/**
 * Spending by category (EP-092): a donut in the categories' colours, its legend carrying the
 * exact amounts, opening S03, with the subcategories. A negative category (refunds above its
 * spending, ADR-025) shows its amount but takes no share, as on S10.
 */
function CategoriesWidget({ data, ctx }: { data: WidgetData['categories']; ctx: WidgetContext }) {
  const { t } = useLanguage();
  const colors = useTheme();
  const { open, text, expenseTypes } = ctx;
  const [expanded, setExpanded] = useState<string | null>(null);
  const nameOf = (id: string) => ctx.categoryNames[id] ?? '';
  const muted = { color: colors.textMuted };
  const slices: ChartSlice[] = data.map((c) => ({
    key: c.categoryId,
    label: nameOf(c.categoryId),
    money: ctx.money(c.totalMinor),
    colorKey: ctx.looks.get(c.categoryId)?.key,
    onPress: () => open({ types: expenseTypes, categoryIds: [c.categoryId] }),
    testID: `home-category-${nameOf(c.categoryId)}`,
    ...(c.subcategories.length > 0
      ? {
          detail: (
            <View>
              <Button
                kind="secondary"
                label={t(expanded === c.categoryId ? 'cat.collapse' : 'cat.expand', {
                  name: nameOf(c.categoryId),
                })}
                onPress={() => setExpanded(expanded === c.categoryId ? null : c.categoryId)}
              />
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
          ),
        }
      : {}),
  }));
  // The ring's total is what the ring draws: the categories with a share.
  const drawn = data.reduce((sum, c) => sum + Math.max(0, c.totalMinor), 0);
  return (
    <View testID="home-categories">
      <Card>
        <SpendingDonutChart title={t('home.categories')} slices={slices} total={ctx.money(drawn)} />
      </Card>
    </View>
  );
}

/** Spending per day (or week) as bars, with today's income and expense lines as its table. */
function TrendWidget({ data, ctx }: { data: WidgetData['trend']; ctx: WidgetContext }) {
  const { language, t } = useLanguage();
  const colors = useTheme();
  const [shown, setShown] = useState(false);
  const range = (from: string, to: string, format: typeof formatLocalDate) =>
    from === to ? format(from, language) : `${format(from, language)} – ${format(to, language)}`;
  return (
    <View testID="widget-trend">
      <Card>
        <FinancialTrendChart
          title={t('home.trend.spending')}
          points={data.map((b) => ({
            key: b.from,
            label: range(b.from, b.to, formatShortDate),
            money: ctx.money(b.expenseMinor),
          }))}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: shown }}
          onPress={() => setShown(!shown)}
          style={styles.disclosure}
        >
          <Text style={[styles.label, { color: colors.text }]}>
            {`${shown ? '▾' : '▸'} ${t('home.trend.figures')}`}
          </Text>
        </Pressable>
        {shown &&
          data.map((b) => (
            <Text key={b.from} style={[styles.caption, { color: colors.text }]}>
              {t('home.bucket', {
                date: range(b.from, b.to, formatLocalDate),
                income: ctx.text(b.incomeMinor),
                expense: ctx.text(b.expenseMinor),
              })}
            </Text>
          ))}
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
        <Fact
          style={styles.inline}
          shrinkLabel
          label={t('dash.operatingSavings')}
          testID="savings-net"
        >
          <AmountText money={money(data.netMinor)} />
        </Fact>
        <Fact style={styles.inline} shrinkLabel label={t('dash.savingsRate')} testID="savings-rate">
          <Text style={{ color: colors.text, writingDirection: 'ltr' }}>
            {data.rateBp === null ? t('dash.savingsRate.none') : formatBasisPoints(data.rateBp)}
          </Text>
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

function BudgetsMonthWidget({ data }: { data: WidgetData['budgetsMonth'] }) {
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
function DebtsWidget({ data }: { data: WidgetData['debts'] }) {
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
        {/* EP-057 (D1): S21, with these figures in more detail. */}
        <Button
          kind="secondary"
          label={t('debtDash.homeLink')}
          onPress={() => router.push('/more/debt-overview')}
          testID="debts-overview-link"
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
  label: { fontSize: TYPE.label.size, lineHeight: TYPE.label.lineHeight },
  bold: { fontWeight: '600' },
  center: { textAlign: 'center' },
  stretch: { alignSelf: 'stretch' },
  full: { flexBasis: '100%' },
  gapSm: { gap: SPACE.xs },
  segments: { flexDirection: 'row', gap: SPACE.sm, marginTop: SPACE.md },
  column: { flexDirection: 'column' },
  // Stacked at large text: each choice as tall as its label.
  segmentRow: { flex: 0, paddingVertical: SPACE.xs },
  segment: {
    flex: 1,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACE.xs,
    borderWidth: 1,
    borderRadius: RADIUS.md,
  },
  // Two per row; one per row at large text (useLargeText).
  heroTile: { flexGrow: 1, flexBasis: '45%', minWidth: 0 },
  heroLines: {
    flexBasis: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    rowGap: SPACE.xs,
    paddingTop: SPACE.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  heroFact: { flexBasis: '50%', minWidth: 0, paddingEnd: SPACE.sm },
  disclosure: { minHeight: 48, justifyContent: 'center' },
  walletGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm },
  walletCell: { flexGrow: 1, flexBasis: '45%', minWidth: 0 },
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
