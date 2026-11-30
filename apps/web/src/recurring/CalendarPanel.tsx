'use client';

import { calendarToday, calendarView, type CalendarItem } from '@expense-planner/application';
import {
  formatLocalDate,
  formatMonth,
  formatWeekdayShort,
  type MessageKey,
} from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useServices } from '../app-state/AppProvider.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { CategoryIcon } from '../components/premium.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { debtHref } from '../debts/parts.ts';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDates } from '../language/useDates.ts';
import { recMessage, recProblemOf, ruleHref } from './parts.ts';

// S20 Calendar (EP-033): a month grid of scheduled, generated and due items. It shows what falls
// on each day and links to it; it records nothing and has no totals of its own.

const KIND_LABEL: Record<CalendarItem['kind'], MessageKey> = {
  scheduled: 'cal.kind.scheduled',
  pending: 'rec.occ.pending',
  posted: 'rec.occ.posted',
  skipped: 'rec.occ.skipped',
  debt: 'cal.kind.debt',
};

const shift = (at: { year: number; month: number }, by: number) => {
  const index = at.year * 12 + (at.month - 1) + by;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
};

export function CalendarPanel() {
  const { deps, active } = useServices();
  const { language, t } = useLanguage();
  const dates = useDates();
  const [at, setAt] = useState(() => calendarToday(deps, active));
  const [chosen, setChosen] = useState<string | null>(null);
  const view = useQuery({
    queryKey: ['recurring', 'calendar', at.year, at.month],
    queryFn: () => calendarView(deps, active, at),
    retry: false,
  });
  const byDate = useMemo(() => {
    const map = new Map<string, CalendarItem[]>();
    for (const item of view.data?.items ?? []) {
      map.set(item.date, [...(map.get(item.date) ?? []), item]);
    }
    return map;
  }, [view.data]);
  if (view.isPending) return <p role="status">{t('common.loading')}</p>;
  if (view.isError) {
    return (
      <ScreenError
        message={t(recMessage(recProblemOf(view.error)))}
        onRetry={() => void view.refetch()}
      />
    );
  }
  const data = view.data;
  const monthText = formatMonth(
    `${String(data.year)}-${String(data.month).padStart(2, '0')}`,
    language,
  );
  const inMonth = data.today.startsWith(
    `${String(data.year)}-${String(data.month).padStart(2, '0')}`,
  );
  const selected = chosen ?? (inMonth ? data.today : null);
  const items = selected ? (byDate.get(selected) ?? []) : [];
  const go = (next: { year: number; month: number }) => {
    setAt(next);
    setChosen(null);
  };
  return (
    <div data-testid="calendar">
      <div className="calendar-nav">
        <button
          type="button"
          className="button-secondary"
          disabled={!data.hasPrevious}
          onClick={() => go(shift(at, -1))}
          data-testid="cal-previous"
        >
          {t('cal.previous')}
        </button>
        <h2 className="card-title calendar-month" aria-live="polite" data-testid="cal-month">
          {monthText}
        </h2>
        <button
          type="button"
          className="button-secondary"
          disabled={!data.hasNext}
          onClick={() => go(shift(at, 1))}
          data-testid="cal-next"
        >
          {t('cal.next')}
        </button>
        {!inMonth && (
          <button
            type="button"
            className="button-secondary"
            onClick={() => go(calendarToday(deps, active))}
          >
            {t('cal.today')}
          </button>
        )}
      </div>
      <table className="calendar-grid" aria-label={t('cal.grid', { month: monthText })}>
        <thead>
          <tr>
            {data.weeks[0]?.map((_, i) => (
              <th key={i} scope="col">
                {formatWeekdayShort((data.weekStart + i) % 7, language)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.weeks.map((week, w) => (
            <tr key={w}>
              {week.map((date, d) => {
                if (date === null) return <td key={d} />;
                const count = byDate.get(date)?.length ?? 0;
                return (
                  <td key={d}>
                    <button
                      type="button"
                      className="calendar-day"
                      aria-pressed={selected === date}
                      aria-current={date === data.today ? 'date' : undefined}
                      aria-label={t('cal.day', {
                        date: formatLocalDate(date, language, dates),
                        count: String(count),
                      })}
                      data-date={date}
                      data-count={count}
                      onClick={() => setChosen(date)}
                    >
                      <span aria-hidden="true">{Number(date.slice(8, 10))}</span>
                      {count > 0 && <span className="calendar-mark" aria-hidden="true" />}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {selected === null ? (
        <p className="hint">{t('cal.hint')}</p>
      ) : (
        <div className="card" data-testid="cal-day">
          <h3 className="card-title">{formatLocalDate(selected, language, dates)}</h3>
          {items.length === 0 ? (
            <p className="hint">{t('cal.empty')}</p>
          ) : (
            <ul className="record-list">
              {items.map((item, i) => (
                <CalendarRow key={`${item.ruleId ?? item.debtId ?? ''}/${String(i)}`} item={item} />
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function CalendarRow({ item }: { item: CalendarItem }) {
  const { t } = useLanguage();
  const href = item.debtId ? debtHref(item.debtId) : item.ruleId ? ruleHref(item.ruleId) : null;
  const title =
    item.kind === 'debt'
      ? t(item.direction === 'receivable' ? 'reminder.title.owed' : 'reminder.title.owe', {
          name: item.title,
        })
      : item.title;
  return (
    <li className="record-item" data-testid="cal-row" data-kind={item.kind}>
      <CategoryIcon icon={item.kind === 'debt' ? 'bank' : 'recurring'} size="md" />
      {href ? (
        <Link className="record-title" href={href}>
          {title}
        </Link>
      ) : (
        <span className="record-title">{title}</span>
      )}
      <span className="record-amount">
        {item.currency !== null && item.amountMinor !== null && (
          <AmountText
            money={{ currency: item.currency, amountMinor: item.amountMinor }}
            {...(item.type === 'income' || item.type === 'expense' ? { kind: item.type } : {})}
          />
        )}
      </span>
      <div className="record-meta">
        <p>{t(KIND_LABEL[item.kind])}</p>
      </div>
    </li>
  );
}
