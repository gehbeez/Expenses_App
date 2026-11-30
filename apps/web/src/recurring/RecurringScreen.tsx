'use client';

import {
  pendingOccurrenceList,
  recurringRuleList,
  skipOccurrence,
  upcomingOccurrences,
  type PendingItem,
  type RecurringRuleRow,
  type RuleSort,
  type RuleStatusFilter,
  type UpcomingItem,
  type UpcomingRange,
} from '@expense-planner/application';
import { describeSchedule, formatLocalDate } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { useServices } from '../app-state/AppProvider.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDates } from '../language/useDates.ts';
import { CalendarPanel } from './CalendarPanel.tsx';
import {
  CALENDAR_HREF,
  RECURRING_HREF,
  UPCOMING_HREF,
  confirmHref,
  recMessage,
  recProblemOf,
  ruleEditorHref,
  ruleHref,
} from './parts.ts';
import { CategoryIcon, EmptyState } from '../components/premium.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { SegmentedControl } from '../components/SegmentedControl.tsx';

const TAB_HREFS = {
  rules: RECURRING_HREF,
  upcoming: UPCOMING_HREF,
  calendar: CALENDAR_HREF,
} as const;

const STATUSES: readonly RuleStatusFilter[] = ['all', 'active', 'paused', 'completed', 'cancelled'];

/** S20 recurring transactions (EP-018): rules and pending dates; Upcoming (EP-032) as a tab. */
export function RecurringScreen() {
  const { t } = useLanguage();
  const router = useRouter();
  const param = useSearchParams().get('tab');
  const tab = param === 'upcoming' || param === 'calendar' ? param : 'rules';
  return (
    <section className="screen" data-screen-id="S20" aria-labelledby="screen-title">
      <div className="screen-header">
        <h1 id="screen-title" className="screen-title">
          {t('screen.S20')}
        </h1>
        <Link className="button-primary link-button" href={ruleEditorHref()}>
          {t('rec.add')}
        </Link>
      </div>
      <div className="segmented" role="tablist">
        {(['rules', 'upcoming', 'calendar'] as const).map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            data-tab={id}
            className="segment"
            aria-selected={tab === id}
            onClick={() => router.replace(TAB_HREFS[id])}
          >
            {t(`rec.tab.${id}`)}
          </button>
        ))}
      </div>
      {tab === 'rules' ? (
        <RulesPanel />
      ) : tab === 'upcoming' ? (
        <UpcomingPanel />
      ) : (
        <CalendarPanel />
      )}
    </section>
  );
}

function RulesPanel() {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const [text, setText] = useState('');
  const [status, setStatus] = useState<RuleStatusFilter>('all');
  const [sort, setSort] = useState<RuleSort>('next');
  const rules = useQuery({
    queryKey: ['recurring', 'rules', text, status, sort],
    queryFn: () => recurringRuleList(deps, active, { text, status, sort }),
  });
  const pending = useQuery({
    queryKey: ['recurring', 'pending'],
    queryFn: () => pendingOccurrenceList(deps, active),
  });
  const searching = text.trim() !== '' || status !== 'all';
  return (
    <>
      <p className="hint">{t('rec.hint')}</p>
      {pending.data && pending.data.length > 0 && (
        <div className="card" data-testid="waiting">
          <h2 className="card-title">{t('rec.waiting')}</h2>
          <ul className="record-list">
            {pending.data.map((item) => (
              <PendingRow key={item.occurrence.id} item={item} />
            ))}
          </ul>
        </div>
      )}
      <div className="field-row">
        <div className="field">
          <label className="label" htmlFor="rule-search">
            {t('rec.search')}
          </label>
          <input
            id="rule-search"
            className="input"
            type="search"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </div>
        <div className="field">
          <label className="label" htmlFor="rule-status">
            {t('rec.status')}
          </label>
          <select
            id="rule-status"
            className="input"
            value={status}
            onChange={(e) => setStatus(e.target.value as RuleStatusFilter)}
          >
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`rec.status.${s}`)}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label className="label" htmlFor="rule-sort">
            {t('rec.sort')}
          </label>
          <select
            id="rule-sort"
            className="input"
            value={sort}
            onChange={(e) => setSort(e.target.value as RuleSort)}
          >
            <option value="next">{t('rec.sort.next')}</option>
            <option value="name">{t('rec.sort.name')}</option>
          </select>
        </div>
      </div>
      {rules.isPending ? (
        <p role="status">{t('common.loading')}</p>
      ) : rules.isError ? (
        <ScreenError message={t('error.generic')} onRetry={() => void rules.refetch()} />
      ) : rules.data.length === 0 ? (
        // The screen's Add button is the one action (EP-093), so the empty state names none.
        <div className="card" data-testid="rules-empty">
          <EmptyState
            icon={searching ? 'search' : 'recurring'}
            title={searching ? t('rec.noResults') : t('rec.empty')}
          />
        </div>
      ) : (
        <ul className="record-list" data-testid="rules">
          {rules.data.map((row) => (
            <RuleRow key={row.rule.id} row={row} />
          ))}
        </ul>
      )}
    </>
  );
}

