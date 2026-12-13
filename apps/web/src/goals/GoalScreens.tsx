'use client';

import {
  addGoalEntry,
  completeGoal,
  deleteGoal,
  deleteGoalEntry,
  goalDetail,
  goalFormProblem,
  goalIssueOf,
  goalWalletOptions,
  goalsView,
  openGoalEditor,
  reopenGoal,
  saveGoal,
  type GoalDetail,
  type GoalEditor,
  type GoalEntryForm,
  type GoalForm,
  type GoalIssue,
  type GoalSummary,
} from '@expense-planner/application';
import type { GoalEntry, GoalSource } from '@expense-planner/contracts';
import { formatAmount, formatLocalDate, type ActionBinding } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useServices } from '../app-state/AppProvider.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { Icon } from '../components/Icon.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { SegmentedControl } from '../components/SegmentedControl.tsx';
import { useToast } from '../components/Toast.tsx';
import { useFocusFirstInvalid } from '../components/useFocusFirstInvalid.ts';
import { CategoryIcon, CurrencyAmountInput, EmptyState } from '../components/premium.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { HijriHint } from '../language/HijriHint.tsx';
import { useDates } from '../language/useDates.ts';
import { RecordNotFound } from '../navigation/RecordNotFound.tsx';
import {
  ActionCancelled,
  runBound,
  useBoundSave,
  useRecordAction,
} from '../navigation/recordIdentity.tsx';
import { useMalformedId, useScreenParams } from '../navigation/screenParams.ts';
import { walletHref } from '../transactions/parts.ts';
import { GOAL_FIELDS, goalEditHref, goalHref, goalMessageOf, goalsHref, todayOf } from './parts.ts';
import { useFormInstance } from '../app-state/useFormInstance.ts';

/**
 * A goal's progress (ADR-041): the bar, what is reached of the target, and what is left or
 * "Reached". The bar stops at 100%; the percent keeps counting.
 */
export function GoalProgress({
  summary,
  compact = false,
}: {
  summary: GoalSummary;
  compact?: boolean;
}) {
  const { t, language } = useLanguage();
  const dates = useDates();
  const { goal, progress, need } = summary;
  const money = (amountMinor: number) => ({ currency: goal.currency, amountMinor });
  const text = (amountMinor: number) => formatAmount(money(amountMinor), language).text;
  const width = Math.max(0, Math.min(100, progress.percent));
  const percent = t('goal.percent', { percent: String(progress.percent) });
  return (
    <div className={progress.reached ? 'goal-progress goal-reached' : 'goal-progress'}>
      <div
        className="budget-bar"
        role="progressbar"
        aria-label={goal.name}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={width}
        aria-valuetext={t('goal.progressLabel', {
          name: goal.name,
          percent: String(progress.percent),
        })}
      >
        <span className="budget-bar-fill" style={{ inlineSize: `${width}%` }} />
      </div>
      <p className="goal-figures">
        <span data-testid="goal-saved">
          {t('goal.saved', { amount: text(progress.savedMinor), target: text(goal.targetMinor) })}
        </span>
        <span className="goal-percent" data-testid="goal-percent">
          {percent}
        </span>
      </p>
      <p className="goal-status hint" data-testid="goal-status">
        {progress.reached ? (
          <>
            <Icon name="check" size={14} /> {t('goal.reached')}
          </>
        ) : (
          t('goal.left', { amount: text(progress.leftMinor) })
        )}
      </p>
      {!compact && need.kind === 'perMonth' && goal.targetDate && (
        <p className="goal-need" data-testid="goal-need">
          {t('goal.perMonth', {
            amount: text(need.amountMinor),
            date: formatLocalDate(goal.targetDate, language, dates),
          })}
        </p>
      )}
      {!compact && need.kind === 'passed' && goal.targetDate && (
        <p className="goal-need goal-passed" data-testid="goal-need">
          {t('goal.passed', { date: formatLocalDate(goal.targetDate, language, dates) })}
        </p>
      )}
      {!compact && progress.savedMinor < 0 && (
        <p className="hint" data-testid="goal-below-zero">
          {t('goal.belowZero')} <AmountText money={money(progress.savedMinor)} />
        </p>
      )}
    </div>
  );
}

