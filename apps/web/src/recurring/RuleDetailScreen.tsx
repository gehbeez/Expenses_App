'use client';

import {
  deleteRecurringRule,
  duplicateRecurringRule,
  holdNextOccurrence,
  pauseRecurringRule,
  recurringRuleDetail,
  resumeRecurringRule,
  skipNextOccurrence,
  stopRecurringRule,
  type RecurringRuleDetail,
} from '@expense-planner/application';
import type { RecurringOccurrence } from '@expense-planner/contracts';
import {
  describeSchedule,
  formatLocalDate,
  reminderChoiceLabel,
  type ActionBinding,
} from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useServices } from '../app-state/AppProvider.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { BackLink } from '../components/ListRows.tsx';
import { CategoryIcon } from '../components/premium.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { Sheet } from '../components/selectors.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { HijriHint } from '../language/HijriHint.tsx';
import { useDates } from '../language/useDates.ts';
import { RecordNotFound } from '../navigation/RecordNotFound.tsx';
import { ActionCancelled, runBound, useRecordAction } from '../navigation/recordIdentity.tsx';
import { useScreenParams } from '../navigation/screenParams.ts';
import { detailHref } from '../transactions/parts.ts';
import {
  RECURRING_HREF,
  confirmHref,
  recMessage,
  recProblemOf,
  ruleEditorHref,
  ruleHref,
} from './parts.ts';
import { ScreenError } from '../components/ScreenError.tsx';

/** S20 rule detail: schedule, actions and the history of its dates. */
export function RuleDetailScreen() {
  const id = useScreenParams('ruleDetail').id;
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const detail = useQuery({
    queryKey: ['recurring', 'detail', id],
    queryFn: () => recurringRuleDetail(deps, active, id ?? ''),
    enabled: id !== undefined,
  });
  // EP-107 (ADR-046): the address names no rule of this profile.
  if (id === undefined || (detail.isError && recProblemOf(detail.error) === 'notFound')) {
    return (
      <RecordNotFound
        screenId="S20"
        title="screen.S20"
        message="rec.error.notFound"
        list={{ href: RECURRING_HREF, label: 'screen.S20' }}
      />
    );
  }
  if (detail.isPending) return <p role="status">{t('common.loading')}</p>;
  if (detail.isError) {
    return (
      <section className="screen" data-screen-id="S20">
        <h1 className="screen-title">{t('screen.S20')}</h1>
        <ScreenError
          message={t(recMessage(recProblemOf(detail.error)))}
          onRetry={() => void detail.refetch()}
        />
        <Link href={RECURRING_HREF}>{t('common.back')}</Link>
      </section>
    );
  }
  return <Detail detail={detail.data} />;
}

