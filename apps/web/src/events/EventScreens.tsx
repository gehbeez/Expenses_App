'use client';

import {
  archiveEvent,
  deleteEvent,
  eventDetail,
  eventFormProblem,
  eventIssueOf,
  eventList,
  historyFilterOptions,
  openEventEditor,
  restoreEvent,
  saveEvent,
  type EventDetail,
  type EventEditor,
  type EventForm,
  type EventIssue,
  type EventRow,
} from '@expense-planner/application';
import type { CurrencyCode, Event, Money } from '@expense-planner/contracts';
import type { EventBudgetUse, EventCurrencyFigures, EventSummary } from '@expense-planner/domain';
import {
  formatAmount,
  formatLocalDate,
  toIsolatedText,
  type ActionBinding,
  personDisplayName,
} from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useServices } from '../app-state/AppProvider.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { Icon } from '../components/Icon.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { useToast } from '../components/Toast.tsx';
import { useFocusFirstInvalid } from '../components/useFocusFirstInvalid.ts';
import { useCategoryLooks } from '../components/categoryLooks.ts';
import {
  CategoryIcon,
  CurrencyAmountInput,
  EmptyState,
  PremiumBalanceCard,
  TransactionListItem,
} from '../components/premium.tsx';
import { HijriHint } from '../language/HijriHint.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDates } from '../language/useDates.ts';
import { RecordNotFound } from '../navigation/RecordNotFound.tsx';
import {
  ActionCancelled,
  runBound,
  useBoundSave,
  useRecordAction,
} from '../navigation/recordIdentity.tsx';
import { useMalformedId, useScreenParams } from '../navigation/screenParams.ts';
import { detailHref } from '../transactions/parts.ts';
import {
  EVENT_FIELDS,
  eventEditHref,
  eventHistoryHref,
  eventPersonHref,
  eventHref,
  eventMessageOf,
  eventsHref,
} from './parts.ts';
import { useFormInstance } from '../app-state/useFormInstance.ts';

/** "1 Dec 2026 to 5 Dec 2026", or "From 1 Dec 2026" for an open-ended event. */
export function useEventDates() {
  const { t, language } = useLanguage();
  const dates = useDates();
  return (event: Pick<Event, 'startDate' | 'endDate'>) => {
    const from = formatLocalDate(event.startDate, language, dates);
    return event.endDate === null
      ? t('event.from', { date: from })
      : event.endDate === event.startDate
        ? from
        : t('event.dates', { from, to: formatLocalDate(event.endDate, language, dates) });
  };
}

/** The currency the event's headline figure is in: its budget's, else its first. */
function headline(summary: EventSummary): EventCurrencyFigures | null {
  return summary.currencies[0] ?? null;
}

/** Spent ÷ budget for display: stops at 0% (ADR-025), rounded down. */
const percentOf = (utilizationBp: number) => Math.max(0, Math.floor(utilizationBp / 100));

export function BudgetBar({ name, budget }: { name: string; budget: EventBudgetUse | null }) {
  const { t, language } = useLanguage();
  if (!budget) return null;
  const percent = percentOf(budget.utilizationBp);
  const width = Math.min(100, percent);
  const money = (amountMinor: number): Money => ({ currency: budget.currency, amountMinor });
  const over = budget.leftMinor < 0;
  return (
    <div className={over ? 'event-budget budget-exceeded' : 'event-budget'}>
      <div
        className="budget-bar"
        role="progressbar"
        aria-label={name}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={width}
        aria-valuetext={t('event.progressLabel', { name, percent: String(percent) })}
      >
        <span className="budget-bar-fill" style={{ inlineSize: `${width}%` }} />
      </div>
      <p className="goal-figures">
        <span>
          {t('event.budgetOf', {
            amount: toIsolatedText(formatAmount(money(budget.limitMinor), language)),
          })}
        </span>
        <span className="goal-percent">{t('event.percent', { percent: String(percent) })}</span>
      </p>
      <p className="goal-status" data-testid="event-left">
        {over ? (
          <>
            <Icon name="alert" size={14} />{' '}
            {t('event.over', {
              amount: toIsolatedText(formatAmount(money(-budget.leftMinor), language)),
            })}
          </>
        ) : (
          t('event.left', {
            amount: toIsolatedText(formatAmount(money(budget.leftMinor), language)),
          })
        )}
      </p>
    </div>
  );
}