function RuleRow({ row }: { row: RecurringRuleRow }) {
  const { language, t } = useLanguage();
  const dates = useDates();
  const d = row.version.defaults;
  const details = [
    t(`tx.type.${d.type}`),
    d.type === 'transfer'
      ? `${row.walletName ?? ''} → ${row.destinationName ?? ''}`
      : row.walletName,
    row.categoryName,
  ].filter(Boolean);
  return (
    <li className="record-item" data-testid="rule-row" data-rule={row.rule.title}>
      <CategoryIcon icon="recurring" size="md" />
      <Link className="record-title" href={ruleHref(row.rule.id)}>
        {row.rule.title}
      </Link>
      <span className="record-amount">
        {row.currency && (
          <AmountText
            money={{ currency: row.currency, amountMinor: d.amountMinor }}
            {...(d.type === 'transfer' ? {} : { kind: d.type })}
          />
        )}
      </span>
      <div className="record-meta">
        <p>{details.join(' · ')}</p>
        <p>{describeSchedule(row.version.schedule, language)}</p>
        <p className="badges">
          <span className="badge" data-testid="rule-status">
            {t(`rec.status.${row.status}`)}
          </span>
          <span className="badge">{t(`rec.mode.${row.rule.postingMode}`)}</span>
          {row.pending > 0 && (
            <span className="badge badge-warning">
              {t('rec.waitingCount', { count: String(row.pending) })}
            </span>
          )}
        </p>
        <p>
          {row.next
            ? t('rec.next', { date: formatLocalDate(row.next, language, dates) })
            : t('rec.noNext')}
          {row.remaining !== null && ` · ${t('rec.remaining', { count: String(row.remaining) })}`}
        </p>
      </div>
    </li>
  );
}

/** A pending occurrence: confirm on S04 once due, or skip. */
export function PendingRow({ item }: { item: PendingItem }) {
  const { deps, active } = useServices();
  const { language, t } = useLanguage();
  const dates = useDates();
  const [problem, setProblem] = useState<string | null>(null);
  const date = formatLocalDate(item.occurrence.scheduledDate, language, dates);
  return (
    <li className="record-item" data-testid="pending-row" data-rule={item.title}>
      <CategoryIcon icon="recurring" size="md" />
      <span className="record-title">{item.title}</span>
      <span className="record-amount">
        {item.currency && (
          <AmountText
            money={{ currency: item.currency, amountMinor: item.amountMinor }}
            {...(item.type === 'transfer' ? {} : { kind: item.type })}
          />
        )}
      </span>
      <div className="record-meta">
        <p>{[date, item.walletName, item.categoryName].filter(Boolean).join(' · ')}</p>
      </div>
      {item.blockedReason && (
        <p className="field-error">{t(`rec.blocked.${item.blockedReason}`)}</p>
      )}
      <div className="actions actions-start">
        {item.due ? (
          <Link
            className="button-primary button-compact link-button"
            href={confirmHref(item.occurrence.id)}
            aria-label={t('rec.reviewFor', { title: item.title, date })}
          >
            {t('rec.review')}
          </Link>
        ) : (
          <span className="badge">{t('rec.notDue')}</span>
        )}
        <button
          type="button"
          className="button-secondary button-compact"
          aria-label={t('rec.skipFor', { title: item.title, date })}
          onClick={() => {
            setProblem(null);
            skipOccurrence(deps, active, item.occurrence.id).catch((e: unknown) =>
              setProblem(t(recMessage(recProblemOf(e)))),
            );
          }}
        >
          {t('rec.skip')}
        </button>
      </div>
      {problem && (
        <p className="field-error" role="alert">
          {problem}
        </p>
      )}
    </li>
  );
}

type RangeChoice = '7' | '30' | 'custom';

