'use client';

import { ReminderField } from '../reminders/ReminderField.tsx';
import { InstallmentActions, InstallmentSections } from './InstallmentScreens.tsx';
import { DebtAdjustments } from './DebtAdjustments.tsx';
import {
  DebtError,
  debtDetail,
  debtEditor,
  debtIssueOf,
  debtsView,
  filterDebts,
  paymentEditor,
  paymentPreview,
  recordPayment,
  reopenDebt,
  saveDebt,
  voidDebt,
  voidPayment,
  writeOffDebt,
  type DebtDetail,
  type DebtEditor,
  type DebtForm,
  type DebtIssue,
  type DebtListFilter,
  type DebtSummary,
  type PaymentEditor,
  type PaymentForm,
} from '@expense-planner/application';
import type { DebtDirection, Money } from '@expense-planner/contracts';
import type { ActionBinding } from '@expense-planner/ui';
import {
  formatAmount,
  formatDateTime,
  formatLocalDate,
  reminderChoiceLabel,
} from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { useServices } from '../app-state/AppProvider.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { CategoryIcon, EmptyState } from '../components/premium.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { SegmentedControl } from '../components/SegmentedControl.tsx';
import { useFocusFirstInvalid } from '../components/useFocusFirstInvalid.ts';
import { useToast } from '../components/Toast.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { HijriHint } from '../language/HijriHint.tsx';
import { useDates } from '../language/useDates.ts';
import { DebtNotFound } from './DebtNotFound.tsx';
import {
  ActionCancelled,
  runBound,
  useBoundSave,
  useRecordAction,
} from '../navigation/recordIdentity.tsx';
import { useMalformedId, useScreenParams } from '../navigation/screenParams.ts';
import {
  debtEditHref,
  debtHref,
  debtMessageOf,
  debtOverviewHref,
  debtsHref,
  installmentsHref,
  paymentHref,
  personHref,
} from './parts.ts';
import { usePinned } from '../app-state/usePinned.ts';
import { useFormInstance } from '../app-state/useFormInstance.ts';
import { NewerVersionNotice } from '../sync/NewerVersionNotice.tsx';

const DIRECTIONS: readonly DebtDirection[] = ['receivable', 'payable'];

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="fact">
      <dt className="hint">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function StatusBadge({ summary }: { summary: DebtSummary }) {
  const { t } = useLanguage();
  const warn = summary.status === 'overdue';
  return (
    <span
      className={warn ? 'badge badge-warning' : 'badge'}
      data-testid="debt-status"
      data-status={summary.status}
    >
      {t(`debt.status.${summary.status}`)}
    </span>
  );
}

