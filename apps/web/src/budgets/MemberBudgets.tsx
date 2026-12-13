'use client';

// EP-040 (Batch 11 D6): S08's Member budgets section, below the category budgets and never in
// their totals, and the same card on S14 person detail.
import {
  drillDownFilter,
  memberBudgetMonth,
  type MemberBudgetCard,
} from '@expense-planner/application';
import { periodOf } from '@expense-planner/domain';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useServices } from '../app-state/AppProvider.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { Icon } from '../components/Icon.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { historyHref } from '../history/HistoryScreen.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { memberBudgetHref } from './MemberBudgetEditor.tsx';
import { personDisplayName } from '@expense-planner/ui';

export function MemberBudgetsSection({ month }: { month: string }) {
  const { active } = useServices();
  const { t } = useLanguage();
  const view = useQuery({
    queryKey: ['family', 'budgets', month],
    queryFn: () => memberBudgetMonth(active, month),
    placeholderData: (previous) => previous,
  });
  return (
    <section
      className="member-budgets"
      aria-labelledby="member-budgets-title"
      data-testid="member-budgets"
    >
      <div className="screen-header">
        <h2 id="member-budgets-title" className="section-title">
          {t('member.section')}
        </h2>
        <Link className="button-secondary button-compact link-button" href={memberBudgetHref()}>
          {t('member.add')}
        </Link>
      </div>
      <p className="hint">{t('member.sectionHint')}</p>
      {view.isPending ? (
        <p role="status">{t('common.loading')}</p>
      ) : view.isError ? (
        <ScreenError message={t('error.generic')} onRetry={() => void view.refetch()} />
      ) : view.data.cards.length === 0 ? (
        <p className="hint" data-testid="member-budgets-empty">
          {t('member.empty')}
        </p>
      ) : (
        <ul className="budget-grid">
          {view.data.cards.map((card) => (
            <MemberBudgetItem key={card.budget.id} card={card} month={month} />
          ))}
        </ul>
      )}
      {view.data && view.data.archived.length > 0 && (
        <details className="card">
          <summary>{t('member.archivedTitle')}</summary>
          <ul className="link-list">
            {view.data.archived.map((b) => (
              <li key={b.id}>
                <Link href={memberBudgetHref({ id: b.id })}>{b.name}</Link>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

/** One member budget's month: spent, limit, left or over, and the status in words. */
export function MemberBudgetItem({
  card,
  month,
  showPerson = true,
}: {
  card: MemberBudgetCard;
  month: string;
  showPerson?: boolean;
}) {
  const { language, t } = useLanguage();
  const { budget, use } = card;
  const money = (amountMinor: number) => ({ currency: budget.currency, amountMinor });
  const percent = Math.floor(use.utilizationBp / 100);
  const period = periodOf('month', `${month}-01`);
  return (
    <li
      className="budget-item budget-card"
      data-testid="member-budget-card"
      data-budget={budget.name}
      data-status={use.status}
    >
      <div className="budget-item-head">
        <Icon name="people" size={20} />
        <Link
          className="budget-item-name"
          href={historyHref(
            drillDownFilter(period, budget.currency, {
              types: ['expense', 'refund'],
              forPersonIds: [budget.personId],
              categoryIds: budget.categoryIds,
            }),
          )}
        >
          {budget.name}
        </Link>
        <span className={`badge budget-status budget-${use.status}`}>
          <Icon name={use.status === 'onTrack' ? 'check' : 'alert'} size={14} />
          {t(`bud.status.${use.status}`)}
        </span>
      </div>
      {showPerson && (
        <span className="hint budget-categories">
          {t('member.for', {
            name: personDisplayName(card.personName, card.isSelf, language),
          })}
        </span>
      )}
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
          className={`meter-fill budget-${use.status}`}
          style={{ inlineSize: `${Math.min(percent, 100)}%` }}
        />
      </div>
      <dl className="facts budget-facts">
        <div className="fact">
          <dt className="hint">{t('bud.limit')}</dt>
          <dd>
            <AmountText money={money(budget.limitMinor)} />
          </dd>
        </div>
        <div className="fact">
          <dt className="hint">{t('bud.spent')}</dt>
          <dd data-testid="member-budget-spent">
            <AmountText money={money(use.spentMinor)} />
          </dd>
        </div>
        <div className="fact">
          <dt className="hint">{use.leftMinor < 0 ? t('bud.over') : t('bud.remaining')}</dt>
          <dd>
            <AmountText money={money(Math.abs(use.leftMinor))} />
          </dd>
        </div>
        <div className="fact">
          <dt className="hint">{t('member.used')}</dt>
          <dd>{t('bud.used', { percent: String(percent) })}</dd>
        </div>
      </dl>
      <div className="actions actions-start budget-actions">
        <Link
          className="button-secondary button-compact link-button"
          href={memberBudgetHref({ id: budget.id })}
        >
          {t('bud.edit')}
        </Link>
      </div>
    </li>
  );
}