function Detail({ detail }: { detail: RecurringRuleDetail }) {
  const { deps, active } = useServices();
  const { language, t } = useLanguage();
  const dates = useDates();
  const router = useRouter();
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [confirming, setConfirming] = useState<'stop' | 'delete' | null>(null);
  const [pausing, setPausing] = useState(false);
  const [until, setUntil] = useState('');
  const [untilError, setUntilError] = useState<string | null>(null);
  const { summary } = detail;
  const { rule, version } = summary;
  const d = version.defaults;
  // EP-107 (ADR-047): every action is bound to this rule: Pause, Stop and Delete when their
  // sheet or confirmation opens, the others at the tap; each is checked again before it runs.
  const action = useRecordAction(rule.id);
  const [bound, setBound] = useState<ActionBinding | null>(null);
  const [cancelled, setCancelled] = useState(false);
  const run = (
    binding: ActionBinding | null,
    work: () => Promise<unknown>,
    done?: (result: unknown) => string | void,
    failed: (error: unknown) => void = (e) =>
      setMessage({ text: t(recMessage(recProblemOf(e))), error: true }),
  ) => {
    setMessage(null);
    setCancelled(false);
    let result: unknown;
    runBound(
      action,
      binding,
      rule.id,
      async () => {
        result = await work();
      },
      {
        busy: () => undefined,
        done: () => {
          const text = done?.(result);
          if (text) setMessage({ text, error: false });
        },
        failed,
        cancelled: () => setCancelled(true),
      },
    );
  };
  const opening = () => {
    setBound(action.bind());
    setCancelled(false);
  };
  const live = summary.status === 'active' || summary.status === 'paused';
  const dateOf = (o: unknown) =>
    formatLocalDate((o as RecurringOccurrence).scheduledDate, language, dates);
  return (
    <section className="screen" data-screen-id="S20" aria-labelledby="screen-title">
      <BackLink href={RECURRING_HREF} label={t('screen.S20')} />
      {/* Batch 2: the rule at a glance, as S05 shows a record, then its facts. */}
      <div className="card detail-hero">
        <CategoryIcon icon="recurring" size="lg" />
        <div className="detail-hero-text">
          <h1 id="screen-title" className="screen-title">
            {rule.title}
          </h1>
          <p className="detail-hero-subtitle">{describeSchedule(version.schedule, language)}</p>
        </div>
        <p className="detail-hero-amount">
          {summary.currency && (
            <AmountText
              money={{ currency: summary.currency, amountMinor: d.amountMinor }}
              {...(d.type === 'transfer' ? {} : { kind: d.type })}
            />
          )}
        </p>
      </div>
      <div className="card" data-testid="rule-detail">
        <dl className="details">
          <dt>{t('tx.type')}</dt>
          <dd>{t(`tx.type.${d.type}`)}</dd>
          <dt>{t(d.type === 'transfer' ? 'tx.from' : 'tx.wallet')}</dt>
          <dd>{summary.walletName}</dd>
          {d.type === 'transfer' ? (
            <>
              <dt>{t('tx.to')}</dt>
              <dd>{summary.destinationName}</dd>
            </>
          ) : (
            <>
              <dt>{t('tx.category')}</dt>
              <dd>{summary.categoryName}</dd>
            </>
          )}
          <dt>{t('rec.schedule')}</dt>
          <dd data-testid="rule-schedule">{describeSchedule(version.schedule, language)}</dd>
          <dt>{t('rec.mode')}</dt>
          <dd>{t(`rec.mode.${rule.postingMode}`)}</dd>
          <dt>{t('rec.status')}</dt>
          <dd data-testid="rule-status">
            {summary.status === 'paused' && rule.pausedUntil
              ? t('rec.pausedUntil', { date: formatLocalDate(rule.pausedUntil, language, dates) })
              : t(`rec.status.${summary.status}`)}
          </dd>
          <dt>{t('reminder.label')}</dt>
          <dd data-testid="rule-reminder">
            {reminderChoiceLabel(rule.reminderDaysBefore, language)}
          </dd>
          <dt>{t('rec.sort.next')}</dt>
          <dd data-testid="rule-next">
            {summary.next ? formatLocalDate(summary.next, language, dates) : t('rec.noNext')}
          </dd>
          {d.note && (
            <>
              <dt>{t('tx.note')}</dt>
              <dd>{d.note}</dd>
            </>
          )}
        </dl>
        {summary.crossCurrency && <p className="hint">{t('rec.crossCurrency')}</p>}
        {rule.autoSwitchedAt && <p className="hint">{t('rec.autoSwitched')}</p>}
      </div>
      <Sheet
        open={pausing}
        title={t('rec.pause.title', { title: rule.title })}
        onClose={() => setPausing(false)}
      >
        <form
          data-testid="pause-form"
          onSubmit={(e) => {
            e.preventDefault();
            setUntilError(null);
            run(
              bound,
              () => pauseRecurringRule(deps, active, rule.id, until === '' ? null : until),
              () => setPausing(false),
              (error) => setUntilError(t(recMessage(recProblemOf(error)))),
            );
          }}
        >
          <div className="field">
            <label className="label" htmlFor="pause-until">
              {t('rec.pauseUntil')}
            </label>
            <input
              id="pause-until"
              className="input"
              type="date"
              dir="ltr"
              value={until}
              aria-invalid={untilError !== null}
              aria-describedby="pause-until-hint"
              onChange={(e) => setUntil(e.target.value)}
            />
            <HijriHint value={until} />
            <p id="pause-until-hint" className="hint">
              {t('rec.pauseUntil.hint')}
            </p>
            {untilError && (
              <p className="field-error" role="alert">
                {untilError}
              </p>
            )}
          </div>
          <div className="actions">
            <button type="button" className="button-secondary" onClick={() => setPausing(false)}>
              {t('common.cancel')}
            </button>
            <button type="submit" className="button-primary" data-testid="pause-confirm">
              {t('rec.pause')}
            </button>
          </div>
        </form>
      </Sheet>
      <div className="actions actions-start actions-wrap">
        {live && (
          <Link
            className="button-secondary button-compact link-button"
            href={ruleEditorHref({ ruleId: rule.id })}
          >
            {t('rec.edit')}
          </Link>
        )}
        {summary.status === 'active' && (
          <>
            <button
              type="button"
              className="button-secondary button-compact"
              onClick={() => {
                setUntil('');
                setUntilError(null);
                setPausing(true);
                opening();
              }}
            >
              {t('rec.pause')}
            </button>
            <button
              type="button"
              className="button-secondary button-compact"
              onClick={() =>
                run(
                  action.bind(),
                  () => skipNextOccurrence(deps, active, rule.id),
                  (o) => t('rec.skippedNext', { date: dateOf(o) }),
                )
              }
            >
              {t('rec.skipNext')}
            </button>
            <button
              type="button"
              className="button-secondary button-compact"
              onClick={() =>
                run(
                  action.bind(),
                  () => holdNextOccurrence(deps, active, rule.id),
                  (o) => t('rec.heldNext', { date: dateOf(o) }),
                )
              }
            >
              {t('rec.editNext')}
            </button>
          </>
        )}
        {summary.status === 'paused' && (
          <button
            type="button"
            className="button-secondary button-compact"
            onClick={() =>
              run(action.bind(), () => resumeRecurringRule(deps, active, rule.id, rule.version))
            }
          >
            {t('rec.resume')}
          </button>
        )}
        <button
          type="button"
          className="button-secondary button-compact"
          onClick={() =>
            run(
              action.bind(),
              () => duplicateRecurringRule(deps, active, rule.id),
              (copy) => {
                router.push(ruleHref((copy as { id: string }).id));
              },
            )
          }
        >
          {t('rec.duplicate')}
        </button>
        {live && (
          <button
            type="button"
            className="button-secondary button-compact"
            onClick={() => {
              setConfirming('stop');
              opening();
            }}
          >
            {t('rec.stop')}
          </button>
        )}
        <button
          type="button"
          className="button-secondary button-compact"
          onClick={() => {
            setConfirming('delete');
            opening();
          }}
        >
          {t('rec.delete')}
        </button>
      </div>
      {confirming !== null && (
        <ConfirmDialog
          message={
            confirming === 'stop'
              ? t('rec.stopConfirm', { title: rule.title })
              : t('rec.deleteConfirm', { title: rule.title })
          }
          confirmLabel={confirming === 'stop' ? t('rec.stop') : t('rec.delete')}
          onCancel={() => setConfirming(null)}
          onConfirm={() => {
            const chosen = confirming;
            setConfirming(null);
            if (chosen === 'stop') {
              run(bound, () => stopRecurringRule(deps, active, rule.id, rule.version));
            } else if (chosen === 'delete') {
              run(
                bound,
                () => deleteRecurringRule(deps, active, rule.id, rule.version),
                () => {
                  router.replace(RECURRING_HREF);
                },
              );
            }
          }}
        />
      )}
      {cancelled && <ActionCancelled />}
      {message && (
        <p
          className={message.error ? 'field-error' : 'hint'}
          role={message.error ? 'alert' : 'status'}
        >
          {message.text}
        </p>
      )}
      <h2 className="card-title">{t('rec.history')}</h2>
      {detail.occurrences.length === 0 ? (
        <p className="empty">{t('rec.history.empty')}</p>
      ) : (
        <ul className="history" data-testid="rule-history">
          {detail.occurrences.map((o) => (
            <HistoryRow key={o.id} occurrence={o} />
          ))}
        </ul>
      )}
    </section>
  );
}

function HistoryRow({ occurrence: o }: { occurrence: RecurringOccurrence }) {
  const { language, t } = useLanguage();
  const dates = useDates();
  const posted =
    o.transferId !== null
      ? ({ type: 'transfer', id: o.transferId } as const)
      : o.transactionId !== null
        ? ({ type: 'transaction', id: o.transactionId } as const)
        : null;
  return (
    <li className="history-item" data-testid="occurrence-row" data-status={o.status}>
      <span className="history-label">{formatLocalDate(o.scheduledDate, language, dates)}</span>
      <span className="badge">{t(`rec.occ.${o.status}`)}</span>
      {posted && <Link href={detailHref(posted)}>{t('rec.openEntry')}</Link>}
      {o.status === 'pending' && <Link href={confirmHref(o.id)}>{t('rec.review')}</Link>}
    </li>
  );
}