function EventRowView({ row }: { row: EventRow }) {
  const { t } = useLanguage();
  const datesOf = useEventDates();
  const { event, summary, timing } = row;
  const first = headline(summary);
  return (
    <li className="card goal-card" data-testid="event-row" data-event={event.name}>
      <div className="goal-card-head">
        <CategoryIcon icon="event" size="md" />
        <Link className="record-title" href={eventHref(event.id)}>
          {event.name}
        </Link>
        <span className="hint">{datesOf(event)}</span>
        {event.archivedAt === null && timing !== 'past' && (
          <span className="badge">{t(`event.timing.${timing}`)}</span>
        )}
      </div>
      <p className="goal-figures">
        <span>{t('event.netSpent')}</span>
        <span data-testid="event-net">
          {first ? (
            <AmountText money={{ currency: first.currency, amountMinor: first.netMinor }} />
          ) : summary.budget ? (
            <AmountText money={{ currency: summary.budget.currency, amountMinor: 0 }} />
          ) : (
            <span className="hint">{t('event.noSpending')}</span>
          )}
        </span>
      </p>
      <BudgetBar name={event.name} budget={summary.budget} />
    </li>
  );
}

/** S29 (EP-039): current and upcoming, past, then archived behind a closed section. */
export function EventsScreen() {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const view = useQuery({
    queryKey: ['events', 'list'],
    queryFn: () => eventList(deps, active),
  });
  const data = view.data;
  const empty =
    data && data.active.length === 0 && data.past.length === 0 && data.archived.length === 0;
  const list = (rows: readonly EventRow[], testId: string) => (
    <ul className="goal-list" data-testid={testId}>
      {rows.map((row) => (
        <EventRowView key={row.event.id} row={row} />
      ))}
    </ul>
  );
  return (
    <section className="screen" data-screen-id="S29" aria-labelledby="screen-title">
      <div className="screen-header">
        <h1 id="screen-title" className="screen-title">
          {t('screen.S29')}
        </h1>
        {data && !empty && (
          <Link className="button-primary link-button" href={eventEditHref()}>
            {t('event.add')}
          </Link>
        )}
      </div>
      <p className="hint">{t('event.hint')}</p>
      {view.isPending ? (
        <p role="status">{t('common.loading')}</p>
      ) : view.isError ? (
        <ScreenError message={t('error.generic')} onRetry={() => void view.refetch()} />
      ) : empty ? (
        <div className="card" data-testid="events-empty">
          <EmptyState
            icon="event"
            title={t('event.empty')}
            action={
              <Link className="button-primary link-button" href={eventEditHref()}>
                {t('event.emptyAction')}
              </Link>
            }
          />
        </div>
      ) : data ? (
        <>
          {data.active.length > 0 && (
            <>
              <h2 className="section-title">{t('event.active')}</h2>
              {list(data.active, 'events-active')}
            </>
          )}
          {data.past.length > 0 && (
            <>
              <h2 className="section-title">{t('event.past')}</h2>
              {list(data.past, 'events-past')}
            </>
          )}
          {data.archived.length > 0 && (
            <details className="card" data-testid="events-archived">
              <summary>
                {t('event.archived')} ({data.archived.length})
              </summary>
              {list(data.archived, 'events-archived-list')}
            </details>
          )}
        </>
      ) : null}
    </section>
  );
}

/** S29 event: figures, budget versus actual, by category, participants and transactions. */
/** EP-107 (ADR-046): the address names no event of this profile. */
function EventNotFound() {
  return (
    <RecordNotFound
      screenId="S29"
      title="screen.S29"
      message="event.error.notFound"
      list={{ href: eventsHref, label: 'screen.S29' }}
    />
  );
}