function GoalRow({ summary }: { summary: GoalSummary }) {
  const { t, language } = useLanguage();
  const dates = useDates();
  const { goal } = summary;
  const when =
    goal.completedAt !== null
      ? t('goal.completedOn', {
          date: formatLocalDate(goal.completedAt.slice(0, 10), language, dates),
        })
      : goal.targetDate
        ? t('goal.by', { date: formatLocalDate(goal.targetDate, language, dates) })
        : null;
  return (
    <li className="card goal-card" data-testid="goal-row" data-goal={goal.name}>
      <div className="goal-card-head">
        <CategoryIcon icon="target" size="md" />
        <Link className="record-title" href={goalHref(goal.id)}>
          {goal.name}
        </Link>
        {when && <span className="hint">{when}</span>}
      </div>
      <GoalProgress summary={summary} compact />
    </li>
  );
}

/** S28 (EP-095): active goals, then the completed ones behind a closed section. */
export function GoalsScreen() {
  const { active } = useServices();
  const { t } = useLanguage();
  const view = useQuery({
    queryKey: ['goals', 'list'],
    queryFn: () => goalsView(active, todayOf(active.profile.timeZone)),
  });
  const empty = view.data && view.data.active.length === 0 && view.data.completed.length === 0;
  return (
    <section className="screen" data-screen-id="S28" aria-labelledby="screen-title">
      <div className="screen-header">
        <h1 id="screen-title" className="screen-title">
          {t('screen.S28')}
        </h1>
        {/* An empty list offers its one action in the empty state (EP-093), not twice. */}
        {view.data && !empty && (
          <Link className="button-primary link-button" href={goalEditHref()}>
            {t('goal.add')}
          </Link>
        )}
      </div>
      <p className="hint">{t('goal.hint')}</p>
      {view.isPending ? (
        <p role="status">{t('common.loading')}</p>
      ) : view.isError ? (
        <ScreenError message={t('error.generic')} onRetry={() => void view.refetch()} />
      ) : empty ? (
        <div className="card" data-testid="goals-empty">
          <EmptyState
            icon="target"
            title={t('goal.empty')}
            action={
              <Link className="button-primary link-button" href={goalEditHref()}>
                {t('goal.emptyAction')}
              </Link>
            }
          />
        </div>
      ) : (
        <>
          {view.data.active.length > 0 && (
            <ul className="goal-list" data-testid="goals">
              {view.data.active.map((summary) => (
                <GoalRow key={summary.goal.id} summary={summary} />
              ))}
            </ul>
          )}
          {view.data.completed.length > 0 && (
            <details className="card" data-testid="goals-completed">
              <summary>
                {t('goal.completed')} ({view.data.completed.length})
              </summary>
              <ul className="goal-list">
                {view.data.completed.map((summary) => (
                  <GoalRow key={summary.goal.id} summary={summary} />
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </section>
  );
}

/** S28 goal: progress, linked wallets or set-aside entries, and actions. */
/** EP-107 (ADR-046): the address names no goal of this profile. */
function GoalNotFound() {
  return (
    <RecordNotFound
      screenId="S28"
      title="screen.S28"
      message="goal.error.notFound"
      list={{ href: goalsHref, label: 'screen.S28' }}
    />
  );
}

export function GoalDetailScreen() {
  const id = useScreenParams('goalDetail').id;
  const { active } = useServices();
  const { t } = useLanguage();
  const detail = useQuery({
    queryKey: ['goals', 'detail', id],
    queryFn: () => goalDetail(active, id ?? '', todayOf(active.profile.timeZone)),
    enabled: id !== undefined,
  });
  if (id === undefined || (detail.isError && goalIssueOf(detail.error) === 'notFound')) {
    return <GoalNotFound />;
  }
  if (detail.isPending) return <p role="status">{t('common.loading')}</p>;
  if (detail.isError) {
    return (
      <section className="screen" data-screen-id="S28">
        <h1 className="screen-title">{t('screen.S28')}</h1>
        <ScreenError message={t('goal.error.notFound')} onRetry={() => void detail.refetch()} />
      </section>
    );
  }
  return <GoalDetailView detail={detail.data} />;
}

function GoalDetailView({ detail }: { detail: GoalDetail }) {
  const { deps, active } = useServices();
  const { t, language } = useLanguage();
  const dates = useDates();
  const router = useRouter();
  const [confirming, setConfirming] = useState<'goal' | GoalEntry | null>(null);
  const [problem, setProblem] = useState<GoalIssue | null>(null);
  const { goal } = detail;
  const completed = goal.completedAt !== null;
  // EP-107 (ADR-047): a delete is bound to this goal when its confirmation opens, Complete and
  // Reopen at the tap; each is checked again before it runs.
  const action = useRecordAction(goal.id);
  const [bound, setBound] = useState<ActionBinding | null>(null);
  const [cancelled, setCancelled] = useState(false);
  const confirm = (target: 'goal' | GoalEntry) => {
    setConfirming(target);
    setBound(action.bind());
    setCancelled(false);
  };
  const run = (binding: ActionBinding | null, work: () => Promise<unknown>, after?: () => void) => {
    setProblem(null);
    setCancelled(false);
    runBound(action, binding, goal.id, work, {
      busy: () => undefined,
      done: () => after?.(),
      failed: (error) => setProblem(goalIssueOf(error)),
      cancelled: () => setCancelled(true),
    });
  };
  return (
    <section className="screen" data-screen-id="S28" aria-labelledby="screen-title">
      <h1 id="screen-title" className="screen-title">
        {goal.name}
      </h1>
      <div className="card" data-testid="goal-detail">
        <dl className="facts">
          <div className="fact">
            <dt className="hint">{t('goal.target')}</dt>
            <dd>
              <AmountText money={{ currency: goal.currency, amountMinor: goal.targetMinor }} />
            </dd>
          </div>
          <div className="fact">
            <dt className="hint">{t('goal.targetDate.label')}</dt>
            <dd>
              {goal.targetDate
                ? formatLocalDate(goal.targetDate, language, dates)
                : t('goal.targetDate.clear')}
            </dd>
          </div>
          <div className="fact">
            <dt className="hint">{t('goal.source')}</dt>
            <dd>{t(`goal.source.${goal.source}`)}</dd>
          </div>
          {completed && (
            <div className="fact">
              <dt className="hint">{t('goal.completed')}</dt>
              <dd>{formatLocalDate(goal.completedAt!.slice(0, 10), language, dates)}</dd>
            </div>
          )}
        </dl>
        <GoalProgress summary={detail} />
      </div>
      {cancelled && <ActionCancelled />}
      {problem !== null && (
        <p className="field-error" role="alert">
          {t(goalMessageOf(problem))}
        </p>
      )}
      <div className="actions actions-start">
        {!completed && (
          <Link className="button-secondary link-button" href={goalEditHref(goal.id)}>
            {t('goal.editAction')}
          </Link>
        )}
        <button
          type="button"
          className="button-secondary"
          data-testid={completed ? 'goal-reopen' : 'goal-complete'}
          onClick={() =>
            run(action.bind(), () =>
              completed ? reopenGoal(deps, active, goal) : completeGoal(deps, active, goal),
            )
          }
        >
          {completed ? t('goal.reopen') : t('goal.complete')}
        </button>
        <button
          type="button"
          className="button-secondary"
          data-testid="goal-delete"
          onClick={() => confirm('goal')}
        >
          {t('goal.delete')}
        </button>
      </div>

      {goal.source === 'wallets' ? (
        <div className="card" data-testid="goal-wallets">
          <h2 className="card-title">{t('goal.wallets')}</h2>
          <ul className="history">
            {detail.wallets.map((line) => (
              <li key={line.walletId} className="history-item" data-testid="goal-wallet">
                {line.deleted || !line.wallet ? (
                  <span className="history-label hint">{t('goal.wallet.deleted')}</span>
                ) : (
                  <Link className="history-label" href={walletHref(line.walletId)}>
                    {line.wallet.name}
                    {line.wallet.archivedAt !== null && ` · ${t('goal.wallet.archived')}`}
                  </Link>
                )}
                <span className="history-delta">
                  <AmountText money={{ currency: goal.currency, amountMinor: line.balanceMinor }} />
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="card" data-testid="goal-entries">
          <h2 className="card-title">{t('goal.entries')}</h2>
          {!completed && <GoalEntryFormView detail={detail} />}
          {detail.entries.length === 0 ? (
            <p className="hint">{t('goal.entry.none')}</p>
          ) : (
            <ul className="history">
              {detail.entries.map((entry) => (
                <li key={entry.id} className="history-item" data-testid="goal-entry">
                  <span className="history-label">
                    {entry.amountMinor > 0 ? t('goal.entry.added') : t('goal.entry.takenBack')}
                    {entry.note && ` · ${entry.note}`}
                  </span>
                  <span className="history-delta">
                    {/* A set-aside amount is never income or expense (ADR-041): no kind. */}
                    <AmountText
                      money={{ currency: goal.currency, amountMinor: Math.abs(entry.amountMinor) }}
                    />
                  </span>
                  <span className="hint">{formatLocalDate(entry.date, language, dates)}</span>
                  {!completed && (
                    <button
                      type="button"
                      className="button-secondary button-compact"
                      onClick={() => confirm(entry)}
                    >
                      {t('goal.entry.delete')}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {confirming !== null && (
        <ConfirmDialog
          message={confirming === 'goal' ? t('goal.deleteConfirm') : t('goal.entry.deleteConfirm')}
          confirmLabel={confirming === 'goal' ? t('goal.delete') : t('goal.entry.delete')}
          onCancel={() => setConfirming(null)}
          onConfirm={() => {
            const target = confirming;
            setConfirming(null);
            if (target === 'goal') {
              run(
                bound,
                () => deleteGoal(deps, active, goal),
                () => router.replace(goalsHref),
              );
            } else {
              run(bound, () => deleteGoalEntry(deps, active, target));
            }
          }}
        />
      )}
    </section>
  );
}

function GoalEntryFormView({ detail }: { detail: GoalDetail }) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const toast = useToast();
  const today = todayOf(active.profile.timeZone);
  const empty: GoalEntryForm = { direction: 'add', amount: '', date: today, note: '' };
  const [form, setForm] = useState<GoalEntryForm>(empty);
  const [key, setKey] = useState(() => deps.ids.newId());
  const [problem, setProblem] = useState<GoalIssue | null>(null);
  const [busy, setBusy] = useState(false);
  // EP-107 (ADR-047): an amount set aside or taken back is bound to this goal.
  const { save, cancelled } = useBoundSave(detail.goal.id, setBusy);
  const set = (changes: Partial<GoalEntryForm>) => setForm((f) => ({ ...f, ...changes }));
  return (
    <form
      className="goal-entry-form"
      noValidate
      data-testid="goal-entry-form"
      onSubmit={(e) => {
        e.preventDefault();
        setProblem(null);
        save(
          () => addGoalEntry(deps, active, detail.goal, key, form),
          () => {
            toast.saved();
            setForm(empty);
            setKey(deps.ids.newId());
          },
          (err) => setProblem(goalIssueOf(err)),
        );
      }}
    >
      <p className="hint">{t('goal.entry.hint')}</p>
      {cancelled && <ActionCancelled />}
      <SegmentedControl
        label={t('goal.entry.direction')}
        options={[
          { value: 'add', label: t('goal.entry.add') },
          { value: 'takeBack', label: t('goal.entry.takeBack') },
        ]}
        value={form.direction}
        onChange={(direction) => set({ direction })}
      />
      <div className="field-row">
        <div className="field">
          <label className="label" htmlFor="goal-entry-amount">
            {t('goal.entry.amount')}
          </label>
          <input
            id="goal-entry-amount"
            className="input"
            dir="ltr"
            inputMode="decimal"
            value={form.amount}
            aria-invalid={problem === 'amount' || undefined}
            onChange={(e) => set({ amount: e.target.value })}
          />
        </div>
        <div className="field">
          <label className="label" htmlFor="goal-entry-date">
            {t('goal.entry.date')}
          </label>
          <input
            id="goal-entry-date"
            className="input"
            type="date"
            value={form.date}
            aria-invalid={problem === 'targetDate' || undefined}
            onChange={(e) => set({ date: e.target.value })}
          />
          <HijriHint value={form.date} />
        </div>
      </div>
      <div className="field">
        <label className="label" htmlFor="goal-entry-note">
          {t('goal.entry.note')}
        </label>
        <input
          id="goal-entry-note"
          className="input"
          maxLength={200}
          value={form.note}
          onChange={(e) => set({ note: e.target.value })}
        />
      </div>
      {problem !== null && (
        <p className="field-error" role="alert">
          {t(
            problem === 'amount'
              ? 'goal.error.amount'
              : problem === 'targetDate'
                ? 'goal.error.targetDate'
                : goalMessageOf(problem),
          )}
        </p>
      )}
      <div className="actions actions-start">
        <button type="submit" className="button-primary" disabled={busy}>
          {t('goal.entry.save')}
        </button>
      </div>
    </form>
  );
}

/** S28 goal form: /goal/edit/ creates, ?id=… edits. */
export function GoalEditorScreen() {
  const id = useScreenParams('goalEdit').id ?? null;
  const malformed = useMalformedId('goalEdit');
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const instance = useFormInstance();
  const loaded = useQuery({
    queryKey: ['goals', 'editor', id ?? 'new', instance],
    queryFn: async () => ({
      id: id ?? deps.ids.newId(),
      editor: await openGoalEditor(active, id),
    }),
    staleTime: Infinity,
    gcTime: 0,
  });
  if (malformed || (loaded.isError && goalIssueOf(loaded.error) === 'notFound')) {
    return <GoalNotFound />;
  }
  if (loaded.isPending) return <p role="status">{t('common.loading')}</p>;
  if (loaded.isError) {
    return (
      <section className="screen" data-screen-id="S28">
        <h1 className="screen-title">{t('goal.edit')}</h1>
        <ScreenError message={t('goal.error.notFound')} onRetry={() => void loaded.refetch()} />
      </section>
    );
  }
  // EP-109: keyed by the address, not by the editor's id, so a refresh keeps what was typed.
  return <GoalEditorForm key={id ?? 'new'} {...loaded.data} />;
}

function GoalEditorForm({ id: loadedId, editor }: { id: string; editor: GoalEditor }) {
  // EP-109: a new goal keeps the id the form opened with.
  const [id] = useState(loadedId);
  const toast = useToast();
  const { deps, active } = useServices();
  const { t, language } = useLanguage();
  const router = useRouter();
  const [form, setForm] = useState<GoalForm>(editor.form);
  const [problem, setProblem] = useState<GoalIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const { save, cancelled } = useBoundSave(id, setBusy);
  useFocusFirstInvalid(problem, busy);
  const editing = editor.goal !== null;
  const set = (changes: Partial<GoalForm>) => setForm((f) => ({ ...f, ...changes }));
  const options = goalWalletOptions(editor, form.currency);
  const error = (issue: GoalIssue) =>
    problem === issue ? (
      <p className="field-error" role="alert">
        {t(goalMessageOf(issue))}
      </p>
    ) : null;
  return (
    <section className="screen" data-screen-id="S28" aria-labelledby="screen-title">
      <h1 id="screen-title" className="screen-title">
        {editing ? t('goal.edit') : t('goal.add')}
      </h1>
      {cancelled && <ActionCancelled />}
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          const first = goalFormProblem(form);
          if (first) {
            setProblem(first);
            return;
          }
          setProblem(null);
          save(
            () => saveGoal(deps, active, { id, version: editor.goal?.version ?? null }, form),
            (saved) => {
              toast.saved();
              router.replace(goalHref(saved.id));
            },
            (err) => setProblem(goalIssueOf(err)),
          );
        }}
      >
        <div className="field">
          <label className="label" htmlFor="goal-name">
            {t('goal.name')}
          </label>
          <input
            id="goal-name"
            className="input"
            maxLength={80}
            value={form.name}
            aria-invalid={problem === 'name' || undefined}
            onChange={(e) => set({ name: e.target.value })}
          />
          {error('name')}
        </div>
        <div className="field">
          <label className="label" htmlFor="goal-currency">
            {t('goal.currency')}
          </label>
          <select
            id="goal-currency"
            className="input"
            value={form.currency}
            disabled={editing}
            aria-invalid={problem === 'currency' || undefined}
            onChange={(e) =>
              set({ currency: e.target.value as GoalForm['currency'], walletIds: [] })
            }
          >
            {editor.currencies.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          {error('currency')}
        </div>
        <CurrencyAmountInput
          id="goal-amount"
          label={t('goal.target')}
          value={form.amount}
          currency={form.currency}
          onChange={(amount) => set({ amount })}
          error={problem === 'amount' ? t('goal.error.amount') : undefined}
        />
        <div className="field">
          <label className="label" htmlFor="goal-date">
            {t('goal.targetDate')}
          </label>
          <input
            id="goal-date"
            className="input"
            type="date"
            value={form.targetDate}
            aria-invalid={problem === 'targetDate' || undefined}
            onChange={(e) => set({ targetDate: e.target.value })}
          />
          <HijriHint value={form.targetDate} />
          {error('targetDate')}
        </div>
        <fieldset className="field" disabled={editing}>
          <legend className="label" id="goal-source-label">
            {t('goal.source')}
          </legend>
          <SegmentedControl<GoalSource>
            labelledBy="goal-source-label"
            wrap
            options={[
              { value: 'wallets', label: t('goal.source.wallets'), disabled: editing },
              { value: 'manual', label: t('goal.source.manual'), disabled: editing },
            ]}
            value={form.source}
            onChange={(source) => set({ source, walletIds: [] })}
          />
          <p className="hint">
            {form.source === 'wallets' ? t('goal.source.walletsHint') : t('goal.source.manualHint')}
          </p>
          {editing && <p className="hint">{t('goal.fixedHint')}</p>}
        </fieldset>
        {form.source === 'wallets' && (
          <fieldset className="field" data-testid="goal-wallet-choices">
            <legend className="label">{t('goal.wallets')}</legend>
            {options.length === 0 ? (
              <p className="hint">{t('goal.wallet.none', { currency: form.currency })}</p>
            ) : (
              options.map(({ wallet, balanceMinor, usedBy }) => {
                const checked = form.walletIds.includes(wallet.id);
                const taken = usedBy !== null && !checked;
                return (
                  <label key={wallet.id} className="check goal-wallet-choice">
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={taken}
                      aria-invalid={problem === 'wallets' || undefined}
                      onChange={(e) =>
                        set({
                          walletIds: e.target.checked
                            ? [...form.walletIds, wallet.id]
                            : form.walletIds.filter((w) => w !== wallet.id),
                        })
                      }
                    />
                    <span>
                      {wallet.name}{' '}
                      <span className="hint">
                        {
                          formatAmount(
                            { currency: wallet.currency, amountMinor: balanceMinor },
                            language,
                          ).text
                        }
                        {taken && ` · ${t('goal.wallet.usedBy', { name: usedBy })}`}
                      </span>
                    </span>
                  </label>
                );
              })
            )}
            {/* A linked wallet deleted since stays listed until unlinked (D8). */}
            {form.walletIds
              .filter((w) => !options.some((o) => o.wallet.id === w))
              .map((w) => (
                <label key={w} className="check goal-wallet-choice">
                  <input
                    type="checkbox"
                    checked
                    onChange={() => set({ walletIds: form.walletIds.filter((x) => x !== w) })}
                  />
                  <span>{t('goal.wallet.deleted')}</span>
                </label>
              ))}
            {error('wallets')}
          </fieldset>
        )}
        {problem !== null && !GOAL_FIELDS.includes(problem) && (
          <p className="field-error" role="alert">
            {t(goalMessageOf(problem))}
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

/** The Home Goals card (D9): up to three active goals in the Home currency. */
export function GoalsCard({
  summaries,
  count,
}: {
  summaries: readonly GoalSummary[];
  count: number;
}) {
  const { t } = useLanguage();
  return (
    <section className="card home-section" data-testid="widget-goals" aria-labelledby="home-goals">
      <h2 id="home-goals" className="card-title">
        {t('goal.home')}
      </h2>
      <ul className="goal-list goal-list-compact">
        {summaries.map((summary) => (
          <li key={summary.goal.id} data-testid="home-goal" data-goal={summary.goal.name}>
            <Link className="record-title" href={goalHref(summary.goal.id)}>
              {summary.goal.name}
            </Link>
            <GoalProgress summary={summary} compact />
          </li>
        ))}
      </ul>
      <Link href={goalsHref} className="section-link">
        {t('goal.home.all', { n: String(count) })}
      </Link>
    </section>
  );
}
