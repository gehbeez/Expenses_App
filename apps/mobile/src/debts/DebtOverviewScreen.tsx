// S21 Debt & Installment dashboard (EP-057; ADR-021) on Android, as on web. A view only: it posts
// nothing. What is owed and coming up reads as of today, at the top; the period's figures follow,
// each on its own card and never added together. I owe and Owed to me stay apart throughout.
import {
  DEBT_DASHBOARD_RANGES,
  debtDashboard,
  historyFilterToParams,
  type DebtDashboard,
  type DebtDashboardQuery,
  type DebtDirectionView,
  type DebtRow,
} from '@expense-planner/application';
import type { CurrencyCode, DebtDirection, HistoryFilter, Money } from '@expense-planner/contracts';
import type { DebtNonCashFigures } from '@expense-planner/domain';
import {
  RADIUS,
  SPACE,
  TYPE,
  formatAmount,
  formatLocalDate,
  type MessageKey,
} from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { useServices } from '../app-state/AppProvider.tsx';
import { AlertText } from '../components/AlertText.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { Button } from '../components/Button.tsx';
import { ChoiceList } from '../components/ChoiceList.tsx';
import { DateField } from '../components/DateField.tsx';
import { IncompleteNotice } from '../components/IncompleteNotice.tsx';
import {
  BalanceLines,
  EmptyState,
  PremiumBalanceCard,
  TransactionListItem,
} from '../components/premium.tsx';
import { Screen } from '../components/Screen.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { Text } from '../components/Text.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { ConflictBanner } from '../sync/ConflictReview.tsx';
import { useTheme } from '../theme/useTheme.ts';
import { debtEditRoute, debtRoute } from './parts.ts';

type RangeKind = DebtDashboardQuery['range']['kind'];
const RANGES = [...DEBT_DASHBOARD_RANGES, 'custom'] as const;

export function DebtOverviewScreen() {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const [query, setQuery] = useState<DebtDashboardQuery>({
    range: { kind: 'thisMonth' },
    currency: null,
  });
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const view = useQuery({
    queryKey: ['debts', 'overview', query],
    queryFn: () => debtDashboard(deps, active, query),
    placeholderData: (previous) => previous,
  });
  const data = view.data;
  return (
    <Screen title={t('screen.S21')} testID="screen-S21">
      <ConflictBanner />
      <IncompleteNotice count={data?.unreadable} />
      {data && (
        <ChoiceList
          label={t('debtDash.period')}
          choices={RANGES.map((r) => ({ value: r, label: t(`debtDash.range.${r}`) }))}
          value={query.range.kind}
          onChange={(v) => {
            const kind = v as RangeKind;
            if (kind === 'custom') {
              const period = data.query.period;
              setFrom(period.from);
              setTo(period.to);
              setQuery((q) => ({ ...q, range: { kind, period } }));
            } else setQuery((q) => ({ ...q, range: { kind } }));
          }}
          testID="debt-dash-range"
        />
      )}
      {query.range.kind === 'custom' && (
        <View>
          <DateField
            label={t('filter.from')}
            value={from}
            onChange={setFrom}
            testID="debt-dash-from"
          />
          <DateField label={t('filter.to')} value={to} onChange={setTo} testID="debt-dash-to" />
          {from > to && (
            <AlertText style={{ color: colors.expense }}>{t('home.error.dates')}</AlertText>
          )}
          <View style={styles.actions}>
            <Button
              kind="secondary"
              label={t('debtDash.apply')}
              disabled={!from || !to || from > to}
              onPress={() =>
                setQuery((q) => ({ ...q, range: { kind: 'custom', period: { from, to } } }))
              }
              testID="debt-dash-apply"
            />
          </View>
        </View>
      )}
      {data && data.currencies.length > 1 && (
        <ChoiceList
          label={t('debtDash.currency')}
          choices={data.currencies.map((c) => ({ value: c, label: c }))}
          value={data.query.currency}
          onChange={(c) => setQuery((q) => ({ ...q, currency: c as CurrencyCode }))}
          testID="debt-dash-currency"
        />
      )}
      {view.isPending ? (
        <Text style={{ color: colors.textMuted }}>{t('common.loading')}</Text>
      ) : view.isError ? (
        <ScreenError message={t('error.generic')} onRetry={() => void view.refetch()} />
      ) : data ? (
        <OverviewBody data={data} />
      ) : (
        <View testID="debt-dash-empty">
          <EmptyState
            icon="money"
            title={t('debtDash.empty')}
            action={
              <Button
                label={t('debt.add')}
                onPress={() => router.push(debtEditRoute())}
                testID="debt-dash-add"
              />
            }
          />
        </View>
      )}
      <View style={styles.actions}>
        <Button
          kind="secondary"
          label={t('debtDash.allDebts')}
          onPress={() => router.push('/more/debts')}
          testID="debt-dash-all"
        />
      </View>
    </Screen>
  );
}

