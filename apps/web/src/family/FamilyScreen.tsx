'use client';

// S22 Family Spending (EP-058; Batch 11 section 3, D9, O1): one currency's eligible spending
// divided by person. Rows, Not attributed and Unallocated add up exactly to the total; each row
// opens S03 with the For filter and the same filters. A view only: it posts nothing.
import {
  drillDownFilter,
  familyPersonDetail,
  familyScreen,
  type FamilyPersonRow,
  type FamilyScreenQuery,
  type FamilySpendingQuery,
  type MemberBudgetCard,
  type StatisticsRange,
} from '@expense-planner/application';
import type { CurrencyCode, HistoryFilter } from '@expense-planner/contracts';
import type { PersonFigures } from '@expense-planner/domain';
import { formatMonth, personDisplayName } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { useServices } from '../app-state/AppProvider.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { IncompleteNotice } from '../components/IncompleteNotice.tsx';
import { FinancialTrendChart } from '../components/premium.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { historyHref } from '../history/HistoryScreen.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { ConflictBanner } from '../sync/ConflictReview.tsx';

const RANGES = ['thisMonth', 'last3Months', 'thisYear', 'custom'] as const;

export function FamilyScreen() {
  const { deps, active } = useServices();
  const { language, t } = useLanguage();
  const [query, setQuery] = useState<FamilyScreenQuery>({
    range: { kind: 'thisMonth' },
    currency: null,
    personIds: [],
    categoryIds: [],
    walletIds: [],
  });
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [dateError, setDateError] = useState(false);
  const screen = useQuery({
    queryKey: ['family', 'screen', query],
    queryFn: () => familyScreen(deps, active, query),
    placeholderData: (previous) => previous,
  });
  const set = (changes: Partial<FamilyScreenQuery>) => setQuery((q) => ({ ...q, ...changes }));
  const toggle = (key: 'personIds' | 'categoryIds' | 'walletIds', id: string) =>
    set({
      [key]: query[key].includes(id) ? query[key].filter((x) => x !== id) : [...query[key], id],
    });
  const data = screen.data;
  const checks = (
    legend: string,
    items: readonly { id: string; name: string }[],
    key: 'personIds' | 'categoryIds' | 'walletIds',
  ) =>
    items.length === 0 ? null : (
      <fieldset className="field">
        <legend className="label">{legend}</legend>
        <div className="check-grid">
          {items.map((item) => (
            <label key={item.id} className="check">
              <input
                type="checkbox"
                checked={query[key].includes(item.id)}
                onChange={() => toggle(key, item.id)}
              />
              <span>{item.name}</span>
            </label>
          ))}
        </div>
      </fieldset>
    );
  const filtered = query.personIds.length + query.categoryIds.length + query.walletIds.length > 0;
  return (
    <section className="screen screen-wide" data-screen-id="S22" aria-labelledby="screen-title">
      <h1 id="screen-title" className="screen-title">
        {t('screen.S22')}
      </h1>
      <ConflictBanner />
      <IncompleteNotice count={data?.view?.unreadable} />
      <div className="field-row">
        <div className="field">
          <label className="label" htmlFor="family-range">
            {t('family.period')}
          </label>
          <select
            id="family-range"
            className="input"
            value={query.range.kind}
            onChange={(e) => {
              const kind = e.target.value as StatisticsRange['kind'];
              if (kind === 'custom') {
                const period = data?.query.period ?? { from: '2026-01-01', to: '2026-12-31' };
                setFrom(period.from);
                setTo(period.to);
                set({ range: { kind, period } });
              } else set({ range: { kind } });
            }}
          >
            {RANGES.map((r) => (
              <option key={r} value={r}>
                {t(`stats.range.${r}`)}
              </option>
            ))}
          </select>
        </div>
        {data && data.currencies.length > 1 && (
          <div className="field">
            <label className="label" htmlFor="family-currency">
              {t('family.currency')}
            </label>
            <select
              id="family-currency"
              className="input"
              value={data.query.currency}
              onChange={(e) => set({ currency: e.target.value as CurrencyCode })}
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
            set({ range: { kind: 'custom', period: { from, to } } });
          }}
        >
          <div className="field">
            <label className="label" htmlFor="family-from">
              {t('filter.from')}
            </label>
            <input
              id="family-from"
              className="input"
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
          </div>
          <div className="field">
            <label className="label" htmlFor="family-to">
              {t('filter.to')}
            </label>
            <input
              id="family-to"
              className="input"
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
            />
          </div>
          <div className="actions actions-start">
            <button type="submit" className="button-secondary">
              {t('family.apply')}
            </button>
          </div>
          {dateError && (
            <p className="field-error" role="alert">
              {t('home.error.dates')}
            </p>
          )}
        </form>
      )}
      {data && (
        <details className="card" data-testid="family-filters" open={filtered || undefined}>
          <summary>{t('family.filters')}</summary>
          {checks(
            t('family.people'),
            data.people.map((p) => ({
              id: p.id,
              name: personDisplayName(p.name, p.id === data.selfPersonId, language),
            })),
            'personIds',
          )}
          {checks(t('family.categories'), data.categories, 'categoryIds')}
          {checks(t('family.wallets'), data.wallets, 'walletIds')}
          {filtered && (
            <button
              type="button"
              className="button-secondary button-compact"
              onClick={() => set({ personIds: [], categoryIds: [], walletIds: [] })}
            >
              {t('family.reset')}
            </button>
          )}
        </details>
      )}
      {screen.isPending ? (
        <p role="status">{t('common.loading')}</p>
      ) : screen.isError ? (
        <ScreenError message={t('error.generic')} onRetry={() => void screen.refetch()} />
      ) : data?.view ? (
        <FamilyBody data={data} />
      ) : (
        <p className="card empty">{t('family.empty')}</p>
      )}
    </section>
  );
}

