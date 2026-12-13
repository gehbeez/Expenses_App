'use client';

// ADR-048 (Batch 10 PR B, EP-104 and EP-105) on S15: partial forgiveness in both directions,
// charges on money lent, and the refunds of the purchase taken off what is owed. Each action is
// bound to this debt when its panel opens (ADR-047); the rules live in the application.
import { instantOf, localDateTimeOf } from '@expense-planner/domain';
import {
  CHARGE_KINDS,
  addLentCharge,
  cancelDebtForgiveness,
  correctLentCharge,
  debtIssueOf,
  forgiveDebt,
  parseDebtAmount,
  voidLentCharge,
  waiveLentCharge,
  type DebtDetail,
  type DebtIssue,
} from '@expense-planner/application';
import type { DebtChargeKind } from '@expense-planner/contracts';
import { formatAmount, formatLocalDate, type ActionBinding } from '@expense-planner/ui';
import Link from 'next/link';
import { useState } from 'react';
import { useServices } from '../app-state/AppProvider.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDates } from '../language/useDates.ts';
import { ActionCancelled, runBound, useRecordAction } from '../navigation/recordIdentity.tsx';
import { detailHref } from '../transactions/parts.ts';
import { chargeReturnHref, debtMessageOf } from './parts.ts';

type Panel =
  | { kind: 'forgive' }
  | { kind: 'lentCharge' }
  | { kind: 'cancelForgiveness'; id: string; amountMinor: number }
  | { kind: 'correctCharge'; chargeId: string; paidMinor: number; occurredAt: string }
  | { kind: 'waiveCharge'; chargeId: string; unpaidMinor: number }
  | { kind: 'cancelCharge'; chargeId: string; unpaidMinor: number };

