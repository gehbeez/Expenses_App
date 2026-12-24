'use client';

// EP-041 (ADR-032 as amended; Batch 11 D10, D12, O2): S07's bank and credit fields, the credit
// panel and the wallet's cards. Cards are labels only: nothing here posts or holds a balance.
import {
  archiveCard,
  CardError,
  cardFormOf,
  creditPanel,
  restoreCard,
  saveCardForm,
  walletCards,
  walletCardKind,
  type CardForm,
  type CardProblem,
  type CreditPanel,
  type WalletDetailsForm,
  type WalletProblem,
} from '@expense-planner/application';
import { CardNetworkSchema, type PaymentCard, type Wallet } from '@expense-planner/contracts';
import { cardLabel, formatLocalDate, type MessageKey } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { useServices } from '../app-state/AppProvider.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { useToast } from '../components/Toast.tsx';
import { useFocusFirstInvalid } from '../components/useFocusFirstInvalid.ts';
import { historyHref } from '../history/HistoryScreen.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDates } from '../language/useDates.ts';
import { runBound, useRecordAction } from '../navigation/recordIdentity.tsx';
import { screenHref } from '../navigation/screenParams.ts';
import { ReminderField } from '../reminders/ReminderField.tsx';

const DETAIL_ERRORS: Partial<Record<WalletProblem, MessageKey>> = {
  bankName: 'card.error.fullNumber',
  accountLast4: 'card.error.last4',
  creditLimit: 'credit.error.limit',
  statementDay: 'credit.error.statementDay',
  paymentDueDay: 'credit.error.day',
  details: 'card.error.fullNumber',
};

/** The bank and credit fields of the S07 edit form, for the wallet type chosen there. */
export function WalletDetailsFields({
  type,
  currency,
  value,
  onChange,
  problem,
}: {
  type: string;
  currency: string;
  value: WalletDetailsForm;
  onChange: (next: WalletDetailsForm) => void;
  problem: WalletProblem | 'generic' | null;
}) {
  const { t } = useLanguage();
  if (type !== 'bank' && type !== 'credit') return null;
  const set = (patch: Partial<WalletDetailsForm>) => onChange({ ...value, ...patch });
  const error = (field: WalletProblem) =>
    problem === field && DETAIL_ERRORS[field] ? (
      <p className="field-error" id={`${field}-error`} role="alert">
        {t(DETAIL_ERRORS[field])}
      </p>
    ) : null;
  const text = (
    field: 'bankName' | 'accountLast4' | 'creditLimit' | 'statementDay' | 'paymentDueDay',
    label: MessageKey,
    options: { inputMode?: 'numeric' | 'decimal'; hint?: MessageKey; ltr?: boolean } = {},
  ) => (
    <div className="field">
      <label className="label" htmlFor={`wallet-${field}`}>
        {t(label)}
      </label>
      <input
        id={`wallet-${field}`}
        className="input"
        value={value[field]}
        autoComplete="off"
        {...(options.inputMode ? { inputMode: options.inputMode } : {})}
        {...(options.ltr ? { dir: 'ltr' } : {})}
        aria-invalid={problem === field}
        aria-describedby={
          [options.hint ? `wallet-${field}-hint` : '', problem === field ? `${field}-error` : '']
            .filter(Boolean)
            .join(' ') || undefined
        }
        onChange={(e) => set({ [field]: e.target.value })}
      />
      {options.hint && (
        <p className="hint" id={`wallet-${field}-hint`}>
          {t(options.hint)}
        </p>
      )}
      {error(field)}
    </div>
  );
  return (
    <fieldset className="field" data-testid="wallet-details-fields">
      <legend className="label">{t('wallet.details.title')}</legend>
      <p className="hint">{t('card.neverFull')}</p>
      {text('bankName', 'wallet.details.bankName')}
      {text('accountLast4', 'wallet.details.accountLast4', {
        inputMode: 'numeric',
        hint: 'card.last4.hint',
        ltr: true,
      })}
      {type === 'credit' && (
        <>
          {text('creditLimit', 'credit.limit', { inputMode: 'decimal', ltr: true })}
          <p className="hint">{t('credit.limit.hint', { currency })}</p>
          {text('statementDay', 'credit.statementDay', {
            inputMode: 'numeric',
            hint: 'credit.day.hint',
            ltr: true,
          })}
          {text('paymentDueDay', 'credit.dueDay', { inputMode: 'numeric', ltr: true })}
          {value.statementDay.trim() !== '' && (
            <ReminderField
              id="wallet-due-reminder"
              value={value.dueReminderDaysBefore}
              onChange={(days) => set({ dueReminderDaysBefore: days })}
            />
          )}
        </>
      )}
    </fieldset>
  );
}