function Panel({
  title,
  testID,
  children,
}: {
  title: string;
  testID: string;
  children: React.ReactNode;
}) {
  const colors = useTheme();
  return (
    <View
      testID={testID}
      style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}
    >
      <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
        {title}
      </Text>
      {children}
    </View>
  );
}

function Line({ label, money, testID }: { label: string; money: Money; testID?: string }) {
  const colors = useTheme();
  return (
    <View style={styles.inline} {...(testID ? { testID } : {})}>
      <Text style={[styles.flex, { color: colors.textMuted }]}>{label}</Text>
      <AmountText money={money} size="label" />
    </View>
  );
}

function Hint({ children }: { children: string }) {
  const colors = useTheme();
  return <Text style={[styles.caption, { color: colors.textMuted }]}>{children}</Text>;
}

function OverviewBody({ data }: { data: DebtDashboard }) {
  const { t, language } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const currency = data.query.currency;
  const money = (amountMinor: number): Money => ({ currency, amountMinor });
  const directions = [data.payable, data.receivable].filter(
    (d): d is DebtDirectionView => d !== null,
  );
  const drill = (filter: HistoryFilter) => () =>
    router.push({ pathname: '/transactions', params: historyFilterToParams(filter) });
  const { cash, expenses, income } = data;
  const { period } = data.query;
  const parts = [
    { key: 'purchase', label: t('debtDash.purchases'), minor: expenses.byKind.purchase.grossMinor },
    { key: 'charge', label: t('debtDash.charges'), minor: expenses.byKind.charge.grossMinor },
    { key: 'interest', label: t('debtDash.interest'), minor: expenses.byKind.interest.grossMinor },
  ];
  const max = Math.max(1, ...parts.map((p) => p.minor));
  return (
    <>
      {directions.map((d) => (
        <OwedCard key={d.direction} view={d} currency={currency} />
      ))}
      <Panel title={t('debtDash.comingUp')} testID="debt-dash-coming">
        <Hint>{t('debtDash.forecastNote')}</Hint>
        {data.comingUp.length === 0 ? (
          <Hint>{t('debtDash.comingUp.none')}</Hint>
        ) : (
          data.comingUp.map((row) => (
            <TransactionListItem
              key={row.key}
              testID="debt-dash-coming-row"
              icon="people"
              title={row.title}
              meta={[
                formatLocalDate(row.date, language),
                t(row.direction === 'receivable' ? 'debtDash.owedToMe' : 'debtDash.iOwe'),
                row.installment
                  ? t('debtDash.installment', {
                      n: String(row.installment.sequence),
                      count: String(row.installment.count),
                    })
                  : null,
              ]
                .filter(Boolean)
                .join(' · ')}
              money={money(row.amountMinor)}
              {...(row.debtId ? { onPress: () => router.push(debtRoute(row.debtId!)) } : {})}
              {...(row.overdue ? { status: t('debtDash.overdue') } : {})}
            />
          ))
        )}
      </Panel>

      <Text
        accessibilityRole="header"
        style={[styles.section, { color: colors.text }]}
        testID="debt-dash-period"
      >
        {t('debtDash.inPeriod')}
      </Text>
      <Hint>{`${formatLocalDate(period.from, language)} – ${formatLocalDate(
        period.to,
        language,
      )}. ${t('debtDash.inPeriod.note')}`}</Hint>
      {data.payable && (
        <Panel title={t('debtDash.expenses')} testID="debt-dash-expenses">
          <View testID="debt-dash-expenses-net">
            <AmountText money={money(expenses.netMinor)} size="amount" />
          </View>
          <Hint>{t('debtDash.expenses.hint')}</Hint>
          {parts.map((p) => (
            <View key={p.key} style={styles.part}>
              <Line label={p.label} money={money(p.minor)} testID={`dd-${p.key}`} />
              <View
                importantForAccessibility="no-hide-descendants"
                style={[styles.meter, { backgroundColor: colors.border }]}
              >
                <View
                  style={{
                    width: `${Math.round((p.minor / max) * 100)}%`,
                    height: '100%',
                    backgroundColor: colors.income,
                  }}
                />
              </View>
            </View>
          ))}
          {expenses.backMinor > 0 && (
            <Line label={t('debtDash.refunds')} money={money(-expenses.backMinor)} />
          )}
          <Button
            kind="secondary"
            size="compact"
            label={t('debtDash.seeTransactions')}
            onPress={drill(data.drill.expenses)}
            testID="debt-dash-expenses-link"
          />
        </Panel>
      )}
      {data.payable && (
        <Panel title={t('debtDash.cashPaid')} testID="debt-dash-cash">
          <View testID="debt-dash-cash-paid">
            <AmountText money={money(cash.cashPaidMinor)} size="amount" />
          </View>
          <Hint>{t('debtDash.cashPaid.hint')}</Hint>
          <Line label={t('debtDash.downPayments')} money={money(cash.downPaymentsMinor)} />
          <Line label={t('debtDash.principalRepaid')} money={money(cash.principalRepaidMinor)} />
          <Line label={t('debtDash.interestPaid')} money={money(cash.interestPaidMinor)} />
          <Line label={t('debtDash.chargesPaid')} money={money(cash.chargesPaidMinor)} />
          <Hint>{t('debtDash.paymentsNote')}</Hint>
        </Panel>
      )}
      {data.payable && cash.borrowedMinor > 0 && (
        <Panel title={t('debtDash.borrowed')} testID="debt-dash-borrowed">
          <AmountText money={money(cash.borrowedMinor)} size="amount" />
          <Hint>{t('debtDash.borrowed.hint')}</Hint>
        </Panel>
      )}
      {data.receivable && (
        <Panel title={t('debtDash.lent')} testID="debt-dash-lent">
          <Line label={t('debtDash.lentOut')} money={money(cash.lentMinor)} testID="dd-lent" />
          <Line
            label={t('debtDash.received')}
            money={money(cash.principalReceivedMinor)}
            testID="dd-received"
          />
          <Line label={t('debtDash.income')} money={money(income.grossMinor)} testID="dd-income" />
          {income.backMinor > 0 && (
            <Line label={t('debtDash.returned')} money={money(-income.backMinor)} />
          )}
          <Line
            label={t('debtDash.incomeNet')}
            money={money(income.netMinor)}
            testID="dd-income-net"
          />
          <Button
            kind="secondary"
            size="compact"
            label={t('debtDash.seeTransactions')}
            onPress={drill(data.drill.income)}
            testID="debt-dash-income-link"
          />
          <Hint>{t('debtDash.paymentsNote')}</Hint>
        </Panel>
      )}
      {directions.map((d) => (
        <NonCashCard key={d.direction} direction={d.direction} figures={d.nonCash} money={money} />
      ))}
      {directions.map((d) => (
        <Panel
          key={d.direction}
          title={t(`debtDash.debts.${d.direction}`)}
          testID={`debt-dash-debts-${d.direction}`}
        >
          {d.debts.length === 0 ? (
            <Hint>{t('debtDash.debts.none')}</Hint>
          ) : (
            d.debts.map((row) => <DebtRowView key={row.debtId} row={row} currency={currency} />)
          )}
        </Panel>
      ))}
      {data.anyClosed && (
        <View style={styles.actions}>
          <Button
            kind="secondary"
            label={t('debtDash.closed')}
            onPress={() => router.push({ pathname: '/more/debts', params: { show: 'closed' } })}
            testID="debt-dash-closed"
          />
        </View>
      )}
    </>
  );
}