function FamilyBody({ data }: { data: Awaited<ReturnType<typeof familyScreen>> }) {
  const { t } = useLanguage();
  const view = data.view!;
  const { query } = data;
  const { spending } = view;
  const currency = query.currency;
  const money = (amountMinor: number) => ({ currency, amountMinor });
  // Every row opens S03 with the dashboard's filters and its own For facet (section 3).
  const drill = (facets: Partial<HistoryFilter>) =>
    historyHref(
      drillDownFilter(query.period, currency, {
        types: ['expense', 'refund'],
        categoryIds: query.categoryIds,
        walletIds: query.walletIds,
        ...facets,
      }),
    );
  const total = spending.total.netMinor;
  // Section 3: budget figures only for one calendar month, and with a category filter only when it
  // matches the budget's own categories; never with a wallet filter, which budgets do not have.
  const sameSet = (a: readonly string[], b: readonly string[]) =>
    a.length === b.length && a.every((x) => b.includes(x));
  const budgetOf = (personId: string): MemberBudgetCard | undefined =>
    data.singleMonth === null || query.walletIds.length > 0
      ? undefined
      : view.budgets.find(
          (c) => c.budget.personId === personId && sameSet(c.budget.categoryIds, query.categoryIds),
        );
  if (spending.total.grossMinor === 0 && spending.total.refundsMinor === 0) {
    return <p className="card empty">{t('family.empty')}</p>;
  }
  return (
    <>
      <section className="balance-card" data-testid="family-total">
        <p className="balance-card-label">{t('family.total')}</p>
        <p className="balance-card-amount">
          <AmountText money={money(total)} />
        </p>
        {spending.total.refundsMinor > 0 && (
          <dl className="balance-card-lines">
            <div>
              <dt>{t('family.gross')}</dt>
              <dd>
                <AmountText money={money(spending.total.grossMinor)} />
              </dd>
            </div>
            <div>
              <dt>{t('family.refunds')}</dt>
              <dd>
                <AmountText money={money(spending.total.refundsMinor)} />
              </dd>
            </div>
          </dl>
        )}
      </section>
      <p className="hint" data-testid="family-reconcile">
        {t('family.reconcile')}
      </p>
      {view.people.length === 0 && <p className="hint">{t('family.noneAttributed')}</p>}
      <ul className="family-rows" data-testid="family-rows">
        {view.people.map((row) => (
          <PersonRowView
            key={row.personId}
            row={row}
            total={total}
            query={query}
            budget={budgetOf(row.personId)}
            href={drill({ forPersonIds: [row.personId] })}
          />
        ))}
        <FigureRow
          testId="family-not-attributed"
          name={t('family.notAttributed')}
          figures={spending.notAttributed}
          total={total}
          currency={currency}
          href={drill({ forNotAttributed: true })}
        />
        {spending.unallocated.netMinor !== 0 && (
          <FigureRow
            testId="family-unallocated"
            name={t('family.unallocated')}
            hint={t('family.unallocated.hint')}
            figures={spending.unallocated}
            total={total}
            currency={currency}
          />
        )}
      </ul>
    </>
  );
}

/** Share of the total in whole percent, rounded down; none when the total is not above zero. */
function shareOf(netMinor: number, total: number): number | null {
  return total > 0 && netMinor > 0 ? Math.floor((netMinor * 100) / total) : null;
}