/** S07's credit panel (D12, O2): five figures under their own labels, worked out from entries. */
export function CreditPanelCard({ walletId, active: open }: { walletId: string; active: boolean }) {
  const { deps, active } = useServices();
  const { language, t } = useLanguage();
  const dates = useDates();
  const panel = useQuery({
    queryKey: ['wallets', 'credit', walletId],
    queryFn: () => creditPanel(deps, active, walletId),
  });
  if (!panel.data) return null;
  const view: CreditPanel = panel.data;
  const { figures, cycle, current } = view;
  const money = (amountMinor: number) => ({ currency: view.wallet.currency, amountMinor });
  const date = (d: string) => formatLocalDate(d, language, dates);
  return (
    <section
      className="card credit-panel"
      aria-labelledby="credit-title"
      data-testid="credit-panel"
    >
      <h2 id="credit-title" className="card-title">
        {t('credit.title')}
      </h2>
      <dl className="facts">
        {figures.limitMinor !== null && (
          <div className="fact">
            <dt>{t('credit.limit')}</dt>
            <dd data-testid="credit-limit">
              <AmountText money={money(figures.limitMinor)} />
            </dd>
          </div>
        )}
        <div className="fact">
          <dt>{t('credit.outstanding')}</dt>
          <dd data-testid="credit-outstanding">
            <AmountText money={money(figures.outstandingMinor)} />
          </dd>
        </div>
        {figures.availableMinor !== null && (
          <div className="fact">
            <dt>{t('credit.available')}</dt>
            <dd data-testid="credit-available">
              <AmountText money={money(figures.availableMinor)} />
            </dd>
          </div>
        )}
        {figures.overLimitMinor !== null && (
          <div className="fact">
            <dt>{t('credit.overLimit')}</dt>
            <dd data-testid="credit-over-limit">
              <AmountText money={money(figures.overLimitMinor)} />
            </dd>
          </div>
        )}
        {cycle && (
          <>
            <div className="fact">
              <dt>{t('credit.statementBalance', { date: date(cycle.lastStatement) })}</dt>
              <dd data-testid="credit-statement">
                {figures.statementInCredit ? (
                  t('credit.inCredit')
                ) : (
                  <AmountText money={money(figures.statementBalanceMinor)} />
                )}
              </dd>
            </div>
            <div className="fact">
              <dt>{t('credit.leftToPay')}</dt>
              <dd data-testid="credit-left-to-pay">
                {figures.leftToPayMinor === 0 ? (
                  t('credit.paid')
                ) : (
                  <>
                    <AmountText money={money(figures.leftToPayMinor)} />{' '}
                    <span className="hint">{t('credit.due', { date: date(cycle.dueDate) })}</span>
                  </>
                )}
              </dd>
            </div>
          </>
        )}
      </dl>
      {cycle && <p className="hint">{t('credit.workedOut')}</p>}
      {!cycle && <p className="hint">{t('credit.noCycle')}</p>}
      {open && (
        // F-05.06: paying the card is a transfer into it (no expense); S04 opens prefilled and
        // nothing is saved until the user saves.
        <div className="actions">
          <Link
            className="button-secondary link-button"
            data-testid="credit-pay"
            href={screenHref('add', {
              type: 'transfer',
              to: walletId,
              amount:
                cycle && figures.leftToPayMinor > 0 ? String(figures.leftToPayMinor) : undefined,
            })}
          >
            {t('credit.pay')}
          </Link>
        </div>
      )}
      {current && cycle && (
        <>
          <h3 className="label">
            {t('credit.thisCycle', {
              from: date(current.from),
              next: date(cycle.nextStatement),
            })}
          </h3>
          <ul className="link-list" data-testid="credit-cycle">
            <li>
              <Link href={historyHref(current.totals.spent.filter)}>
                {t('credit.cycle.spent')}:{' '}
                <AmountText money={money(current.totals.spent.amountMinor)} />
              </Link>
            </li>
            <li>
              <Link href={historyHref(current.totals.payments.filter)}>
                {t('credit.cycle.payments')}:{' '}
                <AmountText money={money(current.totals.payments.amountMinor)} />
              </Link>
            </li>
            <li>
              <Link href={historyHref(current.totals.refunds.filter)}>
                {t('credit.cycle.refunds')}:{' '}
                <AmountText money={money(current.totals.refunds.amountMinor)} />
              </Link>
            </li>
          </ul>
          <p className="hint">{t('credit.cycle.hint')}</p>
        </>
      )}
    </section>
  );
}