function OwedCard({ view, currency }: { view: DebtDirectionView; currency: CurrencyCode }) {
  const { t } = useLanguage();
  const large = useWindowDimensions().fontScale >= 1.3;
  const money = (amountMinor: number): Money => ({ currency, amountMinor });
  const lines: { label: string; money: Money; testID?: string }[] = [];
  if (view.overdueCount > 0) {
    lines.push({
      label: `${t('debtDash.overdue')} (${t('debtDash.overdueCount', {
        count: String(view.overdueCount),
      })})`,
      money: money(view.overdueMinor),
      testID: `debt-dash-overdue-${view.direction}`,
    });
  }
  lines.push({
    label: `${t(`debtDash.dueSoon.${view.direction}`)} (${t('debtDash.dueCount', {
      count: String(view.dueSoonCount),
    })})`,
    money: money(view.dueSoonMinor),
    testID: `debt-dash-due-${view.direction}`,
  });
  if (view.expectedInterestMinor !== null) {
    lines.push({
      label: t('debtDash.expectedInterest'),
      money: money(view.expectedInterestMinor),
    });
  }
  return (
    <View testID={`debt-dash-owed-${view.direction}`} style={styles.owed}>
      <PremiumBalanceCard
        label={t(view.direction === 'payable' ? 'debtDash.iOwe' : 'debtDash.owedToMe')}
        money={money(view.outstandingMinor)}
        period={`${t('debtDash.asOfToday')} · ${t('debtDash.openCount', {
          count: String(view.openCount),
        })}`}
        icon={view.direction === 'payable' ? 'expense' : 'income'}
        compact={large}
        amountTestID={`debt-dash-outstanding-${view.direction}`}
      >
        <BalanceLines lines={lines} />
      </PremiumBalanceCard>
    </View>
  );
}