export function EventDetailScreen() {
  const id = useScreenParams('eventDetail').id;
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const detail = useQuery({
    queryKey: ['events', 'detail', id],
    queryFn: () => eventDetail(deps, active, id ?? ''),
    enabled: id !== undefined,
  });
  if (id === undefined || detail.data === null) return <EventNotFound />;
  if (detail.isError && eventIssueOf(detail.error) === 'notFound') return <EventNotFound />;
  if (detail.isPending) return <p role="status">{t('common.loading')}</p>;
  if (detail.isError) {
    return (
      <section className="screen" data-screen-id="S29">
        <h1 className="screen-title">{t('screen.S29')}</h1>
        <ScreenError message={t('event.error.notFound')} onRetry={() => void detail.refetch()} />
      </section>
    );
  }
  return <EventDetailView detail={detail.data} />;
}

const LATEST = 5;

function EventDetailView({ detail }: { detail: EventDetail }) {
  const { deps, active } = useServices();
  const { language, t } = useLanguage();
  const router = useRouter();
  const datesOf = useEventDates();
  const looks = useCategoryLooks();
  const names = useQuery({
    queryKey: ['categories', 'filter-options'],
    queryFn: () => historyFilterOptions(active),
  });
  const [confirming, setConfirming] = useState(false);
  const [problem, setProblem] = useState<EventIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const { event, summary, participants, transactions } = detail;
  const archived = event.archivedAt !== null;
  const categoryName = (id: string) =>
    names.data?.categories.expense.find((c) => c.id === id)?.name ??
    names.data?.categories.income.find((c) => c.id === id)?.name ??
    t('txlist.noCategory');
  // EP-107 (ADR-047): a delete is bound to this event when its confirmation opens, Archive and
  // Restore at the tap; each is checked again before it runs.
  const action = useRecordAction(event.id);
  const [bound, setBound] = useState<ActionBinding | null>(null);
  const [cancelled, setCancelled] = useState(false);
  const run = (binding: ActionBinding | null, work: () => Promise<unknown>, after?: () => void) => {
    setProblem(null);
    setCancelled(false);
    runBound(action, binding, event.id, work, {
      busy: setBusy,
      done: () => after?.(),
      failed: (error) => setProblem(eventIssueOf(error)),
      cancelled: () => setCancelled(true),
    });
  };
  const first = headline(summary);
  const others = summary.currencies.slice(1);
  const money = (currency: CurrencyCode, amountMinor: number): Money => ({
    currency,
    amountMinor,
  });
  const lines = (figures: EventCurrencyFigures) => (
    <dl className="balance-card-lines">
      {figures.refundsMinor > 0 && (
        <>
          <div>
            <dt>{t('event.gross')}</dt>
            <dd data-testid="event-gross">
              <AmountText money={money(figures.currency, figures.grossMinor)} />
            </dd>
          </div>
          <div>
            <dt>{t('event.refunds')}</dt>
            <dd data-testid="event-refunds">
              <AmountText money={money(figures.currency, figures.refundsMinor)} />
            </dd>
          </div>
        </>
      )}
      {figures.incomeMinor > 0 && (
        <div>
          <dt>{t('event.income')}</dt>
          <dd data-testid="event-income">
            <AmountText money={money(figures.currency, figures.incomeMinor)} kind="income" />
          </dd>
        </div>
      )}
    </dl>
  );
  return (
    <section className="screen" data-screen-id="S29" aria-labelledby="screen-title">
      <h1 id="screen-title" className="screen-title">
        {event.name}
      </h1>
      <p className="hint" data-testid="event-dates">
        {datesOf(event)}
        {archived && ` · ${t('ds.archived')}`}
      </p>
      {first || summary.budget ? (
        <PremiumBalanceCard
          label={t('event.netSpent')}
          money={first ? money(first.currency, first.netMinor) : money(summary.budget!.currency, 0)}
          icon="event"
          amountTestId="event-net"
        >
          {first && lines(first)}
          <BudgetBar name={event.name} budget={summary.budget} />
        </PremiumBalanceCard>
      ) : (
        <div className="card">
          <p className="hint">{t('event.noSpending')}</p>
        </div>
      )}
      {others.length > 0 && (
        <div className="card" data-testid="event-other-currencies">
          <h2 className="card-title">{t('event.otherCurrencies')}</h2>
          <p className="hint">{t('event.notConverted')}</p>
          {others.map((figures) => (
            <div key={figures.currency} className="event-currency">
              <p className="goal-figures">
                <span>{t('event.netSpent')}</span>
                <AmountText money={money(figures.currency, figures.netMinor)} />
              </p>
              {lines(figures)}
            </div>
          ))}
        </div>
      )}
      {cancelled && <ActionCancelled />}
      {problem !== null && (
        <p className="field-error" role="alert">
          {t(eventMessageOf(problem))}
        </p>
      )}
      <div className="actions actions-start">
        <Link className="button-secondary link-button" href={eventEditHref(event.id)}>
          {t('event.edit')}
        </Link>
        <button
          type="button"
          className="button-secondary"
          data-testid={archived ? 'event-restore' : 'event-archive'}
          disabled={busy}
          onClick={() =>
            run(action.bind(), () =>
              archived
                ? restoreEvent(deps, active, event.id, event.version)
                : archiveEvent(deps, active, event.id, event.version),
            )
          }
        >
          {archived ? t('event.restore') : t('event.archive')}
        </button>
        <button
          type="button"
          className="button-secondary"
          data-testid="event-delete"
          disabled={busy}
          onClick={() => {
            setConfirming(true);
            setBound(action.bind());
            setCancelled(false);
          }}
        >
          {t('event.delete')}
        </button>
      </div>

      {summary.currencies.some((c) => c.byCategory.length > 0) && (
        <div className="card" data-testid="event-categories">
          <h2 className="card-title">{t('event.byCategory')}</h2>
          {summary.currencies.map((figures) => (
            <ul key={figures.currency} className="history">
              {figures.byCategory.map((line) => {
                const look = looks.get(line.categoryId);
                return (
                  <li key={line.categoryId} className="history-item" data-testid="event-category">
                    <CategoryIcon
                      icon={look?.icon ?? 'folder'}
                      {...(look ? { colorKey: look.key } : {})}
                      size="sm"
                    />
                    <span className="history-label">{categoryName(line.categoryId)}</span>
                    <span className="history-delta">
                      <AmountText money={money(figures.currency, line.netMinor)} />
                    </span>
                  </li>
                );
              })}
            </ul>
          ))}
        </div>
      )}

      {/* EP-040 (D9): by person; rows add up to the event's net spending. */}
      {detail.byPerson.length > 0 && (
        <div className="card" data-testid="event-by-person">
          <h2 className="card-title">{t('event.byPerson')}</h2>
          {detail.byPerson.map((group) => (
            <ul key={group.currency} className="history">
              {group.rows.map((row) => (
                <li key={row.personId} className="history-item" data-testid="event-person">
                  <Link
                    className="history-label"
                    href={eventPersonHref(event.id, group.currency, row.personId)}
                  >
                    {personDisplayName(row.name, row.isSelf, language)}
                    {row.archived && ` (${t('family.archived')})`}
                  </Link>
                  <span className="history-delta">
                    <AmountText money={money(group.currency, row.figures.netMinor)} />
                  </span>
                </li>
              ))}
              <li className="history-item" data-testid="event-person-none">
                <Link
                  className="history-label"
                  href={eventPersonHref(event.id, group.currency, null)}
                >
                  {t('family.notAttributed')}
                </Link>
                <span className="history-delta">
                  <AmountText money={money(group.currency, group.notAttributed.netMinor)} />
                </span>
              </li>
              {group.unallocated.netMinor !== 0 && (
                <li className="history-item" data-testid="event-person-unallocated">
                  <span className="history-label">{t('family.unallocated')}</span>
                  <span className="history-delta">
                    <AmountText money={money(group.currency, group.unallocated.netMinor)} />
                  </span>
                </li>
              )}
            </ul>
          ))}
          <p className="hint">{t('family.reconcile')}</p>
        </div>
      )}

      {participants.length > 0 && (
        <div className="card" data-testid="event-participants">
          <h2 className="card-title">{t('event.participantsTitle')}</h2>
          <ul className="tag-list">
            {participants.map((p) => (
              <li key={p.id} className="tag-chip">
                {p.name}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="card" data-testid="event-transactions">
        <h2 className="card-title">{t('event.transactions')}</h2>
        {transactions.length === 0 ? (
          <p className="hint">{t('event.noTransactions')}</p>
        ) : (
          <>
            <ul className="tx-list">
              {transactions.slice(0, LATEST).map((tx) => {
                const categoryId = tx.allocations?.[0]?.categoryId ?? tx.categoryId;
                const look = categoryId ? looks.get(categoryId) : undefined;
                return (
                  <li key={tx.id} data-testid="event-transaction">
                    <TransactionListItem
                      icon={look?.icon ?? 'folder'}
                      colorKey={look?.key}
                      title={
                        tx.allocations
                          ? t('txlist.split')
                          : categoryId
                            ? categoryName(categoryId)
                            : t('txlist.noCategory')
                      }
                      meta={tx.note ? <span className="note-preview">{tx.note}</span> : undefined}
                      money={money(tx.currency, tx.amountMinor)}
                      kind={tx.kind}
                      href={detailHref({ type: 'transaction', id: tx.id })}
                      voided={tx.status === 'void'}
                      {...(tx.status === 'void'
                        ? { status: <span className="badge-voided">{t('tx.voided')}</span> }
                        : {})}
                    />
                  </li>
                );
              })}
            </ul>
            <Link
              className="section-link"
              data-testid="event-see-all"
              href={eventHistoryHref(event.id)}
            >
              {t('event.seeAll', { n: String(transactions.length) })}
            </Link>
          </>
        )}
      </div>

      {confirming && (
        <ConfirmDialog
          message={t('event.deleteConfirm', { n: String(transactions.length) })}
          confirmLabel={t('event.delete')}
          onCancel={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false);
            run(
              bound,
              () => deleteEvent(deps, active, event.id, event.version),
              () => router.replace(eventsHref),
            );
          }}
        />
      )}
    </section>
  );
}

/** S29 event form: /event/edit/ creates, ?id=… edits. */
export function EventEditorScreen() {
  const id = useScreenParams('eventEdit').id ?? null;
  const malformed = useMalformedId('eventEdit');
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const instance = useFormInstance();
  const loaded = useQuery({
    queryKey: ['events', 'editor', id ?? 'new', instance],
    queryFn: async () => ({
      id: id ?? deps.ids.newId(),
      editor: await openEventEditor(deps, active, id),
    }),
    staleTime: Infinity,
    gcTime: 0,
  });
  if (malformed || (loaded.isError && eventIssueOf(loaded.error) === 'notFound')) {
    return <EventNotFound />;
  }
  if (loaded.isPending) return <p role="status">{t('common.loading')}</p>;
  if (loaded.isError) {
    return (
      <section className="screen" data-screen-id="S29">
        <h1 className="screen-title">{t('event.edit')}</h1>
        <ScreenError message={t('event.error.notFound')} onRetry={() => void loaded.refetch()} />
      </section>
    );
  }
  // EP-109: keyed by the address, not by the editor's id, so a refresh keeps what was typed.
  return <EventEditorForm key={id ?? 'new'} {...loaded.data} />;
}

function EventEditorForm({ id: loadedId, editor }: { id: string; editor: EventEditor }) {
  // EP-109: a new event keeps the id the form opened with.
  const [id] = useState(loadedId);
  const toast = useToast();
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const router = useRouter();
  const [form, setForm] = useState<EventForm>(editor.form);
  const [problem, setProblem] = useState<EventIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const { save, cancelled } = useBoundSave(id, setBusy);
  useFocusFirstInvalid(problem, busy);
  const editing = editor.event !== null;
  const set = (changes: Partial<EventForm>) => setForm((f) => ({ ...f, ...changes }));
  const error = (issue: EventIssue) =>
    problem === issue ? (
      <p className="field-error" role="alert">
        {t(eventMessageOf(issue))}
      </p>
    ) : null;
  return (
    <section className="screen" data-screen-id="S29" aria-labelledby="screen-title">
      <h1 id="screen-title" className="screen-title">
        {editing ? t('event.edit') : t('event.add')}
      </h1>
      {cancelled && <ActionCancelled />}
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          const first = eventFormProblem(form);
          if (first) {
            setProblem(first);
            return;
          }
          setProblem(null);
          save(
            () => saveEvent(deps, active, { id, version: editor.event?.version ?? null }, form),
            (saved) => {
              toast.saved();
              router.replace(eventHref(saved.id));
            },
            (err) => setProblem(eventIssueOf(err)),
          );
        }}
      >
        <div className="field">
          <label className="label" htmlFor="event-name">
            {t('event.name')}
          </label>
          <input
            id="event-name"
            className="input"
            maxLength={80}
            value={form.name}
            aria-invalid={problem === 'name' || undefined}
            onChange={(e) => set({ name: e.target.value })}
          />
          {error('name')}
        </div>
        <div className="field-row">
          <div className="field">
            <label className="label" htmlFor="event-start">
              {t('event.startDate')}
            </label>
            <input
              id="event-start"
              className="input"
              type="date"
              value={form.startDate}
              aria-invalid={problem === 'startDate' || undefined}
              onChange={(e) => set({ startDate: e.target.value })}
            />
            <HijriHint value={form.startDate} />
            {error('startDate')}
          </div>
          <div className="field">
            <label className="label" htmlFor="event-end">
              {t('event.endDate')}
            </label>
            <input
              id="event-end"
              className="input"
              type="date"
              value={form.endDate}
              min={form.startDate || undefined}
              aria-invalid={problem === 'endDate' || undefined}
              onChange={(e) => set({ endDate: e.target.value })}
            />
            <HijriHint value={form.endDate} />
            {error('endDate')}
          </div>
        </div>
        <div className="field-row">
          <CurrencyAmountInput
            id="event-budget"
            label={t('event.budget')}
            value={form.budget}
            currency={(form.budgetCurrency || editor.currencies[0]) as CurrencyCode}
            onChange={(budget) => set({ budget })}
            error={problem === 'budget' ? t('event.error.budget') : undefined}
          />
          <div className="field">
            <label className="label" htmlFor="event-currency">
              {t('event.budgetCurrency')}
            </label>
            <select
              id="event-currency"
              className="input"
              value={form.budgetCurrency}
              aria-invalid={problem === 'budgetCurrency' || undefined}
              onChange={(e) => set({ budgetCurrency: e.target.value as CurrencyCode })}
            >
              {editor.currencies.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            {error('budgetCurrency')}
          </div>
        </div>
        <p className="hint">{t('event.budget.hint')}</p>
        <div className="field">
          <label className="label" htmlFor="event-note">
            {t('event.note')}
          </label>
          <textarea
            id="event-note"
            className="input"
            rows={3}
            value={form.note}
            aria-invalid={problem === 'note' || undefined}
            onChange={(e) => set({ note: e.target.value })}
          />
          {error('note')}
        </div>
        <fieldset className="field" data-testid="event-people">
          <legend className="label">{t('event.participants')}</legend>
          {editor.people.length === 0 ? (
            <p className="hint">{t('event.participants.none')}</p>
          ) : (
            <div className="check-grid">
              {editor.people.map((person) => (
                <label key={person.id} className="check">
                  <input
                    type="checkbox"
                    checked={form.participantIds.includes(person.id)}
                    onChange={(e) =>
                      set({
                        participantIds: e.target.checked
                          ? [...form.participantIds, person.id]
                          : form.participantIds.filter((p) => p !== person.id),
                      })
                    }
                  />
                  <span>{person.name}</span>
                </label>
              ))}
            </div>
          )}
        </fieldset>
        {problem !== null && !EVENT_FIELDS.includes(problem) && (
          <p className="field-error" role="alert">
            {t(eventMessageOf(problem))}
          </p>
        )}
        <div className="actions">
          <button type="button" className="button-secondary" onClick={() => router.back()}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="button-primary" disabled={busy}>
            {t('common.save')}
          </button>
        </div>
      </form>
    </section>
  );
}