function FigureRow({
  testId,
  name,
  hint,
  figures,
  total,
  currency,
  href,
}: {
  testId: string;
  name: string;
  hint?: string;
  figures: PersonFigures;
  total: number;
  currency: CurrencyCode;
  href?: string;
}) {
  const { t } = useLanguage();
  const share = shareOf(figures.netMinor, total);
  return (
    <li className="family-row card" data-testid={testId}>
      <div className="family-row-head">
        {href ? (
          <Link className="family-row-name" href={href}>
            {name}
          </Link>
        ) : (
          <span className="family-row-name">{name}</span>
        )}
        <span data-testid="family-amount">
          <AmountText money={{ currency, amountMinor: figures.netMinor }} />
        </span>
      </div>
      {hint && <p className="hint">{hint}</p>}
      {share !== null && (
        <>
          <div className="meter" aria-hidden="true">
            <span className="meter-fill" style={{ inlineSize: `${String(share)}%` }} />
          </div>
          <span className="hint">{t('family.share', { percent: String(share) })}</span>
        </>
      )}
    </li>
  );
}

function PersonRowView({
  row,
  total,
  query,
  budget,
  href,
}: {
  row: FamilyPersonRow;
  total: number;
  query: FamilySpendingQuery;
  budget: MemberBudgetCard | undefined;
  href: string;
}) {
  const { language, t } = useLanguage();
  const [open, setOpen] = useState(false);
  const name = `${personDisplayName(row.name, row.isSelf, language)}${
    row.archived ? ` (${t('family.archived')})` : ''
  }`;
  const share = shareOf(row.figures.netMinor, total);
  const money = (amountMinor: number) => ({ currency: query.currency, amountMinor });
  return (
    <li className="family-row card" data-testid="family-row" data-person={row.name}>
      <div className="family-row-head">
        <Link className="family-row-name" href={href}>
          {name}
        </Link>
        <span data-testid="family-amount">
          <AmountText money={money(row.figures.netMinor)} />
        </span>
      </div>
      {share !== null && (
        <>
          <div className="meter" aria-hidden="true">
            <span className="meter-fill" style={{ inlineSize: `${String(share)}%` }} />
          </div>
          <span className="hint">{t('family.share', { percent: String(share) })}</span>
        </>
      )}
      {budget && (
        <dl className="facts budget-facts" data-testid="family-budget">
          <div className="fact">
            <dt className="hint">{t('family.budget')}</dt>
            <dd>
              <AmountText money={money(budget.budget.limitMinor)} />
            </dd>
          </div>
          <div className="fact">
            <dt className="hint">{t('family.spent')}</dt>
            <dd>
              <AmountText money={money(budget.use.spentMinor)} />
            </dd>
          </div>
          <div className="fact">
            <dt className="hint">
              {budget.use.leftMinor < 0 ? t('family.overBy') : t('family.left')}
            </dt>
            <dd>
              <AmountText money={money(Math.abs(budget.use.leftMinor))} />
            </dd>
          </div>
          <div className="fact">
            <dt className="hint">{t('family.used')}</dt>
            <dd>
              {t('bud.used', { percent: String(Math.floor(budget.use.utilizationBp / 100)) })}
            </dd>
          </div>
        </dl>
      )}
      <button
        type="button"
        className="button-secondary button-compact"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {t('family.details', { name: row.name })}
      </button>
      {open && <PersonDetails query={query} personId={row.personId} />}
    </li>
  );
}

function PersonDetails({ query, personId }: { query: FamilySpendingQuery; personId: string }) {
  const { active } = useServices();
  const { t, language } = useLanguage();
  const detail = useQuery({
    queryKey: ['family', 'person-detail', query, personId],
    queryFn: () => familyPersonDetail(active, query, personId),
  });
  if (detail.isPending) return <p role="status">{t('common.loading')}</p>;
  if (detail.isError) {
    return <ScreenError message={t('error.generic')} onRetry={() => void detail.refetch()} />;
  }
  const money = (amountMinor: number) => ({ currency: query.currency, amountMinor });
  return (
    <div className="family-details" data-testid="family-details">
      {detail.data.topCategories.length > 0 && (
        <>
          <h3 className="card-title">{t('family.topCategories')}</h3>
          <dl className="facts">
            {detail.data.topCategories.map((c) => (
              <div className="fact" key={c.categoryId}>
                <dt className="hint">{c.name}</dt>
                <dd>
                  <AmountText money={money(c.netMinor)} />
                </dd>
              </div>
            ))}
          </dl>
        </>
      )}
      <FinancialTrendChart
        title={t('family.trend')}
        points={detail.data.trend.map((m) => ({
          key: m.month,
          label: formatMonth(m.month, language),
          money: money(m.netMinor),
        }))}
      />
    </div>
  );
}
