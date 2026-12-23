'use client';

import {
  drillDownFilter,
  expenseHistoryTypes,
  BUDGET_DASHBOARD_RULES,
  BudgetError,
  archiveBudget,
  budgetMonth,
  currentMonth,
  shiftMonth,
  unarchiveBudget,
  type BudgetCard,
} from '@expense-planner/application';
import { formatAmount, formatMonth, toIsolatedText, type CategoryLook } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { useServices } from '../app-state/AppProvider.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { Icon } from '../components/Icon.tsx';
import { CategoryIcon, EmptyState } from '../components/premium.tsx';
import { useCategoryLooks } from '../components/categoryLooks.ts';
import { historyHref } from '../history/HistoryScreen.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { IncompleteNotice } from '../components/IncompleteNotice.tsx';
import { ConflictBanner } from '../sync/ConflictReview.tsx';
import { screenHref } from '../navigation/screenParams.ts';
import { useDashboardFilters } from '../navigation/useDashboardFilters.ts';
import { MemberBudgetsSection } from './MemberBudgets.tsx';

export const budgetEditorHref = (id?: string) => screenHref('budgetEdit', id ? { id } : {});

/**
 * S08 budget overview (EP-013, ADR-006): one calendar month at a time; each budget's limit,
 * spent, remaining, a bar and a status in words. A card opens that month's expenses in its
 * categories (S03). Budgets never change transactions.
 */
