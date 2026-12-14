'use client';

// S21 Debt & Installment dashboard (EP-057; ADR-021). A view only: it posts nothing. What is owed
// and coming up reads as of today, at the top; the period's figures follow, each on its own card
// and never added together. I owe and Owed to me stay apart throughout.
import {
  DEBT_DASHBOARD_RANGES,
  debtDashboard,
  type DebtDashboard,
  type DebtDashboardQuery,
  type DebtDirectionView,
  type DebtRow,
} from '@expense-planner/application';
import type { CurrencyCode, DebtDirection, Money } from '@expense-planner/contracts';
import type { DebtNonCashFigures } from '@expense-planner/domain';
import { formatAmount, formatLocalDate, type MessageKey } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { useServices } from '../app-state/AppProvider.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { IncompleteNotice } from '../components/IncompleteNotice.tsx';
import { EmptyState, PremiumBalanceCard, TransactionListItem } from '../components/premium.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { historyHref } from '../history/HistoryScreen.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDates } from '../language/useDates.ts';
import { screenHref } from '../navigation/screenParams.ts';
import { ConflictBanner } from '../sync/ConflictReview.tsx';
import { debtEditHref, debtHref, debtsHref } from './parts.ts';

type RangeKind = DebtDashboardQuery['range']['kind'];

