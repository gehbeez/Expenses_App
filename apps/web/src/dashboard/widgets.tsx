'use client';

import type {
  DashboardView,
  DashboardWidget,
  WidgetData,
  WidgetId,
} from '@expense-planner/application';
import type { HistoryFilter, HistoryFilterType, Money } from '@expense-planner/contracts';
import {
  formatAmount,
  formatBasisPoints,
  formatLocalDate,
  toIsolatedText,
} from '@expense-planner/ui';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { AmountText } from '../components/AmountText.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { RefundLines } from '../refunds/RefundLines.tsx';

// EP-050: one web renderer per widget id. A missing renderer is a compile error, so a widget
// cannot be registered without a way to show it. Markup of today's S02 sections is unchanged.

export interface WidgetContext {
  summary: WidgetData['tiles'];
  categoryNames: Record<string, string>;
  link: (filter: Partial<HistoryFilter>) => string;
  text: (amountMinor: number) => string;
  money: (amountMinor: number) => Money;
  expenseTypes: HistoryFilterType[];
}

const CORE: readonly WidgetId[] = ['tiles', 'priorities', 'categories', 'trend'];

/** The last of today's S02 sections on display; the history link follows it. */
export function LAST_CORE_WIDGET(view: DashboardView): WidgetId | undefined {
  return view.widgets.filter((w) => CORE.includes(w.id)).at(-1)?.id;
}

const width = (value: number, max: number) => `${Math.round((Math.max(0, value) / max) * 100)}%`;

type Renderers = { [Id in WidgetId]: (data: WidgetData[Id], ctx: WidgetContext) => ReactNode };

const RENDERERS: Renderers = {
  tiles: (_s, ctx) => <Tiles ctx={ctx} />,
  priorities: (data, ctx) => <Priorities data={data} ctx={ctx} />,
  categories: (data, ctx) => <Categories data={data} ctx={ctx} />,
  trend: (data, ctx) => <Trend data={data} ctx={ctx} />,
  balances: (data) => <Balances data={data} />,
  savings: (data, ctx) => <Savings data={data} ctx={ctx} />,
  budgetsMonth: (data) => <BudgetsMonth data={data} />,
  debts: (data) => <Debts data={data} />,
};

export function renderWidget(widget: DashboardWidget, ctx: WidgetContext): ReactNode {
  const render = RENDERERS[widget.id] as (data: unknown, ctx: WidgetContext) => ReactNode;
  return render(widget.data, ctx);
}

function Tiles({ ctx }: { ctx: WidgetContext }) {
  const { t } = useLanguage();
  const { summary: s, money, link, expenseTypes } = ctx;
  return (
    <>
      <div className="tiles">
        <div className="card tile" data-testid="tile-opening">
          <p className="label">{t('home.opening')}</p>
          <p className="balance">
            <AmountText money={money(s.openingMinor)} />
          </p>
        </div>
        <div className="card tile" data-testid="tile-closing">
          <p className="label">{t('home.closing')}</p>
          <p className="balance">
            <AmountText money={money(s.closingMinor)} />
          </p>
        </div>
        <Link className="card tile" data-testid="tile-income" href={link({ types: ['income'] })}>
          <span className="label">{t('home.income')}</span>
          <span className="balance">
            <AmountText money={money(s.incomeMinor)} kind="income" />
          </span>
        </Link>
        <Link className="card tile" data-testid="tile-expense" href={link({ types: expenseTypes })}>
          <span className="label">{t(s.refundsMinor > 0 ? 'report.net' : 'home.expense')}</span>
          <span className="balance">
            <AmountText money={money(s.expenseMinor)} kind="expense" />
          </span>
          <RefundLines
            currency={s.currency}
            grossMinor={s.grossExpenseMinor}
            refundsMinor={s.refundsMinor}
          />
        </Link>
      </div>
      <p className="hint">{t('home.note', { currency: s.currency })}</p>
    </>
  );
}