/** S15 debts (EP-016): what is owed each way, per currency, and the list of debts. */
export function DebtsScreen() {
  const { active } = useServices();
  const { t } = useLanguage();
  // EP-057: S21's "Closed debts" opens the list on Closed; a choice made here wins.
  const shown = useScreenParams('debts').show;
  const [chosen, setFilter] = useState<DebtListFilter | null>(null);
  const filter = chosen ?? (shown === 'closed' ? 'closed' : 'open');
  const [direction, setDirection] = useState<DebtDirection | 'all'>('all');
  const view = useQuery({
    queryKey: ['debts', 'list'],
    queryFn: () => debtsView(active, new Date().toISOString()),
  });

  return (
    <section className="screen" data-screen-id="S15" aria-labelledby="screen-title">
      <div className="screen-header">
        <h1 id="screen-title" className="screen-title">
          {t('screen.S15')}
        </h1>
        {/* An empty list offers its one action in the empty state (EP-093), not twice. */}
        {view.data?.any !== false && (
          <Link className="button-primary link-button" href={debtEditHref()}>
            {t('debt.add')}
          </Link>
        )}
        {/* EP-038 (D8): the dedicated installment purchase workflow. */}
        <Link className="button-secondary link-button" href={installmentsHref()}>
          {t('inst.buy')}
        </Link>
      </div>
      <p className="hint">{t('debt.hint')}</p>
      {/* EP-057 (D1): the Debt & Installment dashboard, once a debt exists. */}
      {view.data?.any && (
        <Link className="section-link" href={debtOverviewHref} data-testid="debts-overview-link">
          {t('debtDash.homeLink')}
        </Link>
      )}
      {view.isPending ? (
        <p role="status">{t('common.loading')}</p>
      ) : view.isError ? (
        <ScreenError message={t('error.generic')} onRetry={() => void view.refetch()} />
      ) : !view.data.any ? (
        <div className="card" data-testid="debts-empty">
          <EmptyState
            icon="money"
            title={t('debt.empty')}
            action={
              <Link className="button-primary link-button" href={debtEditHref()}>
                {t('debt.add')}
              </Link>
            }
          />
        </div>
      ) : (
        <>
          {view.data.totals.length > 0 && (
            <div className="card" data-testid="debt-totals">
              <h2 className="card-title">{t('debt.totals')}</h2>
              <dl className="facts">
                {view.data.totals.map((total) => (
                  <Fact
                    key={`${total.currency}-${total.direction}`}
                    label={t(total.direction === 'receivable' ? 'debt.owedToMe' : 'debt.iOwe')}
                  >
                    <span data-testid={`debt-total-${total.direction}-${total.currency}`}>
                      <AmountText
                        money={{ currency: total.currency, amountMinor: total.outstandingMinor }}
                      />
                    </span>
                  </Fact>
                ))}
              </dl>
            </div>
          )}
          <div className="field-row">
            <fieldset className="field">
              <legend className="label">{t('debt.filter')}</legend>
              <SegmentedControl
                label={t('debt.filter')}
                value={filter}
                options={[
                  { value: 'open', label: t('debt.filter.open') },
                  { value: 'closed', label: t('debt.filter.closed') },
                ]}
                onChange={setFilter}
              />
            </fieldset>
            <div className="field">
              <label className="label" htmlFor="debt-direction-filter">
                {t('debt.direction')}
              </label>
              <select
                id="debt-direction-filter"
                className="input"
                value={direction}
                onChange={(e) => setDirection(e.target.value as DebtDirection | 'all')}
              >
                <option value="all">{t('debt.direction.all')}</option>
                {DIRECTIONS.map((d) => (
                  <option key={d} value={d}>
                    {t(`debt.direction.${d}`)}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <DebtList
            debts={filterDebts(view.data.debts, filter, direction === 'all' ? null : direction)}
          />
        </>
      )}
    </section>
  );
}

export function DebtList({ debts }: { debts: readonly DebtSummary[] }) {
  const { t, language } = useLanguage();
  const dates = useDates();
  if (debts.length === 0) {
    return (
      <p className="empty card" data-testid="debts-none">
        {t('debt.noResults')}
      </p>
    );
  }
  return (
    <ul className="record-list" data-testid="debts">
      {debts.map((s) => (
        <li
          key={s.debt.id}
          className="record-item"
          data-testid="debt-row"
          data-counterparty={s.counterparty}
        >
          <CategoryIcon icon={s.debt.direction === 'receivable' ? 'income' : 'expense'} size="md" />
          <Link className="record-title" href={debtHref(s.debt.id)}>
            {s.counterparty}
          </Link>
          <span className="record-amount">
            <AmountText money={{ currency: s.debt.currency, amountMinor: s.outstandingMinor }} />
          </span>
          <div className="record-meta">
            <p>
              {t(`debt.direction.${s.debt.direction}`)} · <StatusBadge summary={s} />
              {s.debt.dueDate && (
                <> · {t('debt.due', { date: formatLocalDate(s.debt.dueDate, language, dates) })}</>
              )}
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** S15 detail: what is still owed, the payments, and the debt's actions. */
export function DebtDetailScreen() {
  const id = useScreenParams('debtDetail').id;
  const { active } = useServices();
  const { t } = useLanguage();
  const detail = useQuery({
    queryKey: ['debts', 'detail', id],
    queryFn: async () => {
      const found = await debtDetail(active, id ?? '', new Date().toISOString());
      if (!found) throw new DebtError('notFound', `debt ${id} not found`);
      return found;
    },
    enabled: id !== undefined,
  });
  if (id === undefined || (detail.isError && debtIssueOf(detail.error) === 'notFound')) {
    return <DebtNotFound />;
  }
  if (detail.isPending) return <p role="status">{t('common.loading')}</p>;
  if (detail.isError) {
    return (
      <section className="screen" data-screen-id="S15">
        <h1 className="screen-title">{t('screen.S15')}</h1>
        <ScreenError message={t('debt.error.notFound')} onRetry={() => void detail.refetch()} />
      </section>
    );
  }
  return <DebtDetailView detail={detail.data} />;
}

type Pending =
  | { kind: 'void' }
  | { kind: 'writeOff' }
  | { kind: 'voidPayment'; id: string; version: number; debtId: string };

function DebtDetailView({ detail }: { detail: DebtDetail }) {
  const { deps, active } = useServices();
  const { t, language } = useLanguage();
  const dates = useDates();
  const router = useRouter();
  const [pending, setPending] = useState<Pending | null>(null);
  const [problem, setProblem] = useState<DebtIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState('');
  const { summary } = detail;
  const { debt } = summary;
  const money = (amountMinor: number): Money => ({ currency: debt.currency, amountMinor });
  // EP-107 (ADR-047): each action is bound to this debt when it starts (its dialog opens, or the
  // tap for Reopen) and checked again before it runs; a mismatch cancels it and writes nothing.
  const action = useRecordAction(debt.id);
  const [bound, setBound] = useState<ActionBinding | null>(null);
  const [cancelled, setCancelled] = useState(false);
  const open = (next: Pending) => {
    setPending(next);
    setBound(action.bind());
    setCancelled(false);
    setProblem(null);
  };
  const run = (
    binding: ActionBinding | null,
    targetId: string,
    work: () => Promise<unknown>,
    after?: () => void,
  ) => {
    setProblem(null);
    setCancelled(false);
    runBound(action, binding, targetId, work, {
      busy: setBusy,
      done: () => {
        setPending(null);
        after?.();
      },
      failed: (error) => {
        setPending(null);
        setProblem(debtIssueOf(error));
      },
      cancelled: () => {
        setPending(null);
        setCancelled(true);
      },
    });
  };

  return (
    <section className="screen" data-screen-id="S15" aria-labelledby="screen-title">
      <h1 id="screen-title" className="screen-title">
        {summary.counterparty}
      </h1>
      <NewerVersionNotice id={summary.debt.id} />
      <div className="card">
        <p className="balance" data-testid="debt-outstanding">
          <AmountText money={money(summary.outstandingMinor)} />
        </p>
        <p className="hint">
          {t('debt.outstanding')} · {t(`debt.direction.${debt.direction}`)} ·{' '}
          <StatusBadge summary={summary} />
        </p>
        <dl className="facts">
          <Fact label={t('debt.principal')}>
            <AmountText money={money(debt.principalMinor)} />
          </Fact>
          <Fact label={t('debt.paid')}>
            <span data-testid="debt-paid">
              <AmountText money={money(summary.settledMinor)} />
            </span>
          </Fact>
          {debt.writeOff && (
            <Fact label={t('debt.writtenOff')}>
              <AmountText money={money(debt.writeOff.amountMinor)} />
            </Fact>
          )}
          {detail.person && (
            <Fact label={t('debt.person')}>
              <Link href={personHref(detail.person.id)}>{detail.person.name}</Link>
            </Fact>
          )}
          <Fact label={t('debt.date')}>
            {formatLocalDate(debt.occurredLocalDate, language, dates)}
          </Fact>
          {debt.dueDate && (
            <Fact label={t('debt.dueDate')}>{formatLocalDate(debt.dueDate, language, dates)}</Fact>
          )}
          {debt.dueDate && debt.reminderDaysBefore != null && (
            <Fact label={t('reminder.label')}>
              {reminderChoiceLabel(debt.reminderDaysBefore, language)}
            </Fact>
          )}
          {debt.note && <Fact label={t('debt.note')}>{debt.note}</Fact>}
        </dl>
        <p className="hint">
          {detail.openingWalletName === null
            ? t('debt.noCash')
            : t('debt.openedWith', { wallet: detail.openingWalletName })}
        </p>
      </div>

      <InstallmentSections detail={detail} />
      <DebtAdjustments detail={detail} />

      {cancelled && <ActionCancelled />}
      {problem !== null && (
        <p className="field-error" role="alert">
          {t(debtMessageOf(problem))}
        </p>
      )}

      {debt.status === 'posted' && (
        <div className="actions actions-start">
          {detail.canPay && (
            <Link className="button-primary link-button" href={paymentHref(debt.id)}>
              {t('debt.pay')}
            </Link>
          )}
          <Link className="button-secondary link-button" href={debtEditHref({ id: debt.id })}>
            {t('debt.edit')}
          </Link>
          {detail.canWriteOff && (
            <button
              type="button"
              className="button-secondary"
              disabled={busy}
              onClick={() => open({ kind: 'writeOff' })}
            >
              {t('debt.writeOff')}
            </button>
          )}
          {detail.canReopen && (
            <button
              type="button"
              className="button-secondary"
              disabled={busy}
              onClick={() =>
                run(action.bind(), debt.id, () => reopenDebt(deps, active, debt, deps.ids.newId()))
              }
            >
              {t('debt.reopen')}
            </button>
          )}
          {detail.canVoid && (
            <button
              type="button"
              className="button-secondary"
              disabled={busy}
              onClick={() => open({ kind: 'void' })}
            >
              {t('debt.void')}
            </button>
          )}
          <InstallmentActions detail={detail} />
        </div>
      )}

      <div className="card" data-testid="debt-payments">
        <h2 className="card-title">{t('debt.payments')}</h2>
        {detail.settlements.length === 0 ? (
          <p className="hint">{t('debt.noPayments')}</p>
        ) : (
          <ul className="history">
            {detail.settlements.map(({ settlement, walletName, outstandingAfterMinor }) => {
              const voided = settlement.status === 'void';
              return (
                <li
                  key={settlement.id}
                  className="history-item"
                  data-testid="payment-row"
                  data-voided={voided || undefined}
                >
                  <span className="history-label">{walletName}</span>
                  <span className="history-delta">
                    <AmountText money={money(settlement.principalMinor)} />
                  </span>
                  <span className="hint">
                    {formatDateTime(settlement.occurredAt, settlement.occurredTz, language, dates)}
                    {settlement.interestMinor !== null && (
                      <>
                        {' · '}
                        {t('debt.payment.interest', {
                          amount: formatAmount(money(settlement.interestMinor), language).text,
                        })}
                      </>
                    )}
                    {outstandingAfterMinor !== null && (
                      <>
                        {' · '}
                        {t('debt.payment.after', {
                          amount: formatAmount(money(outstandingAfterMinor), language).text,
                        })}
                      </>
                    )}
                    {voided && (
                      <>
                        {' '}
                        <span className="badge badge-voided">{t('debt.payment.voided')}</span>
                      </>
                    )}
                  </span>
                  {!voided && debt.status === 'posted' && debt.writeOff === null && (
                    <div className="actions actions-start">
                      <button
                        type="button"
                        className="button-secondary"
                        disabled={busy}
                        onClick={() =>
                          open({
                            kind: 'voidPayment',
                            id: settlement.id,
                            version: settlement.version,
                            debtId: settlement.debtId,
                          })
                        }
                      >
                        {t('debt.payment.void')}
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {pending?.kind === 'void' && (
        <ConfirmDialog
          message={t('debt.voidConfirm')}
          confirmLabel={t('debt.void')}
          onCancel={() => setPending(null)}
          onConfirm={() =>
            run(
              bound,
              debt.id,
              () => voidDebt(deps, active, debt, deps.ids.newId()),
              () => router.push(debtsHref),
            )
          }
        />
      )}
      {pending?.kind === 'writeOff' && (
        <div
          className="card"
          role="dialog"
          aria-labelledby="write-off-title"
          data-testid="write-off"
        >
          <h2 className="card-title" id="write-off-title">
            {t('debt.writeOff')}
          </h2>
          <p>
            {t('debt.writeOffConfirm', {
              amount: formatAmount(money(summary.outstandingMinor), language).text,
            })}
          </p>
          {/* EP-038 (Q4): an optional reason, kept with the write-off. */}
          <div className="field">
            <label className="label" htmlFor="write-off-reason">
              {t('inst.reason')}
            </label>
            <input
              id="write-off-reason"
              className="input"
              value={reason}
              maxLength={200}
              autoFocus
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
          <div className="actions actions-start">
            <button
              type="button"
              className="button-primary"
              disabled={busy}
              onClick={() =>
                run(bound, debt.id, () =>
                  writeOffDebt(deps, active, debt, deps.ids.newId(), reason),
                )
              }
            >
              {t('debt.writeOff')}
            </button>
            <button type="button" className="button-secondary" onClick={() => setPending(null)}>
              {t('common.cancel')}
            </button>
          </div>
        </div>
      )}
      {pending?.kind === 'voidPayment' && (
        <ConfirmDialog
          message={t('debt.payment.voidConfirm')}
          confirmLabel={t('debt.payment.void')}
          onCancel={() => setPending(null)}
          onConfirm={() =>
            run(bound, pending.debtId, () => voidPayment(deps, active, pending, deps.ids.newId()))
          }
        />
      )}
    </section>
  );
}

/** S15 debt form: /debt/edit/ creates (optionally for a person), ?id=… edits. */
export function DebtEditorScreen() {
  const params = useScreenParams('debtEdit');
  const id = params.id ?? null;
  const personId = params.person ?? null;
  const direction = params.direction ?? null;
  const malformed = useMalformedId('debtEdit');
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const instance = useFormInstance();
  const editor = useQuery({
    queryKey: ['debts', 'editor', id ?? 'new', personId, direction, instance],
    queryFn: async () => {
      const found = await debtEditor(
        deps,
        active,
        id
          ? { action: 'edit', id }
          : {
              action: 'create',
              ...(personId ? { personId } : {}),
              ...(direction === 'receivable' || direction === 'payable' ? { direction } : {}),
            },
      );
      if (!found) throw new DebtError('notFound', `debt ${id ?? ''} not found`);
      return found;
    },
    staleTime: Infinity,
    gcTime: 0,
  });
  // EP-107 (ADR-046): a malformed id never opens an empty form for a new debt.
  if (malformed) return <DebtNotFound />;
  if (editor.isPending) return <p role="status">{t('common.loading')}</p>;
  if (editor.isError) {
    return (
      <section className="screen" data-screen-id="S15">
        <h1 className="screen-title">{t('debt.edit')}</h1>
        <ScreenError message={t('debt.error.notFound')} onRetry={() => void editor.refetch()} />
      </section>
    );
  }
  // EP-109: keyed by the address, not by the editor's id, so a refresh keeps what was typed.
  return <DebtEditorForm key={id ?? 'new'} editor={editor.data} />;
}

function DebtEditorForm({ editor: loaded }: { editor: DebtEditor }) {
  const editor = usePinned(loaded, ['debtId', 'movementId']);
  const toast = useToast();
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const router = useRouter();
  const [form, setForm] = useState<DebtForm>(editor.initial);
  const [typed, setTyped] = useState(editor.initial.personId === '');
  const [problem, setProblem] = useState<DebtIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const [key] = useState(() => deps.ids.newId());
  const { save, cancelled } = useBoundSave(editor.debtId, setBusy);
  useFocusFirstInvalid(problem, busy);
  const set = (changes: Partial<DebtForm>) => setForm((f) => ({ ...f, ...changes }));
  const wallets = editor.wallets.filter((w) => w.currency === form.currency);
  const editing = editor.editing !== null;
  const error = (...issues: DebtIssue[]) =>
    problem !== null && issues.includes(problem) ? t(debtMessageOf(problem)) : null;

  return (
    <section className="screen" data-screen-id="S15" aria-labelledby="screen-title">
      <h1 id="screen-title" className="screen-title">
        {editing ? t('debt.edit') : t('debt.add')}
      </h1>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          setProblem(null);
          save(
            () => saveDebt(deps, active, editor, typed ? { ...form, personId: '' } : form, key),
            (debt) => {
              toast.saved();
              router.replace(debtHref(debt.id));
            },
            (err) => setProblem(debtIssueOf(err)),
          );
        }}
      >
        <fieldset className="field">
          <legend className="label">{t('debt.direction')}</legend>
          <SegmentedControl
            label={t('debt.direction')}
            value={form.direction}
            options={DIRECTIONS.map((d) => ({
              value: d,
              label: t(`debt.direction.${d}`),
              disabled: editing,
            }))}
            onChange={(direction) => set({ direction })}
          />
          <p className="hint">{t(`debt.direction.${form.direction}.hint`)}</p>
        </fieldset>

        {!typed && editor.people.length > 0 ? (
          <div className="field">
            <label className="label" htmlFor="debt-person">
              {t('debt.person')}
            </label>
            <select
              id="debt-person"
              className="input"
              value={form.personId}
              aria-invalid={problem === 'counterparty' || undefined}
              onChange={(e) => set({ personId: e.target.value })}
            >
              <option value="">—</option>
              {editor.people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <button type="button" className="button-secondary" onClick={() => setTyped(true)}>
              {t('debt.person.typed')}
            </button>
            {error('counterparty') && (
              <p className="field-error" role="alert">
                {error('counterparty')}
              </p>
            )}
          </div>
        ) : (
          <div className="field">
            <label className="label" htmlFor="debt-name">
              {t('debt.counterpartyName')}
            </label>
            <input
              id="debt-name"
              className="input"
              maxLength={80}
              value={form.counterpartyName}
              aria-invalid={problem === 'counterparty' || undefined}
              onChange={(e) => set({ counterpartyName: e.target.value })}
            />
            {editor.people.length > 0 && (
              <button type="button" className="button-secondary" onClick={() => setTyped(false)}>
                {t('debt.person')}
              </button>
            )}
            {error('counterparty') && (
              <p className="field-error" role="alert">
                {error('counterparty')}
              </p>
            )}
          </div>
        )}

        <div className="field-row">
          <div className="field">
            <label className="label" htmlFor="debt-amount">
              {t('debt.amount')}
            </label>
            <input
              id="debt-amount"
              className="input"
              dir="ltr"
              inputMode="decimal"
              value={form.amount}
              aria-invalid={error('amount', 'belowSettled') ? true : undefined}
              onChange={(e) => set({ amount: e.target.value })}
            />
            {error('amount', 'belowSettled') && (
              <p className="field-error" role="alert">
                {error('amount', 'belowSettled')}
              </p>
            )}
          </div>
          <div className="field">
            <label className="label" htmlFor="debt-currency">
              {t('debt.currency')}
            </label>
            <select
              id="debt-currency"
              className="input"
              value={form.currency}
              disabled={editing}
              onChange={(e) =>
                set({ currency: e.target.value as DebtForm['currency'], walletId: '' })
              }
            >
              {editor.currencies.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="field">
          <label className="label" htmlFor="debt-wallet">
            {t('debt.wallet')}
          </label>
          <select
            id="debt-wallet"
            className="input"
            value={form.walletId}
            aria-invalid={error('wallet', 'currency') ? true : undefined}
            aria-describedby="debt-wallet-hint"
            onChange={(e) => set({ walletId: e.target.value })}
          >
            <option value="">{t('debt.wallet.none')}</option>
            {wallets.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
          <p className="hint" id="debt-wallet-hint">
            {t(`debt.wallet.hint.${form.direction}`)}
          </p>
          {error('wallet', 'currency') && (
            <p className="field-error" role="alert">
              {error('wallet', 'currency')}
            </p>
          )}
        </div>

        <div className="field-row">
          <div className="field">
            <label className="label" htmlFor="debt-date">
              {t('debt.date')}
            </label>
            <input
              id="debt-date"
              className="input"
              type="datetime-local"
              value={form.localDateTime}
              aria-invalid={problem === 'date' || undefined}
              onChange={(e) => set({ localDateTime: e.target.value })}
            />
            <HijriHint value={form.localDateTime} />
          </div>
          <div className="field">
            <label className="label" htmlFor="debt-due">
              {t('debt.dueDate')}
            </label>
            <input
              id="debt-due"
              className="input"
              type="date"
              value={form.dueDate}
              aria-invalid={problem === 'dueDate' || undefined}
              onChange={(e) => set({ dueDate: e.target.value })}
            />
            <HijriHint value={form.dueDate} />
          </div>
        </div>
        {form.dueDate === '' && !editor.hasSchedule ? (
          form.reminderDaysBefore !== null && <p className="hint">{t('reminder.needsDue')}</p>
        ) : (
          <ReminderField
            id="debt-reminder"
            value={form.reminderDaysBefore}
            onChange={(days) => set({ reminderDaysBefore: days })}
          />
        )}
        {editor.hasSchedule && (
          <label className="check field">
            <input
              type="checkbox"
              checked={form.overdueReminder === true}
              onChange={(e) => set({ overdueReminder: e.target.checked })}
            />
            <span>{t('debt.overdueReminder')}</span>
          </label>
        )}

        <div className="field">
          <label className="label" htmlFor="debt-note">
            {t('debt.note')}
          </label>
          <textarea
            id="debt-note"
            className="input textarea"
            rows={2}
            value={form.note}
            aria-invalid={problem === 'note' || undefined}
            onChange={(e) => set({ note: e.target.value })}
          />
        </div>

        {cancelled && <ActionCancelled />}
        {problem !== null &&
          !['counterparty', 'amount', 'belowSettled', 'wallet', 'currency'].includes(problem) && (
            <p className="field-error" role="alert">
              {t(debtMessageOf(problem))}
            </p>
          )}
        <div className="actions">
          <button type="submit" className="button-primary" disabled={busy}>
            {t('debt.save')}
          </button>
        </div>
      </form>
    </section>
  );
}

/** S15 payment: states what it will do before it is posted (DECISIONS.md, 2026-11-03). */
export function PaymentScreen() {
  const id = useScreenParams('debtPay').id;
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const instance = useFormInstance();
  const editor = useQuery({
    queryKey: ['debts', 'payment', id, instance],
    queryFn: async () => {
      const found = await paymentEditor(deps, active, id ?? '');
      if (!found) throw new DebtError('nothingOwed', `debt ${id} takes no payment`);
      return found;
    },
    enabled: id !== undefined,
    staleTime: Infinity,
    gcTime: 0,
  });
  if (id === undefined) return <DebtNotFound />;
  if (editor.isPending) return <p role="status">{t('common.loading')}</p>;
  if (editor.isError) {
    return (
      <section className="screen" data-screen-id="S15">
        <h1 className="screen-title">{t('payment.title')}</h1>
        <ScreenError message={t('debt.error.nothingOwed')} onRetry={() => void editor.refetch()} />
      </section>
    );
  }
  return <PaymentFormView editor={editor.data} />;
}

function PaymentFormView({ editor: loaded }: { editor: PaymentEditor }) {
  const editor = usePinned(loaded, [
    'settlementId',
    'movementId',
    'interestTransactionId',
    'excessDebtId',
    'excessMovementId',
  ]);
  const toast = useToast();
  const { deps, active } = useServices();
  const { t, language } = useLanguage();
  const router = useRouter();
  const [form, setForm] = useState<PaymentForm>(editor.initial);
  const [problem, setProblem] = useState<DebtIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const [key] = useState(() => deps.ids.newId());
  const { debt } = editor;
  const { save, cancelled } = useBoundSave(debt.id, setBusy);
  useFocusFirstInvalid(problem, busy);
  const set = (changes: Partial<PaymentForm>) => setForm((f) => ({ ...f, ...changes }));
  const text = (amountMinor: number) =>
    formatAmount({ currency: debt.currency, amountMinor }, language).text;
  const preview = paymentPreview(editor, form);
  const ready = preview.amountMinor !== null && preview.walletName !== '';
  const fieldError = (...issues: DebtIssue[]) =>
    problem !== null && issues.includes(problem) ? (
      <p className="field-error" role="alert">
        {t(debtMessageOf(problem))}
      </p>
    ) : null;

  return (
    <section className="screen" data-screen-id="S15" aria-labelledby="screen-title">
      <h1 id="screen-title" className="screen-title">
        {t('payment.title')}
      </h1>
      <p className="hint" data-testid="payment-owed">
        {editor.counterparty} · {t('payment.owed', { amount: text(editor.outstandingMinor) })}
      </p>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          setProblem(null);
          save(
            () => recordPayment(deps, active, editor, form, key),
            () => {
              toast.saved();
              router.replace(debtHref(debt.id));
            },
            (err) => setProblem(debtIssueOf(err)),
          );
        }}
      >
        <div className="field">
          <label className="label" htmlFor="payment-wallet">
            {t('payment.wallet')}
          </label>
          <select
            id="payment-wallet"
            className="input"
            value={form.walletId}
            aria-invalid={problem === 'wallet' || undefined}
            onChange={(e) => set({ walletId: e.target.value })}
          >
            <option value="">—</option>
            {editor.wallets.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
          {fieldError('wallet', 'currency')}
        </div>
        <div className="field">
          <label className="label" htmlFor="payment-amount">
            {t('payment.amount')}
          </label>
          <input
            id="payment-amount"
            className="input"
            dir="ltr"
            inputMode="decimal"
            value={form.amount}
            aria-invalid={problem === 'amount' || problem === 'overpayment' || undefined}
            onChange={(e) => set({ amount: e.target.value })}
          />
          {fieldError('amount', 'overpayment')}
        </div>
        {preview.excessMinor > 0 && (
          <div className="field card notice" data-testid="payment-excess">
            <p>{t('payment.excess', { amount: text(preview.excessMinor) })}</p>
            <label className="check">
              <input
                type="checkbox"
                checked={form.excessAsNewDebt}
                onChange={(e) => set({ excessAsNewDebt: e.target.checked })}
              />
              <span>
                {t(`payment.excess.${debt.direction}`, {
                  amount: text(preview.excessMinor),
                  name: editor.counterparty,
                })}
              </span>
            </label>
          </div>
        )}
        {/* ADR-048 (A1): the part paying charges on money lent, prefilled; income when paid. */}
        {editor.unpaidChargesMinor > 0 && (
          <div className="field-row" data-testid="payment-charges">
            <div className="field">
              <label className="label" htmlFor="payment-charges">
                {t('payment.charges')}
              </label>
              <input
                id="payment-charges"
                className="input"
                dir="ltr"
                inputMode="decimal"
                value={form.charge}
                aria-invalid={
                  problem === 'charge' ||
                  problem === 'chargeOverpayment' ||
                  problem === 'lentChargesUnpaid' ||
                  undefined
                }
                aria-describedby="payment-charges-hint"
                onChange={(e) => set({ charge: e.target.value })}
              />
              <p className="hint" id="payment-charges-hint">
                {t('payment.chargesHint', { amount: text(editor.unpaidChargesMinor) })}
              </p>
              {fieldError('charge', 'chargeOverpayment', 'lentChargesUnpaid')}
            </div>
            {form.charge.trim() !== '' && (
              <div className="field">
                <label className="label" htmlFor="payment-charge-category">
                  {t('payment.chargeCategory')}
                </label>
                <select
                  id="payment-charge-category"
                  className="input"
                  value={form.chargeCategoryId}
                  aria-invalid={problem === 'chargeCategory' || undefined}
                  onChange={(e) => set({ chargeCategoryId: e.target.value })}
                >
                  <option value="">—</option>
                  {editor.interestCategories.map((o) => (
                    <option key={o.category.id} value={o.category.id}>
                      {o.fullName}
                    </option>
                  ))}
                </select>
                {fieldError('chargeCategory')}
              </div>
            )}
          </div>
        )}
        <div className="field-row">
          <div className="field">
            <label className="label" htmlFor="payment-interest">
              {t('payment.interest')}
            </label>
            <input
              id="payment-interest"
              className="input"
              dir="ltr"
              inputMode="decimal"
              value={form.interest}
              aria-invalid={problem === 'interest' || undefined}
              aria-describedby="payment-interest-hint"
              onChange={(e) => set({ interest: e.target.value })}
            />
            <p className="hint" id="payment-interest-hint">
              {t(`payment.interestHint.${debt.direction}`)}
            </p>
            {fieldError('interest')}
          </div>
          {form.interest.trim() !== '' && (
            <div className="field">
              <label className="label" htmlFor="payment-interest-category">
                {t('payment.interestCategory')}
              </label>
              <select
                id="payment-interest-category"
                className="input"
                value={form.interestCategoryId}
                aria-invalid={problem === 'interestCategory' || undefined}
                onChange={(e) => set({ interestCategoryId: e.target.value })}
              >
                <option value="">—</option>
                {editor.interestCategories.map((o) => (
                  <option key={o.category.id} value={o.category.id}>
                    {o.fullName}
                  </option>
                ))}
              </select>
              {fieldError('interestCategory')}
            </div>
          )}
        </div>
        <div className="field">
          <label className="label" htmlFor="payment-date">
            {t('payment.date')}
          </label>
          <input
            id="payment-date"
            className="input"
            type="datetime-local"
            value={form.localDateTime}
            aria-invalid={problem === 'date' || undefined}
            onChange={(e) => set({ localDateTime: e.target.value })}
          />
          <HijriHint value={form.localDateTime} />
          {fieldError('date')}
        </div>
        <div className="field">
          <label className="label" htmlFor="payment-note">
            {t('payment.note')}
          </label>
          <textarea
            id="payment-note"
            className="input textarea"
            rows={2}
            value={form.note}
            onChange={(e) => set({ note: e.target.value })}
          />
        </div>

        {ready && (
          <div className="card" role="status" data-testid="payment-preview">
            <p>
              {t(`payment.preview.${debt.direction}`, {
                amount: text(preview.amountMinor ?? 0),
                name: editor.counterparty,
                wallet: preview.walletName,
                remaining: text(preview.remainingMinor),
              })}
            </p>
            {preview.interestMinor > 0 && (
              <p>
                {t(`payment.preview.interest.${debt.direction}`, {
                  amount: text(preview.interestMinor),
                })}
              </p>
            )}
            {preview.chargeMinor > 0 && (
              <p>{t('payment.preview.charges', { amount: text(preview.chargeMinor) })}</p>
            )}
          </div>
        )}

        {cancelled && <ActionCancelled />}
        {problem !== null &&
          ![
            'wallet',
            'currency',
            'amount',
            'overpayment',
            'interest',
            'interestCategory',
            'date',
            'charge',
            'chargeOverpayment',
            'lentChargesUnpaid',
            'chargeCategory',
          ].includes(problem) && (
            <p className="field-error" role="alert">
              {t(debtMessageOf(problem))}
            </p>
          )}
        <div className="actions">
          <button type="submit" className="button-primary" disabled={busy}>
            {t('payment.save')}
          </button>
        </div>
      </form>
    </section>
  );
}
