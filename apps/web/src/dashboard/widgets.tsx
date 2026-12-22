'use client';

import type {
  DashboardWidget,
  HistoryRow,
  WalletOverview,
  WidgetData,
  WidgetId,
} from '@expense-planner/application';
import { incomeHistoryTypes, walletBalanceView } from '@expense-planner/application';
import type { HistoryFilter, HistoryFilterType, Money } from '@expense-planner/contracts';
import {
  categoryIconName,
  formatAmount,
  formatBasisPoints,
  formatDateTime,
  formatLocalDate,
  formatShortDate,
  toIsolatedText,
  type CategoryLook,
} from '@expense-planner/ui';
import { GoalsCard } from '../goals/GoalScreens.tsx';
import { CommitmentsCard } from './homeLayout.tsx';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { AmountText } from '../components/AmountText.tsx';
import {
  FinancialSummaryCard,
  FinancialTrendChart,
  PremiumBalanceCard,
  SpendingDonutChart,
  TransactionListItem,
  type ChartSlice,
} from '../components/premium.tsx';
import { QuickActions, WalletCard } from '../components/selectors.tsx';
import { historyRowParts } from '../history/HistoryScreen.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDates } from '../language/useDates.ts';
import { IncomeReturnLines, RefundLines } from '../refunds/RefundLines.tsx';
import { detailHref, editorHref, walletHref } from '../transactions/parts.ts';

// EP-050: one web renderer per widget id; a missing renderer is a compile error. PR 2C (EP-089)
// lays them out as the Premium Fintech Home: the summary and balances share the hero card, and
// every figure still comes from the widget's data (no money is computed here).

export interface WidgetContext {
  summary: WidgetData['tiles'];
  categoryNames: Record<string, string>;
  /** Icon and colour per category id (ADR-040, point 5). */
  looks: ReadonlyMap<string, CategoryLook>;
  link: (filter: Partial<HistoryFilter>) => string;
  text: (amountMinor: number) => string;
  money: (amountMinor: number) => Money;
  expenseTypes: HistoryFilterType[];
}

/** The widgets on display, by id; a missing one has no data and is not shown. */
export type WidgetMap = { [Id in WidgetId]?: WidgetData[Id] };

export function widgetMap(widgets: readonly DashboardWidget[]): WidgetMap {
  const map: Record<string, unknown> = {};
  for (const w of widgets) map[w.id] = w.data;
  return map;
}

const width = (value: number, max: number) => `${Math.round((Math.max(0, value) / max) * 100)}%`;