export function DebtOverviewScreen() {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const [query, setQuery] = useState<DebtDashboardQuery>({
    range: { kind: 'thisMonth' },
    currency: null,
  });
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [dateError, setDateError] = useState(false);
  const view = useQuery({
    queryKey: ['debts', 'overview', query],
    queryFn: () => debtDashboard(deps, active, query),
    placeholderData: (previous) => previous,
  });
  const data = view.data;
  return (
    <section className="screen screen-wide" data-screen-id="S21" aria-labelledby="screen-title">
      <div className="screen-header">
        <h1 id="screen-title" className="screen-title">
          {t('screen.S21')}
        </h1>
        <Link className="button-secondary link-button" href={debtsHref}>
          {t('debtDash.allDebts')}
        </Link>
      </div>
      <ConflictBanner />
      <IncompleteNotice count={data?.unreadable} />
      {data && (
        <div className="field-row">
          <div className="field">
            <label className="label" htmlFor="debt-dash-range">
              {t('debtDash.period')}
            </label>
            <select
              id="debt-dash-range"
              className="input"
              value={query.range.kind}
              onChange={(e) => {
                const kind = e.target.value as RangeKind;
                if (kind === 'custom') {
                  const period = data.query.period;
                  setFrom(period.from);
                  setTo(period.to);
                  setQuery((q) => ({ ...q, range: { kind, period } }));
                } else setQuery((q) => ({ ...q, range: { kind } }));
              }}
            >
              {[...DEBT_DASHBOARD_RANGES, 'custom' as const].map((r) => (
                <option key={r} value={r}>
                  {t(`debtDash.range.${r}`)}
                </option>
              ))}
            </select>
          </div>
          {data.currencies.length > 1 && (
            <div className="field">
              <label className="label" htmlFor="debt-dash-currency">
                {t('debtDash.currency')}
              </label>
              <select
                id="debt-dash-currency"
                className="input"
                value={data.query.currency}
                onChange={(e) =>
                  setQuery((q) => ({ ...q, currency: e.target.value as CurrencyCode }))
                }
              >
                {data.currencies.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      )}
      {query.range.kind === 'custom' && (
        <form
          className="field-row"
          onSubmit={(e) => {
            e.preventDefault();
            if (!from || !to || from > to) {
              setDateError(true);
              return;
            }
            setDateError(false);
            setQuery((q) => ({ ...q, range: { kind: 'custom', period: { from, to } } }));
          }}
        >
          <div className="field">
            <label className="label" htmlFor="debt-dash-from">
              {t('filter.from')}
            </label>
            <input
              id="debt-dash-from"
              className="input"
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
          </div>
          <div className="field">
            <label className="label" htmlFor="debt-dash-to">
              {t('filter.to')}
            </label>
            <input
              id="debt-dash-to"
              className="input"
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
            />
          </div>
          <div className="actions actions-start">
            <button type="submit" className="button-secondary">
              {t('debtDash.apply')}
            </button>
          </div>
          {dateError && (
            <p className="field-error" role="alert">
              {t('home.error.dates')}
            </p>
          )}
        </form>
      )}
      {view.isPending ? (
        <p role="status">{t('common.loading')}</p>
      ) : view.isError ? (
        <ScreenError message={t('error.generic')} onRetry={() => void view.refetch()} />
      ) : data ? (
        <OverviewBody data={data} />
      ) : (
        <div className="card" data-testid="debt-dash-empty">
          <EmptyState
            icon="money"
            title={t('debtDash.empty')}
            action={
              <Link className="button-primary link-button" href={debtEditHref()}>
                {t('debt.add')}
              </Link>
            }
          />
        </div>
      )}
    </section>
  );
}

function Line({ label, money, testId }: { label: ReactNode; money: Money; testId?: string }) {
  return (
    <div className="fact">
      <dt className="hint">{label}</dt>
      <dd data-testid={testId}>
        <AmountText money={money} />
      </dd>
    </div>
  );
}

function OverviewBody({ data }: { data: DebtDashboard }) {
  const { t, language } = useLanguage();
  const dates = useDates();
  const currency = data.query.currency;
  const money = (amountMinor: number): Money => ({ currency, amountMinor });
  const directions = [data.payable, data.receivable].filter(
    (d): d is DebtDirectionView => d !== null,
  );
  const span = directions.length > 1 ? 'span-6' : 'span-12';
  const { period } = data.query;
  const periodText = `${formatLocalDate(period.from, language, dates)} – ${formatLocalDate(
    period.to,
    language,
    dates,
  )}`;
  const { cash, expenses, income } = data;
  const parts = [
    { key: 'purchase', label: t('debtDash.purchases'), minor: expenses.byKind.purchase.grossMinor },
    { key: 'charge', label: t('debtDash.charges'), minor: expenses.byKind.charge.grossMinor },
    { key: 'interest', label: t('debtDash.interest'), minor: expenses.byKind.interest.grossMinor },
  ];
  return (
    <div className="page-grid debt-dash">
      {/* Safeguard 10: what is owed and coming up first, as of today. */}
      {directions.map((d) => (
        <div key={d.direction} className={`${span} home-column`}>
          <OwedCard view={d} currency={currency} />
        </div>
      ))}
      <section className="span-12 card" data-testid="debt-dash-coming" aria-labelledby="dd-coming">
        <h2 id="dd-coming" className="card-title">
          {t('debtDash.comingUp')}
        </h2>
        <p className="hint">{t('debtDash.forecastNote')}</p>
        {data.comingUp.length === 0 ? (
          <p className="hint" data-testid="debt-dash-coming-none">
            {t('debtDash.comingUp.none')}
          </p>
        ) : (
          <ul className="home-recent">
            {data.comingUp.map((row) => (
              <li
                key={row.key}
                data-testid="debt-dash-coming-row"
                data-direction={row.direction}
                data-overdue={row.overdue || undefined}
              >
                <TransactionListItem
                  icon="people"
                  title={row.title}
                  meta={[
                    formatLocalDate(row.date, language, dates),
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
                  href={row.debtId ? debtHref(row.debtId) : debtsHref}
                  {...(row.overdue ? { status: t('debtDash.overdue') } : {})}
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="span-12">
        <h2 className="section-title" data-testid="debt-dash-period">
          {t('debtDash.inPeriod')}
        </h2>
        <p className="hint">
          {periodText}. {t('debtDash.inPeriod.note')}
        </p>
      </div>
      {data.payable && (
        <section className="span-6 card" data-testid="debt-dash-expenses" aria-labelledby="dd-exp">
          <h3 id="dd-exp" className="card-title">
            {t('debtDash.expenses')}
          </h3>
          <p className="summary-figure" data-testid="debt-dash-expenses-net">
            <AmountText money={money(expenses.netMinor)} />
          </p>
          <p className="hint">{t('debtDash.expenses.hint')}</p>
          <dl className="facts">
            {parts.map((p) => (
              <Line key={p.key} label={p.label} money={money(p.minor)} testId={`dd-${p.key}`} />
            ))}
            {expenses.backMinor > 0 && (
              <Line
                label={t('debtDash.refunds')}
                money={money(-expenses.backMinor)}
                testId="dd-refunds"
              />
            )}
          </dl>
          {expenses.grossMinor > 0 && <PartsChart parts={parts} currency={currency} />}
          <Link
            className="section-link"
            href={historyHref(data.drill.expenses)}
            data-testid="debt-dash-expenses-link"
          >
            {t('debtDash.seeTransactions')}
          </Link>
        </section>
      )}
      {data.payable && (
        <section className="span-6 card" data-testid="debt-dash-cash" aria-labelledby="dd-cash">
          <h3 id="dd-cash" className="card-title">
            {t('debtDash.cashPaid')}
          </h3>
          <p className="summary-figure" data-testid="debt-dash-cash-paid">
            <AmountText money={money(cash.cashPaidMinor)} />
          </p>
          <p className="hint">{t('debtDash.cashPaid.hint')}</p>
          <dl className="facts">
            <Line label={t('debtDash.downPayments')} money={money(cash.downPaymentsMinor)} />
            <Line label={t('debtDash.principalRepaid')} money={money(cash.principalRepaidMinor)} />
            <Line label={t('debtDash.interestPaid')} money={money(cash.interestPaidMinor)} />
            <Line label={t('debtDash.chargesPaid')} money={money(cash.chargesPaidMinor)} />
          </dl>
          <p className="hint">{t('debtDash.paymentsNote')}</p>
        </section>
      )}
      {data.payable && cash.borrowedMinor > 0 && (
        <section className="span-6 card" data-testid="debt-dash-borrowed" aria-labelledby="dd-bor">
          <h3 id="dd-bor" className="card-title">
            {t('debtDash.borrowed')}
          </h3>
          <p className="summary-figure">
            <AmountText money={money(cash.borrowedMinor)} />
          </p>
          <p className="hint">{t('debtDash.borrowed.hint')}</p>
        </section>
      )}
      {data.receivable && (
        <section className="span-6 card" data-testid="debt-dash-lent" aria-labelledby="dd-lent">
          <h3 id="dd-lent" className="card-title">
            {t('debtDash.lent')}
          </h3>
          <dl className="facts">
            <Line label={t('debtDash.lentOut')} money={money(cash.lentMinor)} testId="dd-lent" />
            <Line
              label={t('debtDash.received')}
              money={money(cash.principalReceivedMinor)}
              testId="dd-received"
            />
            <Line
              label={t('debtDash.income')}
              money={money(income.grossMinor)}
              testId="dd-income"
            />
            {income.backMinor > 0 && (
              <Line
                label={t('debtDash.returned')}
                money={money(-income.backMinor)}
                testId="dd-returned"
              />
            )}
            <Line
              label={t('debtDash.incomeNet')}
              money={money(income.netMinor)}
              testId="dd-income-net"
            />
          </dl>
          <Link
            className="section-link"
            href={historyHref(data.drill.income)}
            data-testid="debt-dash-income-link"
          >
            {t('debtDash.seeTransactions')}
          </Link>
          <p className="hint">{t('debtDash.paymentsNote')}</p>
        </section>
      )}
      {directions.map((d) => (
        <NonCashCard key={d.direction} direction={d.direction} figures={d.nonCash} money={money} />
      ))}
      {directions.map((d) => (
        <section
          key={d.direction}
          className={`${span} card`}
          data-testid={`debt-dash-debts-${d.direction}`}
          aria-labelledby={`dd-debts-${d.direction}`}
        >
          <h2 id={`dd-debts-${d.direction}`} className="card-title">
            {t(`debtDash.debts.${d.direction}`)}
          </h2>
          {d.debts.length === 0 ? (
            <p className="hint">{t('debtDash.debts.none')}</p>
          ) : (
            <ul className="family-rows">
              {d.debts.map((row) => (
                <DebtRowView key={row.debtId} row={row} currency={currency} />
              ))}
            </ul>
          )}
        </section>
      ))}
      {data.anyClosed && (
        <div className="span-12">
          <Link
            className="section-link"
            href={screenHref('debts', { show: 'closed' })}
            data-testid="debt-dash-closed"
          >
            {t('debtDash.closed')}
          </Link>
        </div>
      )}
    </div>
  );
}

function OwedCard({ view, currency }: { view: DebtDirectionView; currency: CurrencyCode }) {
  const { t } = useLanguage();
  const money = (amountMinor: number): Money => ({ currency, amountMinor });
  const label = t(view.direction === 'payable' ? 'debtDash.iOwe' : 'debtDash.owedToMe');
  return (
    <div data-testid={`debt-dash-owed-${view.direction}`}>
      <PremiumBalanceCard
        label={label}
        money={money(view.outstandingMinor)}
        period={`${t('debtDash.asOfToday')} · ${t('debtDash.openCount', {
          count: String(view.openCount),
        })}`}
        icon={view.direction === 'payable' ? 'expense' : 'income'}
        amountTestId={`debt-dash-outstanding-${view.direction}`}
      >
        <dl className="balance-card-lines">
          {view.overdueCount > 0 && (
            <div data-testid={`debt-dash-overdue-${view.direction}`}>
              <dt>
                {t('debtDash.overdue')} (
                {t('debtDash.overdueCount', { count: String(view.overdueCount) })})
              </dt>
              <dd>
                <AmountText money={money(view.overdueMinor)} />
              </dd>
            </div>
          )}
          <div data-testid={`debt-dash-due-${view.direction}`}>
            <dt>
              {t(`debtDash.dueSoon.${view.direction}`)} (
              {t('debtDash.dueCount', { count: String(view.dueSoonCount) })})
            </dt>
            <dd>
              <AmountText money={money(view.dueSoonMinor)} />
            </dd>
          </div>
          {view.expectedInterestMinor !== null && (
            <div>
              <dt>{t('debtDash.expectedInterest')}</dt>
              <dd>
                <AmountText money={money(view.expectedInterestMinor)} />
              </dd>
            </div>
          )}
        </dl>
      </PremiumBalanceCard>
    </div>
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

/** Safeguard 8: reductions of what is owed that moved no money, by kind; only when any exist. */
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
    <section className="span-6 card" data-testid={`debt-dash-noncash-${direction}`}>
      <h3 className="card-title">{t(`debtDash.nonCash.${direction}`)}</h3>
      <dl className="facts">
        {lines.map((n) => (
          <Line key={n.field} label={t(n.label(direction))} money={money(figures[n.field])} />
        ))}
      </dl>
    </section>
  );
}

/**
 * Where the money went: the gross expense of each kind as a bar beside its own figure, so the
 * chart and the text always show the same numbers. Gross figures are never negative; refunds stay
 * in the text above.
 */
function PartsChart({
  parts,
  currency,
}: {
  parts: readonly { key: string; label: string; minor: number }[];
  currency: CurrencyCode;
}) {
  const { t } = useLanguage();
  const max = Math.max(1, ...parts.map((p) => p.minor));
  return (
    <figure className="debt-dash-chart" aria-labelledby="dd-chart">
      <figcaption id="dd-chart" className="hint">
        {t('debtDash.chart')}
      </figcaption>
      <ul className="debt-dash-bars">
        {parts.map((p) => (
          <li key={p.key}>
            <span className="debt-dash-bar-label">
              {p.label}: <AmountText money={{ currency, amountMinor: p.minor }} />
            </span>
            <span className="meter" aria-hidden="true">
              <span
                className="meter-fill"
                style={{ inlineSize: `${String(Math.round((p.minor / max) * 100))}%` }}
              />
            </span>
          </li>
        ))}
      </ul>
    </figure>
  );
}

function DebtRowView({ row, currency }: { row: DebtRow; currency: CurrencyCode }) {
  const { t, language } = useLanguage();
  const dates = useDates();
  const total = row.paidMinor + row.outstandingMinor;
  const share = total > 0 ? Math.floor((row.paidMinor * 100) / total) : 0;
  return (
    <li
      className="family-row"
      data-testid="debt-dash-row"
      data-counterparty={row.counterparty}
      data-overdue={row.overdue || undefined}
    >
      <div className="family-row-head">
        <Link className="family-row-name" href={debtHref(row.debtId)}>
          {row.counterparty}
          {row.label ? ` · ${row.label}` : ''}
        </Link>
        <span data-testid="debt-dash-row-owed">
          <AmountText money={{ currency, amountMinor: row.outstandingMinor }} />
        </span>
      </div>
      <div className="meter" aria-hidden="true">
        <span className="meter-fill" style={{ inlineSize: `${String(share)}%` }} />
      </div>
      <p className="hint">
        {row.overdue ? (
          <span className="badge badge-warning">{t('debtDash.overdue')}</span>
        ) : (
          <span className="badge">{t(`debt.status.${row.status}`)}</span>
        )}{' '}
        <span data-testid="debt-dash-row-paid">
          {t('debtDash.progress', {
            paid: formatAmount({ currency, amountMinor: row.paidMinor }, language).text,
            total: formatAmount({ currency, amountMinor: total }, language).text,
          })}
        </span>
        {row.nextDue && (
          <> · {t('debtDash.nextDue', { date: formatLocalDate(row.nextDue, language, dates) })}</>
        )}
      </p>
    </li>
  );
}