const CARD_ERRORS: Partial<Record<CardProblem | 'generic', MessageKey>> = {
  nickname: 'card.error.nickname',
  last4: 'card.error.last4',
  expiry: 'card.error.expiry',
  conflict: 'wallet.error.conflict',
  notFound: 'wallet.error.notFound',
  upgradeRequired: 'error.upgradeRequired',
  kind: 'card.error.kind',
  generic: 'error.generic',
};

const problemOfCard = (error: unknown): CardProblem | 'generic' =>
  error instanceof CardError ? error.problem : 'generic';

/** S07's cards (D10): several per wallet, archived ones kept and marked. */
export function WalletCardsSection({ wallet }: { wallet: Wallet }) {
  const { deps, active } = useServices();
  const { t, language } = useLanguage();
  const toast = useToast();
  const action = useRecordAction(wallet.id);
  const cards = useQuery({
    queryKey: ['cards', 'wallet', wallet.id],
    queryFn: () => walletCards(deps, active, wallet.id),
  });
  const [editing, setEditing] = useState<PaymentCard | 'new' | null>(null);
  const [form, setForm] = useState<CardForm>(() => cardFormOf(null));
  const [problem, setProblem] = useState<CardProblem | 'generic' | null>(null);
  const [busy, setBusy] = useState(false);
  // A new card keeps the id its form opened with, so a retry saves the same card (EP-109).
  const [newId, setNewId] = useState('');
  useFocusFirstInvalid(problem, busy);
  if (walletCardKind(wallet) === null) return null;

  const openForm = (card: PaymentCard | 'new') => {
    setEditing(card);
    if (card === 'new') setNewId(deps.ids.newId());
    setForm(cardFormOf(card === 'new' ? null : card));
    setProblem(null);
  };
  const run = (work: () => Promise<unknown>, after?: () => void) => {
    setProblem(null);
    runBound(action, action.bind(), wallet.id, work, {
      busy: setBusy,
      done: () => after?.(),
      failed: (error) => setProblem(problemOfCard(error)),
      cancelled: () => setEditing(null),
    });
  };
  const list = cards.data ?? [];
  return (
    <section className="card" aria-labelledby="cards-title" data-testid="wallet-cards">
      <h2 id="cards-title" className="card-title">
        {t('card.title')}
      </h2>
      {list.length === 0 && <p className="hint">{t('card.none')}</p>}
      <ul className="plain-list">
        {list.map(({ card, expired }) => (
          <li key={card.id} className="card-row" data-testid="card-row">
            <span>
              {cardLabel(card, language)}
              {card.expiryMonth !== null && card.expiryYear !== null && (
                <span className="hint">
                  {' '}
                  {t(expired ? 'card.expiredOn' : 'card.expires', {
                    date: `${String(card.expiryMonth).padStart(2, '0')}/${String(card.expiryYear)}`,
                  })}
                </span>
              )}
              {card.archivedAt !== null && <span className="badge"> {t('card.archived')}</span>}
            </span>
            <span className="actions actions-start">
              {card.archivedAt === null ? (
                <>
                  <button
                    type="button"
                    className="button-secondary button-compact"
                    disabled={busy}
                    aria-label={`${t('card.edit')}: ${card.nickname}`}
                    onClick={() => openForm(card)}
                  >
                    {t('card.edit')}
                  </button>
                  <button
                    type="button"
                    className="button-secondary button-compact"
                    disabled={busy}
                    aria-label={`${t('card.archive')}: ${card.nickname}`}
                    onClick={() => run(() => archiveCard(deps, active, card))}
                  >
                    {t('card.archive')}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="button-secondary button-compact"
                  disabled={busy}
                  aria-label={`${t('card.restore')}: ${card.nickname}`}
                  onClick={() => run(() => restoreCard(deps, active, card))}
                >
                  {t('card.restore')}
                </button>
              )}
            </span>
          </li>
        ))}
      </ul>
      {editing === null && wallet.archivedAt === null && (
        <button
          type="button"
          className="button-secondary button-compact"
          onClick={() => openForm('new')}
        >
          {t('card.add')}
        </button>
      )}
      {editing !== null && (
        <form
          className="card-form"
          aria-label={t(editing === 'new' ? 'card.add' : 'card.edit')}
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            const existing = editing === 'new' ? null : editing;
            run(
              () => saveCardForm(deps, active, existing?.id ?? newId, existing, wallet, form),
              () => {
                setEditing(null);
                toast.saved();
              },
            );
          }}
        >
          <p className="hint">{t('card.neverFull')}</p>
          <div className="field">
            <label className="label" htmlFor="card-nickname">
              {t('card.nickname')}
            </label>
            <input
              id="card-nickname"
              className="input"
              value={form.nickname}
              autoComplete="off"
              aria-invalid={problem === 'nickname'}
              onChange={(e) => setForm({ ...form, nickname: e.target.value })}
            />
          </div>
          <div className="field">
            <label className="label" htmlFor="card-network">
              {t('card.network')}
            </label>
            <select
              id="card-network"
              className="input"
              value={form.network}
              onChange={(e) =>
                setForm({ ...form, network: CardNetworkSchema.parse(e.target.value) })
              }
            >
              {CardNetworkSchema.options.map((n) => (
                <option key={n} value={n}>
                  {t(`card.network.${n}` as MessageKey)}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label className="label" htmlFor="card-last4">
              {t('card.last4')}
            </label>
            <input
              id="card-last4"
              className="input"
              dir="ltr"
              inputMode="numeric"
              autoComplete="off"
              maxLength={4}
              value={form.last4}
              aria-invalid={problem === 'last4'}
              aria-describedby="card-last4-hint"
              onChange={(e) => setForm({ ...form, last4: e.target.value })}
            />
            <p className="hint" id="card-last4-hint">
              {t('card.last4.hint')}
            </p>
          </div>
          <fieldset className="field">
            <legend className="label">{t('card.expiry')}</legend>
            <div className="field-row">
              <div className="field">
                <label className="label" htmlFor="card-month">
                  {t('card.expiry.month')}
                </label>
                <input
                  id="card-month"
                  className="input"
                  dir="ltr"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={2}
                  value={form.expiryMonth}
                  aria-invalid={problem === 'expiry'}
                  onChange={(e) => setForm({ ...form, expiryMonth: e.target.value })}
                />
              </div>
              <div className="field">
                <label className="label" htmlFor="card-year">
                  {t('card.expiry.year')}
                </label>
                <input
                  id="card-year"
                  className="input"
                  dir="ltr"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={4}
                  value={form.expiryYear}
                  aria-invalid={problem === 'expiry'}
                  onChange={(e) => setForm({ ...form, expiryYear: e.target.value })}
                />
              </div>
            </div>
          </fieldset>
          {problem && (
            <p className="field-error" role="alert">
              {t(CARD_ERRORS[problem] ?? 'error.generic')}
            </p>
          )}
          <div className="actions">
            <button type="button" className="button-secondary" onClick={() => setEditing(null)}>
              {t('common.cancel')}
            </button>
            <button type="submit" className="button-primary" disabled={busy}>
              {t('common.save')}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