function UpcomingPanel() {
  const { deps, active } = useServices();
  const { language, t } = useLanguage();
  const [choice, setChoice] = useState<RangeChoice>('7');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [custom, setCustom] = useState<{ from: string; to: string } | null>(null);
  const range: UpcomingRange | null =
    choice === 'custom' ? custom : { days: choice === '7' ? 7 : 30 };
  const view = useQuery({
    queryKey: ['recurring', 'upcoming', range],
    queryFn: () => upcomingOccurrences(deps, active, range as UpcomingRange),
    enabled: range !== null,
    retry: false,
  });
  return (
    <div data-testid="upcoming">
      <SegmentedControl
        label={t('up.range')}
        value={choice}
        options={(['7', '30', 'custom'] as const).map((c) => ({
          value: c,
          label: t(c === '7' ? 'up.7' : c === '30' ? 'up.30' : 'up.custom'),
        }))}
        onChange={setChoice}
      />
      {choice === 'custom' && (
        <form
          className="field-row"
          onSubmit={(e) => {
            e.preventDefault();
            setCustom({ from, to });
          }}
        >
          <div className="field">
            <label className="label" htmlFor="up-from">
              {t('filter.from')}
            </label>
            <input
              id="up-from"
              className="input"
              type="date"
              dir="ltr"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
          </div>
          <div className="field">
            <label className="label" htmlFor="up-to">
              {t('filter.to')}
            </label>
            <input
              id="up-to"
              className="input"
              type="date"
              dir="ltr"
              value={to}
              onChange={(e) => setTo(e.target.value)}
            />
          </div>
          <div className="field">
            <button type="submit" className="button-primary">
              {t('home.apply')}
            </button>
          </div>
        </form>
      )}
      {range === null ? null : view.isPending ? (
        <p role="status">{t('common.loading')}</p>
      ) : view.isError ? (
        <ScreenError
          message={t(recMessage(recProblemOf(view.error)))}
          onRetry={() => void view.refetch()}
        />
      ) : (
        <>
          <div className="card" data-testid="expected">
            <h2 className="card-title">{t('up.expected')}</h2>
            {view.data.totals.length === 0 ? (
              <p className="hint">{t('up.empty')}</p>
            ) : (
              <dl className="totals">
                {view.data.totals.map((total) => (
                  <div key={total.currency} data-currency={total.currency}>
                    <dt>{t('up.expectedIncome')}</dt>
                    <dd data-testid="expected-income">
                      <AmountText
                        money={{ currency: total.currency, amountMinor: total.incomeMinor }}
                        kind="income"
                      />
                    </dd>
                    <dt>{t('up.expectedExpense')}</dt>
                    <dd data-testid="expected-expense">
                      <AmountText
                        money={{ currency: total.currency, amountMinor: total.expenseMinor }}
                        kind="expense"
                      />
                    </dd>
                  </div>
                ))}
              </dl>
            )}
            <p className="hint">{t('up.note')}</p>
          </div>
          {view.data.overdue.length > 0 && (
            <div className="card" data-testid="overdue">
              <h2 className="card-title">{t('up.overdue')}</h2>
              <ul className="record-list">
                {view.data.overdue.map((item) => (
                  <PendingRow key={item.occurrence.id} item={item} />
                ))}
              </ul>
            </div>
          )}
          {view.data.items.length === 0 ? (
            <div className="card">
              <EmptyState icon="calendar" title={t('up.empty')} />
            </div>
          ) : (
            <ul className="record-list" data-testid="upcoming-items">
              {view.data.items.map((item) => (
                <UpcomingRow key={`${item.ruleId}/${item.date}`} item={item} />
              ))}
            </ul>
          )}
          <p className="hint">
            {formatLocalDate(view.data.from, language)} – {formatLocalDate(view.data.to, language)}
          </p>
        </>
      )}
    </div>
  );
}

function UpcomingRow({ item }: { item: UpcomingItem }) {
  const { language, t } = useLanguage();
  const dates = useDates();
  return (
    <li className="record-item" data-testid="upcoming-row" data-rule={item.title}>
      <CategoryIcon icon="calendar" size="md" />
      <Link className="record-title" href={ruleHref(item.ruleId)}>
        {item.title}
      </Link>
      <span className="record-amount">
        {item.currency && (
          <AmountText
            money={{ currency: item.currency, amountMinor: item.amountMinor }}
            {...(item.type === 'transfer' ? {} : { kind: item.type })}
          />
        )}
      </span>
      <div className="record-meta">
        <p>
          {[formatLocalDate(item.date, language, dates), item.walletName, item.categoryName]
            .filter(Boolean)
            .join(' · ')}
        </p>
        <p>
          {item.pending
            ? t('rec.occ.pending')
            : t(item.postingMode === 'automatic' ? 'up.automatic' : 'up.asksFirst')}
          {item.crossCurrency && ` · ${t('up.arrivingLater')}`}
        </p>
      </div>
    </li>
  );
}