/** A labelled figure; every figure names what it counts (ADR-024). */
function Fact({ label, testId, children }: { label: string; testId: string; children: ReactNode }) {
  return (
    <div className="fact" data-testid={testId}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/**
 * The hero (P2-5): available cash as of today, then the period's income, expenses and net
 * cash flow, its opening and closing balance, and the other wallet figures, each labelled;
 * holdings and liabilities are never mixed.
 */
export function HeroCard({ ctx, widgets }: { ctx: WidgetContext; widgets: WidgetMap }) {
  const { t } = useLanguage();
  const { summary: s, money, link, expenseTypes } = ctx;
  const balances = widgets.balances;
  const savings = widgets.savings;
  return (
    <PremiumBalanceCard
      label={balances ? t('dash.availableCash') : t('home.closing')}
      money={money(balances ? balances.availableCashMinor : s.closingMinor)}
      amountTestId={balances ? 'balances-available' : undefined}
    >
      <Link
        className="hero-fact"
        data-testid="tile-income"
        href={link({ types: incomeHistoryTypes(s.incomeReturnsMinor) })}
      >
        <FinancialSummaryCard
          label={t(s.incomeReturnsMinor > 0 ? 'report.netIncome' : 'home.income')}
          money={money(s.incomeMinor)}
          tone="income"
        />
        <IncomeReturnLines
          currency={s.currency}
          grossMinor={s.grossIncomeMinor}
          returnedMinor={s.incomeReturnsMinor}
        />
      </Link>
      <Link className="hero-fact" data-testid="tile-expense" href={link({ types: expenseTypes })}>
        <FinancialSummaryCard
          label={t(s.refundsMinor > 0 ? 'report.net' : 'home.expense')}
          money={money(s.expenseMinor)}
          tone="expense"
        />
        <RefundLines
          currency={s.currency}
          grossMinor={s.grossExpenseMinor}
          refundsMinor={s.refundsMinor}
        />
      </Link>
      <dl className="hero-lines">
        <Fact label={t('home.opening')} testId="tile-opening">
          <AmountText money={money(s.openingMinor)} />
        </Fact>
        <Fact label={t('home.closing')} testId="tile-closing">
          <AmountText money={money(s.closingMinor)} />
        </Fact>
        {savings && (
          <Fact label={t('dash.netCashFlow')} testId="savings-cashflow">
            <AmountText money={money(savings.netCashFlowMinor)} />
          </Fact>
        )}
      </dl>
      {balances && (
        <dl className="hero-lines" data-testid="widget-balances">
          <Fact label={t('dash.holdings')} testId="balances-holdings">
            <AmountText money={money(balances.holdingsMinor)} />
          </Fact>
          {balances.restrictedMinor !== null && (
            <Fact label={t('dash.restricted')} testId="balances-restricted">
              <AmountText money={money(balances.restrictedMinor)} />
            </Fact>
          )}
          {/* EP-043 (ADR-031): investment wallets, counted once, never as available cash. */}
          {balances.investmentMinor !== null && (
            <Fact label={t('dash.investment')} testId="balances-investment">
              <AmountText money={money(balances.investmentMinor)} />
            </Fact>
          )}
          {balances.hasCredit && (
            <Fact label={t('dash.creditOwed')} testId="balances-owed">
              <AmountText money={money(balances.creditOwedMinor)} />
            </Fact>
          )}
        </dl>
      )}
    </PremiumBalanceCard>
  );
}

/** What the hero's figures count, in one closed disclosure so the hero stays compact. */
export function FigureNotes({ ctx, widgets }: { ctx: WidgetContext; widgets: WidgetMap }) {
  const { t } = useLanguage();
  return (
    <details className="home-notes">
      <summary>{t('home.about')}</summary>
      {widgets.balances && (
        <p className="hint">{t('dash.balancesNote', { currency: ctx.summary.currency })}</p>
      )}
      <p className="hint">{t('home.note', { currency: ctx.summary.currency })}</p>
    </details>
  );
}

export function HomeQuickActions() {
  const { t } = useLanguage();
  return (
    <QuickActions
      actions={[
        {
          id: 'expense',
          icon: 'expense',
          label: t('ds.quick.expense'),
          href: editorHref({ action: 'create', type: 'expense' }),
        },
        {
          id: 'income',
          icon: 'income',
          label: t('ds.quick.income'),
          href: editorHref({ action: 'create', type: 'income' }),
        },
        {
          id: 'transfer',
          icon: 'transfer',
          label: t('ds.quick.transfer'),
          href: editorHref({ action: 'create', type: 'transfer' }),
        },
        {
          id: 'template',
          icon: 'template',
          label: t('ds.quick.template'),
          href: '/more/templates/',
        },
      ]}
    />
  );
}

const HOME_WALLETS = 4;

/** Up to four active wallets, each in its own currency, as S06 shows them (D1). */
export function WalletsSection({ overview }: { overview: WalletOverview }) {
  const { t } = useLanguage();
  if (overview.active.length === 0) return null;
  const listed = overview.active.length + overview.archived.length;
  return (
    <section
      className="card home-section"
      data-testid="home-wallets"
      aria-labelledby="home-wallets"
    >
      <h2 id="home-wallets" className="card-title">
        {t('screen.S06')}
      </h2>
      <ul className="home-wallets">
        {overview.active.slice(0, HOME_WALLETS).map(({ wallet, balanceMinor }) => (
          <li key={wallet.id} data-wallet={wallet.name}>
            <WalletCard
              name={wallet.name}
              type={wallet.type}
              currency={wallet.currency}
              view={walletBalanceView(wallet.type, balanceMinor)}
              href={walletHref(wallet.id)}
            />
          </li>
        ))}
      </ul>
      <Link href="/wallets/" className="section-link">
        {t('home.allWallets', { count: String(listed) })}
      </Link>
    </section>
  );
}

export const HOME_RECENT = 5;

/** The newest rows of the S03 list that "See transactions" opens (D2), so they match it. */
export function RecentSection({ rows, ctx }: { rows: readonly HistoryRow[]; ctx: WidgetContext }) {
  const { language, t } = useLanguage();
  const dates = useDates();
  if (rows.length === 0) return null;
  return (
    <section className="card home-section" data-testid="home-recent" aria-labelledby="home-recent">
      <h2 id="home-recent" className="card-title">
        {t('home.recent')}
      </h2>
      <ul className="home-recent">
        {rows.slice(0, HOME_RECENT).map((row) => {
          const p = historyRowParts(row, t);
          const look = p.categoryId ? ctx.looks.get(p.categoryId) : undefined;
          return (
            <li key={row.ref.id} data-testid="recent-row" data-type={row.record.type}>
              <TransactionListItem
                icon={look?.icon ?? categoryIconName(null)}
                colorKey={look?.key}
                title={p.title}
                meta={`${p.where} · ${formatDateTime(p.at.occurredAt, p.at.occurredTz, language, dates)}`}
                money={p.money}
                {...(p.kind ? { kind: p.kind } : {})}
                href={detailHref(row.ref)}
                transfer={row.record.type === 'transfer'}
                voided={p.voided}
                {...(p.voided ? { status: t('tx.voided') } : {})}
              />
            </li>
          );
        })}
      </ul>
      <Link href={ctx.link({})} className="section-link">
        {t('home.seeTransactions')}
      </Link>
    </section>
  );
}

type Renderers = { [Id in WidgetId]: (data: WidgetData[Id], ctx: WidgetContext) => ReactNode };

/** The sections below the hero; tiles and balances are drawn by HeroCard. */
const RENDERERS: Renderers = {
  tiles: () => null,
  balances: () => null,
  priorities: (data, ctx) => <Priorities data={data} ctx={ctx} />,
  categories: (data, ctx) => <Categories data={data} ctx={ctx} />,
  trend: (data, ctx) => <Trend data={data} ctx={ctx} />,
  savings: (data, ctx) => <Savings data={data} ctx={ctx} />,
  budgetsMonth: (data) => <BudgetsMonth data={data} />,
  debts: (data) => <Debts data={data} />,
  goals: (data) => <GoalsCard summaries={data.goals} count={data.count} />,
  commitments: (data) => <CommitmentsCard data={data} />,
};

export function renderWidget<Id extends WidgetId>(
  id: Id,
  widgets: WidgetMap,
  ctx: WidgetContext,
): ReactNode {
  const data = widgets[id];
  if (data === undefined) return null;
  return (RENDERERS[id] as (data: WidgetData[Id], ctx: WidgetContext) => ReactNode)(data, ctx);
}

function Priorities({ data, ctx }: { data: WidgetData['priorities']; ctx: WidgetContext }) {
  const { t } = useLanguage();
  const max = Math.max(1, ...data.map((p) => p.totalMinor));
  return (
    <div className="card home-section" data-testid="widget-priorities">
      <h2 className="card-title">{t('home.priorities')}</h2>
      <ul className="bars">
        {data.map((p) => (
          <li key={p.priority ?? 'none'}>
            <Link
              className="bar-row"
              href={ctx.link({ types: ctx.expenseTypes, priorities: [p.priority ?? 'none'] })}
            >
              <span className="bar-label">
                {p.priority ? t(`priority.${p.priority}`) : t('filter.priority.none')}
              </span>
              <span className="bar-value">{ctx.text(p.totalMinor)}</span>
              {p.totalMinor > 0 && (
                <span
                  className="bar"
                  aria-hidden
                  style={{ inlineSize: width(p.totalMinor, max) }}
                />
              )}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Spending by category (EP-092): a donut in the categories' colours, its table carrying the
 * exact amounts, links to S03 and the subcategories. A negative category (refunds above its
 * spending, ADR-025) shows its amount but takes no share, as on S10.
 */
function Categories({ data, ctx }: { data: WidgetData['categories']; ctx: WidgetContext }) {
  const { t } = useLanguage();
  const nameOf = (id: string) => ctx.categoryNames[id] ?? '';
  const link = (categoryId: string) =>
    ctx.link({ types: ctx.expenseTypes, categoryIds: [categoryId] });
  const slices: ChartSlice[] = data.map((c) => ({
    key: c.categoryId,
    label: nameOf(c.categoryId),
    money: ctx.money(c.totalMinor),
    colorKey: ctx.looks.get(c.categoryId)?.key,
    href: link(c.categoryId),
    ...(c.subcategories.length > 0
      ? {
          detail: (
            <details className="bar-details">
              <summary>{t('cat.expand', { name: nameOf(c.categoryId) })}</summary>
              <ul className="bars">
                {c.directMinor !== 0 && (
                  <li className="bar-row">
                    <span className="bar-label">
                      {t('home.direct', { name: nameOf(c.categoryId) })}
                    </span>
                    <span className="bar-value">{ctx.text(c.directMinor)}</span>
                  </li>
                )}
                {c.subcategories.map((sub) => (
                  <li key={sub.categoryId}>
                    <Link className="bar-row" href={link(sub.categoryId)}>
                      <span className="bar-label">{nameOf(sub.categoryId)}</span>
                      <span className="bar-value">{ctx.text(sub.totalMinor)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </details>
          ),
        }
      : {}),
  }));
  // The ring's total is what the ring draws: the categories with a share.
  const drawn = data.reduce((sum, c) => sum + Math.max(0, c.totalMinor), 0);
  return (
    <div className="card home-section" data-testid="categories">
      <SpendingDonutChart title={t('home.categories')} slices={slices} total={ctx.money(drawn)} />
    </div>
  );
}

/** Spending per day (or week) as bars, with today's income and expense lines as its table. */
function Trend({ data, ctx }: { data: WidgetData['trend']; ctx: WidgetContext }) {
  const { language, t } = useLanguage();
  const range = (from: string, to: string, format: typeof formatLocalDate) =>
    from === to ? format(from, language) : `${format(from, language)} – ${format(to, language)}`;
  return (
    <div className="card home-section" data-testid="widget-trend">
      <FinancialTrendChart
        title={t('home.trend.spending')}
        points={data.map((b) => ({
          key: b.from,
          label: range(b.from, b.to, formatShortDate),
          money: ctx.money(b.expenseMinor),
        }))}
      />
      <details className="bar-details">
        <summary>{t('home.trend.figures')}</summary>
        <ul className="bars trend">
          {data.map((b) => (
            <li key={b.from} className="trend-row">
              <span className="bar-label">
                {t('home.bucket', {
                  date: range(b.from, b.to, formatLocalDate),
                  income: ctx.text(b.incomeMinor),
                  expense: ctx.text(b.expenseMinor),
                })}
              </span>
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}

/** Operating savings and its rate (ADR-024); net cash flow is on the hero. */
function Savings({ data, ctx }: { data: WidgetData['savings']; ctx: WidgetContext }) {
  const { t } = useLanguage();
  const money = (amountMinor: number) => ({ currency: data.currency, amountMinor });
  return (
    <div className="card home-section" data-testid="widget-savings">
      <h2 className="card-title">{t('dash.savings')}</h2>
      <dl className="facts">
        <Fact label={t('dash.operatingSavings')} testId="savings-net">
          <AmountText money={money(data.netMinor)} />
        </Fact>
        <Fact label={t('dash.savingsRate')} testId="savings-rate">
          {data.rateBp === null ? (
            t('dash.savingsRate.none')
          ) : (
            <bdi dir="ltr">{formatBasisPoints(data.rateBp)}</bdi>
          )}
        </Fact>
      </dl>
      <p className="hint">{t('dash.savingsNote')}</p>
      <Link href={ctx.link({})} className="section-link">
        {t('home.seeTransactions')}
      </Link>
    </div>
  );
}

function BudgetsMonth({ data }: { data: WidgetData['budgetsMonth'] }) {
  const { language, t } = useLanguage();
  const percent = Math.floor(Math.max(0, data.utilizationBp) / 100);
  const text = (amountMinor: number) =>
    toIsolatedText(formatAmount({ currency: data.currency, amountMinor }, language));
  return (
    <div className="card home-section" data-testid="widget-budgets">
      <h2 className="card-title">{t('dash.budgetsMonth')}</h2>
      <p className="hint">
        {formatLocalDate(data.month.from, language)} – {formatLocalDate(data.month.to, language)}
      </p>
      <p data-testid="budgets-spent">
        {t('dash.budgetsSpent', {
          spent: text(data.spentMinor),
          budgeted: text(data.budgetedMinor),
        })}
      </p>
      <div
        className="meter"
        role="meter"
        aria-label={t('dash.budgetsMonth')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.min(percent, 100)}
        aria-valuetext={t('bud.used', { percent: String(percent) })}
      >
        <span
          className={`meter-fill budget-${data.status}`}
          style={{ inlineSize: `${Math.min(percent, 100)}%` }}
        />
      </div>
      <p className="hint" data-testid="budgets-used">
        {t('bud.used', { percent: String(percent) })} ·{' '}
        {t('dash.budgetsStatus', {
          approaching: String(data.approaching),
          exceeded: String(data.exceeded),
        })}
      </p>
      <Link href="/budget/" className="section-link">
        {t('dash.seeBudgets')}
      </Link>
    </div>
  );
}

/** EP-016 (D9): what is owed each way in the S02 currency, while an open debt exists. */
function Debts({ data }: { data: WidgetData['debts'] }) {
  const { t } = useLanguage();
  return (
    <div className="card home-section" data-testid="widget-debts">
      <h2 className="card-title">{t('dash.debts')}</h2>
      <dl className="facts">
        <div className="fact">
          <dt className="hint">{t('dash.debts.owedToMe')}</dt>
          <dd data-testid="debts-owed-to-me">
            <AmountText money={{ currency: data.currency, amountMinor: data.owedToMeMinor }} />
          </dd>
        </div>
        <div className="fact">
          <dt className="hint">{t('dash.debts.iOwe')}</dt>
          <dd data-testid="debts-i-owe">
            <AmountText money={{ currency: data.currency, amountMinor: data.iOweMinor }} />
          </dd>
        </div>
      </dl>
      <Link href="/more/debts/" className="section-link">
        {t('dash.debts.link')}
      </Link>
      {/* EP-057 (D1): S21, with the figures above in more detail. */}
      <Link href="/more/debt-overview/" className="section-link" data-testid="debts-overview-link">
        {t('debtDash.homeLink')}
      </Link>
    </div>
  );
}