function Priorities({ data, ctx }: { data: WidgetData['priorities']; ctx: WidgetContext }) {
  const { t } = useLanguage();
  const max = Math.max(1, ...data.map((p) => p.totalMinor));
  return (
    <div className="card">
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

function Categories({ data, ctx }: { data: WidgetData['categories']; ctx: WidgetContext }) {
  const { t } = useLanguage();
  const max = Math.max(1, ...data.map((c) => c.totalMinor));
  const nameOf = (id: string) => ctx.categoryNames[id] ?? '';
  const link = (categoryId: string) =>
    ctx.link({ types: ctx.expenseTypes, categoryIds: [categoryId] });
  return (
    <div className="card" data-testid="categories">
      <h2 className="card-title">{t('home.categories')}</h2>
      <ul className="bars">
        {data.map((c) => (
          <li key={c.categoryId} data-category={nameOf(c.categoryId)}>
            <Link className="bar-row" href={link(c.categoryId)}>
              <span className="bar-label">{nameOf(c.categoryId)}</span>
              <span className="bar-value">{ctx.text(c.totalMinor)}</span>
              {c.totalMinor > 0 && (
                <span
                  className="bar"
                  aria-hidden
                  style={{ inlineSize: width(c.totalMinor, max) }}
                />
              )}
            </Link>
            {c.subcategories.length > 0 && (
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
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Trend({ data, ctx }: { data: WidgetData['trend']; ctx: WidgetContext }) {
  const { language, t } = useLanguage();
  const max = Math.max(1, ...ctx.summary.buckets.flatMap((b) => [b.incomeMinor, b.expenseMinor]));
  return (
    <div className="card">
      <h2 className="card-title">{t('home.trend')}</h2>
      <ul className="bars trend">
        {data.map((b) => (
          <li key={b.from} className="trend-row">
            <span className="bar-label">
              {t('home.bucket', {
                date:
                  b.from === b.to
                    ? formatLocalDate(b.from, language)
                    : `${formatLocalDate(b.from, language)} – ${formatLocalDate(b.to, language)}`,
                income: ctx.text(b.incomeMinor),
                expense: ctx.text(b.expenseMinor),
              })}
            </span>
            <span
              className="bar bar-income"
              aria-hidden
              style={{ inlineSize: width(b.incomeMinor, max) }}
            />
            <span
              className="bar bar-expense"
              aria-hidden
              style={{ inlineSize: width(b.expenseMinor, max) }}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A labelled figure; every figure names what it counts (ADR-024). */
function Fact({ label, testId, children }: { label: string; testId: string; children: ReactNode }) {
  return (
    <div className="fact" data-testid={testId}>
      <dt className="hint">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function Balances({ data }: { data: WidgetData['balances'] }) {
  const { t } = useLanguage();
  const money = (amountMinor: number) => ({ currency: data.currency, amountMinor });
  return (
    <div className="card" data-testid="widget-balances">
      <h2 className="card-title">{t('dash.balances')}</h2>
      <dl className="facts">
        <Fact label={t('dash.availableCash')} testId="balances-available">
          <AmountText money={money(data.availableCashMinor)} />
        </Fact>
        <Fact label={t('dash.holdings')} testId="balances-holdings">
          <AmountText money={money(data.holdingsMinor)} />
        </Fact>
        {data.restrictedMinor !== null && (
          <Fact label={t('dash.restricted')} testId="balances-restricted">
            <AmountText money={money(data.restrictedMinor)} />
          </Fact>
        )}
        {data.hasCredit && (
          <Fact label={t('dash.creditOwed')} testId="balances-owed">
            <AmountText money={money(data.creditOwedMinor)} />
          </Fact>
        )}
      </dl>
      <p className="hint">{t('dash.balancesNote', { currency: data.currency })}</p>
      <Link href="/wallets/">{t('dash.seeWallets')}</Link>
    </div>
  );
}

function Savings({ data, ctx }: { data: WidgetData['savings']; ctx: WidgetContext }) {
  const { t } = useLanguage();
  const money = (amountMinor: number) => ({ currency: data.currency, amountMinor });
  return (
    <div className="card" data-testid="widget-savings">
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
        <Fact label={t('dash.netCashFlow')} testId="savings-cashflow">
          <AmountText money={money(data.netCashFlowMinor)} />
        </Fact>
      </dl>
      <p className="hint">{t('dash.savingsNote')}</p>
      <Link href={ctx.link({})}>{t('home.seeTransactions')}</Link>
    </div>
  );
}

function BudgetsMonth({ data }: { data: WidgetData['budgetsMonth'] }) {
  const { language, t } = useLanguage();
  const percent = Math.floor(Math.max(0, data.utilizationBp) / 100);
  const text = (amountMinor: number) =>
    toIsolatedText(formatAmount({ currency: data.currency, amountMinor }, language));
  return (
    <div className="card" data-testid="widget-budgets">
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
      <Link href="/budget/">{t('dash.seeBudgets')}</Link>
    </div>
  );
}

/** EP-016 (D9): what is owed each way in the S02 currency, while an open debt exists. */
function Debts({ data }: { data: WidgetData['debts'] }) {
  const { t } = useLanguage();
  return (
    <div className="card" data-testid="widget-debts">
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
      <Link href="/more/debts/">{t('dash.debts.link')}</Link>
    </div>
  );
}