/** S15: forgiveness, charges on money lent and returns off what is owed, with their actions. */
export function DebtAdjustments({ detail }: { detail: DebtDetail }) {
  const { deps, active } = useServices();
  const { t, language } = useLanguage();
  const dates = useDates();
  const { debt } = detail.summary;
  const tz = active.profile.timeZone;
  const money = (amountMinor: number) =>
    formatAmount({ currency: debt.currency, amountMinor }, language).text;
  const date = (d: string) => formatLocalDate(d, language, dates);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [kind, setKind] = useState<DebtChargeKind>('latePayment');
  const [prefilled, setPrefilled] = useState('');
  const [localDateTime, setLocalDateTime] = useState('');
  const [problem, setProblem] = useState<DebtIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const [key, setKey] = useState(() => deps.ids.newId());
  const action = useRecordAction(debt.id);
  const [bound, setBound] = useState<ActionBinding | null>(null);
  const [cancelled, setCancelled] = useState(false);
  const openPanel = (next: Panel) => {
    const now = localDateTimeOf(new Date().toISOString(), tz);
    setPanel(next);
    setAmount('');
    setReason('');
    setKind('latePayment');
    setPrefilled(now);
    setLocalDateTime(now);
    setProblem(null);
    setKey(deps.ids.newId());
    setBound(action.bind());
    setCancelled(false);
  };
  const run = (work: () => Promise<unknown>) => {
    setProblem(null);
    setCancelled(false);
    runBound(action, bound, debt.id, work, {
      busy: setBusy,
      done: () => setPanel(null),
      failed: (err) => {
        setProblem(debtIssueOf(err));
        // A confirmation closes; a form stays open with its message.
        setPanel((p) => (p !== null && p.kind.startsWith('cancel') ? null : p));
      },
      cancelled: () => {
        setPanel(null);
        setCancelled(true);
      },
    });
  };
  /** The date typed, or the time of saving when the prefilled date was left as it was. */
  const when = (): { occurredAt: string } | null => {
    if (localDateTime === prefilled) return { occurredAt: new Date().toISOString() };
    try {
      return { occurredAt: instantOf(localDateTime, tz) };
    } catch {
      return null;
    }
  };
  const amountOrProblem = (): number | null => {
    const minor = parseDebtAmount(debt, amount);
    if (minor === null) setProblem('amount');
    return minor;
  };

  const open = debt.status === 'posted' && debt.writeOff === null;
  const unpaidCharges = detail.lentCharges.reduce((sum, c) => sum + c.unpaidMinor, 0);
  const forgiveness = detail.forgiveness;
  const returns = detail.refundsOffDebt;

  return (
    <>
      {cancelled && <ActionCancelled />}
      {open && (detail.canForgive || detail.canAddLentCharge) && (
        <div className="actions actions-start" data-testid="debt-adjust-actions">
          {detail.canForgive && (
            <button
              type="button"
              className="button-secondary"
              onClick={() => openPanel({ kind: 'forgive' })}
            >
              {t('forgive.action')}
            </button>
          )}
          {detail.canAddLentCharge && (
            <button
              type="button"
              className="button-secondary"
              onClick={() => openPanel({ kind: 'lentCharge' })}
            >
              {t('lent.add')}
            </button>
          )}
        </div>
      )}

      {(panel?.kind === 'forgive' || panel?.kind === 'lentCharge') && (
        <div
          className="card"
          role="dialog"
          aria-labelledby="adjust-title"
          data-testid={panel.kind === 'forgive' ? 'forgive-panel' : 'lent-charge-panel'}
        >
          <h2 className="card-title" id="adjust-title">
            {panel.kind === 'forgive' ? t('forgive.title') : t('lent.add')}
          </h2>
          <p className="hint">
            {panel.kind === 'forgive'
              ? t(`forgive.hint.${debt.direction}`, { name: detail.summary.counterparty })
              : t('lent.hint', { name: detail.summary.counterparty })}
          </p>
          {panel.kind === 'forgive' && (
            <p className="hint" data-testid="forgive-owed">
              {t('forgive.owedNow', {
                amount: money(detail.summary.outstandingMinor - unpaidCharges),
              })}
            </p>
          )}
          <div className="field-row">
            {panel.kind === 'lentCharge' && (
              <div className="field">
                <label className="label" htmlFor="adjust-kind">
                  {t('lent.kind')}
                </label>
                <select
                  id="adjust-kind"
                  className="input"
                  value={kind}
                  onChange={(e) => setKind(e.target.value as DebtChargeKind)}
                >
                  {CHARGE_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {t(`inst.chargeKind.${k}`)}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="field">
              <label className="label" htmlFor="adjust-amount">
                {panel.kind === 'forgive' ? t('forgive.amount') : t('lent.amount')}
              </label>
              <input
                id="adjust-amount"
                className="input"
                dir="ltr"
                inputMode="decimal"
                value={amount}
                autoFocus
                aria-invalid={problem === 'amount' || problem === 'forgiveTooLarge' || undefined}
                onChange={(e) => setAmount(e.target.value)}
              />
            </div>
          </div>
          <div className="field-row">
            <div className="field">
              <label className="label" htmlFor="adjust-reason">
                {panel.kind === 'forgive' ? t('forgive.reason') : t('lent.note')}
              </label>
              <input
                id="adjust-reason"
                className="input"
                value={reason}
                maxLength={200}
                onChange={(e) => setReason(e.target.value)}
              />
            </div>
            <div className="field">
              <label className="label" htmlFor="adjust-date">
                {panel.kind === 'forgive' ? t('forgive.date') : t('lent.date')}
              </label>
              <input
                id="adjust-date"
                className="input"
                type="datetime-local"
                value={localDateTime}
                aria-invalid={problem === 'date' || problem === 'beforeDebt' || undefined}
                onChange={(e) => setLocalDateTime(e.target.value)}
              />
            </div>
          </div>
          {problem !== null && (
            <p className="field-error" role="alert">
              {t(debtMessageOf(problem))}
            </p>
          )}
          <div className="actions actions-start">
            <button
              type="button"
              className="button-primary"
              disabled={busy}
              onClick={() => {
                const minor = amountOrProblem();
                if (minor === null) return;
                const at = when();
                if (at === null) {
                  setProblem('date');
                  return;
                }
                const text = reason.trim() === '' ? null : reason.trim();
                if (panel.kind === 'forgive') {
                  run(() => forgiveDebt(deps, active, debt, minor, text, at, key));
                } else {
                  run(() =>
                    addLentCharge(
                      deps,
                      active,
                      debt,
                      { kind, amountMinor: minor, note: text },
                      at,
                      key,
                    ),
                  );
                }
              }}
            >
              {panel.kind === 'forgive' ? t('forgive.save') : t('lent.save')}
            </button>
            <button type="button" className="button-secondary" onClick={() => setPanel(null)}>
              {t('common.cancel')}
            </button>
          </div>
        </div>
      )}

      {detail.lentCharges.length > 0 && (
        <div className="card" data-testid="lent-charges">
          <h2 className="card-title">{t('lent.title')}</h2>
          <ul className="history">
            {detail.lentCharges.map((state) => {
              const c = state.charge;
              const waived = c.waives.reduce((sum, w) => sum + w.amountMinor, 0);
              const returns = detail.chargeReturns.find((r) => r.chargeId === c.id);
              const returned = returns?.returnedMinor ?? 0;
              const returnable = returns?.returnableMinor ?? 0;
              const status =
                c.status === 'void'
                  ? 'cancelled'
                  : state.unpaidMinor === 0
                    ? 'paid'
                    : state.paidMinor > 0
                      ? 'partlyPaid'
                      : 'unpaid';
              return (
                <li
                  key={c.id}
                  className="history-item"
                  data-testid="lent-charge-row"
                  data-status={status}
                >
                  <span className="history-label">{t(`inst.chargeKind.${c.kind}`)}</span>
                  <span className="history-delta">{money(c.amountMinor)}</span>
                  <span className="hint">
                    {date(c.occurredLocalDate)} ·{' '}
                    <span className={status === 'cancelled' ? 'badge badge-voided' : 'badge'}>
                      {t(`lent.status.${status}`)}
                    </span>
                    {state.paidMinor > 0 &&
                      ` · ${t('lent.paidOf', {
                        paid: money(state.paidMinor),
                        amount: money(state.amountMinor),
                      })}`}
                    {waived > 0 && ` · ${t('lent.waived', { amount: money(waived) })}`}
                    {returned > 0 && ` · ${t('lent.returned', { amount: money(returned) })}`}
                    {c.note ? ` · ${c.note}` : ''}
                  </span>
                  {returnable > 0 && (
                    // ADR-049 (R11): a paid charge can be returned, also once the debt is closed.
                    <div className="actions actions-start">
                      <Link
                        className="button-secondary"
                        href={chargeReturnHref(debt.id, c.id)}
                        data-testid="charge-return-action"
                      >
                        {t('chargeReturn.action')}
                      </Link>
                    </div>
                  )}
                  {open && c.status === 'posted' && state.unpaidMinor > 0 && (
                    <div className="actions actions-start">
                      <button
                        type="button"
                        className="button-secondary"
                        onClick={() =>
                          openPanel({
                            kind: 'correctCharge',
                            chargeId: c.id,
                            paidMinor: state.paidMinor,
                            occurredAt: c.occurredAt,
                          })
                        }
                      >
                        {t('lent.correct')}
                      </button>
                      <button
                        type="button"
                        className="button-secondary"
                        onClick={() =>
                          openPanel({
                            kind: 'waiveCharge',
                            chargeId: c.id,
                            unpaidMinor: state.unpaidMinor,
                          })
                        }
                      >
                        {t('lent.waive')}
                      </button>
                      {state.paidMinor === 0 && (
                        <button
                          type="button"
                          className="button-secondary"
                          onClick={() =>
                            openPanel({
                              kind: 'cancelCharge',
                              chargeId: c.id,
                              unpaidMinor: state.unpaidMinor,
                            })
                          }
                        >
                          {t('lent.cancel')}
                        </button>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {(panel?.kind === 'correctCharge' || panel?.kind === 'waiveCharge') && (
        <div
          className="card"
          role="dialog"
          aria-labelledby="charge-dialog-title"
          data-testid="lent-charge-dialog"
        >
          <h2 className="card-title" id="charge-dialog-title">
            {panel.kind === 'correctCharge' ? t('lent.correct') : t('lent.waive')}
          </h2>
          <p className="hint">
            {panel.kind === 'correctCharge'
              ? t('lent.correctHint', { amount: money(panel.paidMinor) })
              : t('lent.waiveHint')}
          </p>
          <div className="field">
            <label className="label" htmlFor="charge-dialog-amount">
              {t('lent.amount')}
            </label>
            <input
              id="charge-dialog-amount"
              className="input"
              dir="ltr"
              inputMode="decimal"
              value={amount}
              autoFocus
              onChange={(e) => setAmount(e.target.value)}
            />
            {panel.kind === 'waiveCharge' && (
              <p className="hint">{t('lent.waiveLeft', { amount: money(panel.unpaidMinor) })}</p>
            )}
          </div>
          {problem !== null && (
            <p className="field-error" role="alert">
              {t(debtMessageOf(problem))}
            </p>
          )}
          <div className="actions actions-start">
            <button
              type="button"
              className="button-primary"
              disabled={busy}
              onClick={() => {
                const minor = amountOrProblem();
                if (minor === null) return;
                if (panel.kind === 'correctCharge') {
                  const { chargeId, occurredAt } = panel;
                  run(() =>
                    correctLentCharge(deps, active, debt, chargeId, minor, { occurredAt }, key),
                  );
                } else {
                  const { chargeId } = panel;
                  run(() =>
                    waiveLentCharge(
                      deps,
                      active,
                      debt,
                      chargeId,
                      minor,
                      { occurredAt: new Date().toISOString() },
                      key,
                    ),
                  );
                }
              }}
            >
              {t('common.save')}
            </button>
            <button type="button" className="button-secondary" onClick={() => setPanel(null)}>
              {t('common.cancel')}
            </button>
          </div>
        </div>
      )}
      {panel?.kind === 'cancelCharge' && (
        <ConfirmDialog
          message={t('lent.cancelConfirm', { amount: money(panel.unpaidMinor) })}
          confirmLabel={t('lent.cancel')}
          onCancel={() => setPanel(null)}
          onConfirm={() => {
            const { chargeId } = panel;
            run(() => voidLentCharge(deps, active, debt, chargeId, key));
          }}
        />
      )}

      {forgiveness.length > 0 && (
        <div className="card" data-testid="forgiveness">
          <h2 className="card-title">{t('forgive.history')}</h2>
          <ul className="history">
            {forgiveness.map((f) => (
              <li
                key={f.id}
                className="history-item"
                data-testid="forgiveness-row"
                data-cancelled={f.cancelledAt !== null || undefined}
              >
                <span className="history-label">{date(f.occurredLocalDate)}</span>
                <span className="history-delta">{money(f.amountMinor)}</span>
                <span className="hint">
                  {f.reason ?? ''}
                  {f.cancelledAt !== null && (
                    <>
                      {f.reason ? ' ' : ''}
                      <span className="badge badge-voided">{t('forgive.cancelled')}</span>
                    </>
                  )}
                </span>
                {debt.status === 'posted' && f.cancelledAt === null && (
                  <div className="actions actions-start">
                    <button
                      type="button"
                      className="button-secondary"
                      onClick={() =>
                        openPanel({
                          kind: 'cancelForgiveness',
                          id: f.id,
                          amountMinor: f.amountMinor,
                        })
                      }
                    >
                      {t('forgive.cancel')}
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {panel?.kind === 'cancelForgiveness' && (
        <ConfirmDialog
          message={t('forgive.cancelConfirm', { amount: money(panel.amountMinor) })}
          confirmLabel={t('forgive.cancel')}
          onCancel={() => setPanel(null)}
          onConfirm={() => {
            const { id } = panel;
            run(() => cancelDebtForgiveness(deps, active, debt, id, key));
          }}
        />
      )}
      {problem !== null && panel === null && (
        <p className="field-error" role="alert">
          {t(debtMessageOf(problem))}
        </p>
      )}

      {returns.length > 0 && (
        <div className="card" data-testid="returns-off-debt">
          <h2 className="card-title">{t('returns.history')}</h2>
          <ul className="history">
            {returns.map((r) => (
              <li
                key={r.refundId}
                className="history-item"
                data-testid="return-off-debt-row"
                data-voided={r.status === 'void' || undefined}
              >
                <Link
                  className="history-label"
                  href={detailHref({ type: 'refund', id: r.refundId })}
                >
                  {date(r.occurredLocalDate)}
                </Link>
                <span className="history-delta">{money(r.amountMinor)}</span>
                {r.status === 'void' && (
                  <span className="hint">
                    <span className="badge badge-voided">{t('tx.voided')}</span>
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {detail.incomeReturns.length > 0 && (
        <div className="card" data-testid="charge-returns">
          <h2 className="card-title">{t('chargeReturn.history')}</h2>
          <ul className="history">
            {detail.incomeReturns.map((r) => (
              <li
                key={r.id}
                className="history-item"
                data-testid="charge-return-row"
                data-voided={r.status === 'void' || undefined}
              >
                <Link className="history-label" href={detailHref({ type: 'refund', id: r.id })}>
                  {date(r.occurredLocalDate)}
                </Link>
                <span className="history-delta">{money(r.amountMinor)}</span>
                {(r.status === 'void' || r.note) && (
                  <span className="hint">
                    {r.status === 'void' && (
                      <span className="badge badge-voided">{t('tx.voided')}</span>
                    )}
                    {r.note && `${r.status === 'void' ? ' · ' : ''}${r.note}`}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