export function BudgetScreen() {
  const { deps, active } = useServices();
  const { language, t } = useLanguage();
  // Dashboard framework v2 (PR 14-3): the month shown is in the address; absent, the current one.
  const [filters, setFilters] = useDashboardFilters('budgets', BUDGET_DASHBOARD_RULES);
  const [thisMonth] = useState(() => currentMonth(deps, active));
  const month = filters.month ?? thisMonth;
  const setMonth = (next: string) => {
    const rest = { range: filters.range, currency: filters.currency };
    setFilters(next === thisMonth ? rest : { ...rest, month: next });
  };
  const [problem, setProblem] = useState<string | null>(null);
  const looks = useCategoryLooks();
  const view = useQuery({
    queryKey: ['dashboard', 'budgets', month],
    queryFn: () => budgetMonth(active, month),
    // Keep the previous month on screen while the next one loads.
    placeholderData: (previous) => previous,
  });
  const run = (work: () => Promise<unknown>) => {
    setProblem(null);
    work().catch((error: unknown) =>
      setProblem(
        error instanceof BudgetError ? t(`bud.error.${error.problem}`) : t('error.generic'),
      ),
    );
  };
  const text = (currency: Parameters<typeof formatAmount>[0]['currency'], amountMinor: number) =>
    toIsolatedText(formatAmount({ currency, amountMinor }, language));

  return (
    <section className="screen screen-wide" data-screen-id="S08" aria-labelledby="screen-title">
      <div className="screen-header">
        <h1 id="screen-title" className="screen-title">
          {t('screen.S08')}
        </h1>
        <Link className="button-primary link-button" href={budgetEditorHref()}>
          {t('bud.add')}
        </Link>
      </div>
      <ConflictBanner />
      <IncompleteNotice count={view.data?.unreadable} />
      <div className="month-nav">
        <button
          type="button"
          className="icon-target month-step"
          aria-label={t('bud.prevMonth')}
          onClick={() => setMonth(shiftMonth(month, -1))}
        >
          <Icon name="back" size={20} />
        </button>
        <h2 className="section-title" aria-live="polite" data-testid="month">
          {formatMonth(month, language)}
        </h2>
        <button
          type="button"
          className="icon-target month-step"
          aria-label={t('bud.nextMonth')}
          onClick={() => setMonth(shiftMonth(month, 1))}
        >
          <Icon name="forward" size={20} />
        </button>
      </div>
      <p className="hint">{t('bud.monthly')}</p>
      {problem && (
        <p className="field-error" role="alert">
          {problem}
        </p>
      )}

      {view.isPending ? (
        <p role="status">{t('common.loading')}</p>
      ) : view.isError ? (
        <ScreenError message={t('error.generic')} onRetry={() => void view.refetch()} />
      ) : view.data.cards.length === 0 ? (
        <div className="card" data-testid="budgets-empty">
          <EmptyState
            icon="budgets"
            title={t('bud.empty')}
            action={
              <Link className="button-primary link-button" href={budgetEditorHref()}>
                {t('bud.add')}
              </Link>
            }
          />
        </div>
      ) : (
        <>
          <div className="budget-summaries">
            {view.data.totals.map((total) => {
              const money = (amountMinor: number) => ({ currency: total.currency, amountMinor });
              return (
                <section
                  key={total.currency}
                  className="balance-card budget-summary"
                  data-testid="budget-totals"
                  aria-label={t('bud.totals', {
                    budgeted: text(total.currency, total.budgetedMinor),
                    spent: text(total.currency, total.spentMinor),
                  })}
                >
                  <p className="balance-card-label">
                    {t('bud.summary', { currency: total.currency })}
                  </p>
                  <dl className="balance-card-lines">
                    <div>
                      <dt>{t('bud.budgeted')}</dt>
                      <dd>
                        <AmountText money={money(total.budgetedMinor)} />
                      </dd>
                    </div>
                    <div>
                      <dt>{t('bud.spent')}</dt>
                      <dd>
                        <AmountText money={money(total.spentMinor)} />
                      </dd>
                    </div>
                    <div>
                      <dt>{total.leftMinor < 0 ? t('bud.overTotal') : t('bud.left')}</dt>
                      <dd data-testid="budget-left">
                        <AmountText money={money(Math.abs(total.leftMinor))} />
                      </dd>
                    </div>
                  </dl>
                </section>
              );
            })}
          </div>
          <ul className="budget-grid" data-testid="budgets">
            {view.data.cards.map((card) => (
              <BudgetItem
                key={card.budget.id}
                card={card}
                period={view.data.period}
                looks={looks}
                onArchive={() => run(() => archiveBudget(deps, active, card.budget))}
              />
            ))}
          </ul>
        </>
      )}

      {/* EP-040 (D6): member budgets, apart from the category budgets and their totals. */}
      <MemberBudgetsSection month={month} />

      {view.data && view.data.archived.length > 0 && (
        <details className="card">
          <summary>{t('bud.archivedTitle')}</summary>
          <ul className="history">
            {view.data.archived.map((b) => (
              <li key={b.id} className="history-item">
                <span className="history-label">{b.name}</span>
                <button
                  type="button"
                  className="button-secondary"
                  onClick={() => run(() => unarchiveBudget(deps, active, b))}
                >
                  {t('bud.restore')}
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

function BudgetItem({
  card,
  period,
  looks,
  onArchive,
}: {
  card: BudgetCard;
  period: { from: string; to: string };
  looks: ReadonlyMap<string, CategoryLook>;
  onArchive: () => void;
}) {
  const { t } = useLanguage();
  const { budget } = card;
  const money = (amountMinor: number) => ({ currency: budget.currency, amountMinor });
  const percent = Math.floor(card.utilizationBp / 100);
  const over = card.remainingMinor < 0;
  // The first category's colour (ADR-040, point 5); the status is always written out.
  const first = budget.categoryIds[0];
  const look = first ? looks.get(first) : undefined;
  return (
    <li
      className="budget-item budget-card"
      data-testid="budget-card"
      data-budget={budget.name}
      data-status={card.status}
    >
      <div className="budget-item-head">
        <CategoryIcon icon={look?.icon ?? 'budgets'} colorKey={look?.key} />
        <Link
          className="budget-item-name"
          href={historyHref(
            drillDownFilter(period, budget.currency, {
              types: expenseHistoryTypes(card.refundsMinor),
              categoryIds: budget.categoryIds,
            }),
          )}
        >
          {budget.name}
        </Link>
        <span className={`badge budget-status budget-${card.status}`}>
          <Icon name={card.status === 'onTrack' ? 'check' : 'alert'} size={14} />
          {t(`bud.status.${card.status}`)}
        </span>
      </div>
      <span className="hint budget-categories">{card.categoryNames.join(' · ')}</span>
      <div
        className="meter"
        role="meter"
        aria-label={budget.name}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.min(percent, 100)}
        aria-valuetext={t('bud.used', { percent: String(percent) })}
      >
        <span
          className={`meter-fill budget-${card.status}`}
          style={{ inlineSize: `${Math.min(percent, 100)}%` }}
        />
      </div>
      <span className="hint" data-testid="budget-used">
        {t('bud.used', { percent: String(percent) })}
      </span>
      <dl className="facts budget-facts">
        <div className="fact">
          <dt className="hint">{t('bud.limit')}</dt>
          <dd>
            <AmountText money={money(budget.limitMinor)} />
          </dd>
        </div>
        <div className="fact">
          <dt className="hint">{t('bud.spent')}</dt>
          <dd data-testid="budget-spent">
            <AmountText money={money(card.spentMinor)} />
          </dd>
        </div>
        {card.refundsMinor > 0 && (
          <>
            <div className="fact" data-testid="budget-gross">
              <dt className="hint">{t('report.gross')}</dt>
              <dd>
                <AmountText money={money(card.grossMinor)} />
              </dd>
            </div>
            <div className="fact" data-testid="budget-refunds">
              <dt className="hint">{t('report.refunds')}</dt>
              <dd>
                <AmountText money={money(card.refundsMinor)} />
              </dd>
            </div>
          </>
        )}
        <div className="fact">
          <dt className="hint">{over ? t('bud.over') : t('bud.remaining')}</dt>
          <dd>
            <AmountText money={money(Math.abs(card.remainingMinor))} />
          </dd>
        </div>
      </dl>
      {card.breakdown.length > 0 && (
        <div className="budget-categories" data-testid="budget-breakdown">
          <p className="hint">{t('bud.breakdown')}</p>
          <dl className="facts">
            {card.breakdown.map((line) => (
              <div className="fact" key={line.categoryId}>
                <dt className="hint">
                  {line.direct ? t('home.direct', { name: line.name }) : line.name}
                </dt>
                <dd>
                  <AmountText money={money(line.spentMinor)} />
                </dd>
              </div>
            ))}
          </dl>
        </div>
      )}
      {card.nested && <span className="hint budget-categories">{t('bud.nested')}</span>}
      <div className="actions actions-start budget-actions">
        <Link
          className="button-secondary button-compact link-button"
          href={budgetEditorHref(budget.id)}
        >
          {t('bud.edit')}
        </Link>
        <button type="button" className="button-secondary button-compact" onClick={onArchive}>
          {t('bud.archive')}
        </button>
      </div>
    </li>
  );
}