const NON_CASH: readonly {
  field: keyof DebtNonCashFigures;
  label: (d: DebtDirection) => MessageKey;
}[] = [
  { field: 'forgivenMinor', label: (d) => `debtDash.forgiven.${d}` },
  { field: 'writtenOffMinor', label: (d) => `debtDash.writtenOff.${d}` },
  { field: 'settlementDiscountMinor', label: () => 'debtDash.discount' },
  { field: 'rebatedMinor', label: () => 'debtDash.rebated' },
  { field: 'waivedMinor', label: () => 'debtDash.waived' },
  { field: 'refundedOffDebtMinor', label: () => 'debtDash.refundedOff' },
];

function NonCashCard({
  direction,
  figures,
  money,
}: {
  direction: DebtDirection;
  figures: DebtNonCashFigures;
  money: (minor: number) => Money;
}) {
  const { t } = useLanguage();
  const lines = NON_CASH.filter((n) => figures[n.field] > 0);
  if (lines.length === 0) return null;
  return (
    <Panel title={t(`debtDash.nonCash.${direction}`)} testID={`debt-dash-noncash-${direction}`}>
      {lines.map((n) => (
        <Line key={n.field} label={t(n.label(direction))} money={money(figures[n.field])} />
      ))}
    </Panel>
  );
}

function DebtRowView({ row, currency }: { row: DebtRow; currency: CurrencyCode }) {
  const { t, language } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const total = row.paidMinor + row.outstandingMinor;
  const share = total > 0 ? Math.floor((row.paidMinor * 100) / total) : 0;
  return (
    <View testID={`debt-dash-row-${row.counterparty}`} style={styles.row}>
      <View style={styles.inline}>
        <Button
          kind="secondary"
          size="compact"
          label={row.label ? `${row.counterparty} · ${row.label}` : row.counterparty}
          onPress={() => router.push(debtRoute(row.debtId))}
          testID={`debt-dash-open-${row.counterparty}`}
        />
        <AmountText money={{ currency, amountMinor: row.outstandingMinor }} size="label" />
      </View>
      <View
        importantForAccessibility="no-hide-descendants"
        style={[styles.meter, { backgroundColor: colors.border }]}
      >
        <View style={{ width: `${share}%`, height: '100%', backgroundColor: colors.income }} />
      </View>
      <Text style={[styles.caption, { color: colors.textMuted }]}>
        {[
          row.overdue ? t('debtDash.overdue') : t(`debt.status.${row.status}`),
          t('debtDash.progress', {
            paid: formatAmount({ currency, amountMinor: row.paidMinor }, language).text,
            total: formatAmount({ currency, amountMinor: total }, language).text,
          }),
          row.nextDue
            ? t('debtDash.nextDue', { date: formatLocalDate(row.nextDue, language) })
            : null,
        ]
          .filter(Boolean)
          .join(' · ')}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginTop: SPACE.md,
    padding: SPACE.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.lg,
    gap: SPACE.sm,
  },
  owed: { marginTop: SPACE.md },
  title: { fontSize: TYPE.label.size, fontWeight: '700' },
  section: { marginTop: SPACE.lg, fontSize: TYPE.title.size, fontWeight: '700' },
  caption: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
  inline: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: SPACE.sm,
  },
  flex: { flexShrink: 1 },
  part: { gap: SPACE.xs },
  row: { gap: SPACE.xs, marginTop: SPACE.sm },
  meter: { height: 8, borderRadius: RADIUS.pill, overflow: 'hidden' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm, marginTop: SPACE.md },
});
