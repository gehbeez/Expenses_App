'use client';

import {
  adjustWalletBalance,
  archiveWallet,
  correctWalletOpening,
  deleteWallet,
  previewDifference,
  unarchiveWallet,
  updateWallet,
  walletClassificationOf,
  walletClassificationOptions,
  walletDetailsFormOf,
  walletDetailsInputOf,
  walletDetailsOf,
  walletBalanceView,
  walletDetail,
  type WalletDetail,
} from '@expense-planner/application';
import {
  formatLocalDate,
  walletIconName,
  type ActionBinding,
  type IconName,
} from '@expense-planner/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { debtHref } from '../debts/parts.ts';
import { assetHref } from '../assets/parts.ts';
import { InvestmentWalletSection } from '../investments/InvestmentWalletSection.tsx';
import { holdingHref } from '../investments/parts.tsx';
import { useRouter } from 'next/navigation';
import { RecordNotFound } from '../navigation/RecordNotFound.tsx';
import { runBound, useRecordAction } from '../navigation/recordIdentity.tsx';
import { useScreenParams } from '../navigation/screenParams.ts';
import { useState } from 'react';
import { useServices } from '../app-state/AppProvider.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { PremiumBalanceCard, TransactionListItem } from '../components/premium.tsx';
import { detailHref, editorHref } from '../transactions/parts.ts';
import { ConflictBanner } from '../sync/ConflictReview.tsx';
import { useToast } from '../components/Toast.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDates } from '../language/useDates.ts';
import {
  AmountField,
  FIELD_MESSAGES,
  ProblemText,
  TypeSelect,
  problemOf,
  type Problem,
} from './parts.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { useFocusFirstInvalid } from '../components/useFocusFirstInvalid.ts';
import { CreditPanelCard, WalletCardsSection, WalletDetailsFields } from './WalletCredit.tsx';
import { NewerVersionNotice } from '../sync/NewerVersionNotice.tsx';

const BALANCE_LABELS = {
  balance: 'wallet.balance',
  amountOwed: 'wallet.amountOwed',
  creditBalance: 'wallet.creditBalance',
} as const;

type Panel = 'edit' | 'adjust' | 'opening' | 'delete' | null;

/** An icon per history row kind (D4); the row's label says what it is. */
function historyIcon(kind: string, deltaMinor: number): IconName {
  if (kind === 'posting') return deltaMinor >= 0 ? 'income' : 'expense';
  if (kind === 'opening') return 'wallet';
  if (kind === 'reconcile' || kind === 'openingCorrection') return 'edit';
  if (kind === 'reversal') return 'back';
  if (kind === 'refund' || kind === 'incomeReturn') return 'refund';
  if (kind.startsWith('debt')) return 'people';
  if (kind.startsWith('asset')) return 'house';
  if (kind.startsWith('holding')) return 'reports';
  return 'info';
}

/** S07 wallet detail (EP-009). Every change goes through a use case; nothing is edited in place. */
export function WalletDetailScreen() {
  const id = useScreenParams('walletDetail').id;
  const { active } = useServices();
  const { t } = useLanguage();
  const detail = useQuery({
    queryKey: ['wallets', 'detail', id],
    queryFn: () => walletDetail(active, id ?? ''),
    enabled: id !== undefined,
  });

  if (id === undefined || (detail.isError && problemOf(detail.error) === 'notFound')) {
    return (
      <RecordNotFound
        screenId="S07"
        title="screen.S07"
        message="wallet.error.notFound"
        list={{ href: '/wallets/', label: 'screen.S06' }}
      />
    );
  }
  if (detail.isPending) return <p role="status">{t('common.loading')}</p>;
  if (detail.isError) {
    return (
      <section className="screen" data-screen-id="S07">
        <h1 className="screen-title">{t('screen.S07')}</h1>
        <ScreenError
          message={t(FIELD_MESSAGES[problemOf(detail.error)] ?? 'error.generic')}
          onRetry={() => void detail.refetch()}
        />
      </section>
    );
  }
  return <WalletView detail={detail.data} refreshing={detail.isFetching} />;
}

function WalletView({ detail, refreshing }: { detail: WalletDetail; refreshing: boolean }) {
  const toast = useToast();
  const { deps, active } = useServices();
  const { language, t } = useLanguage();
  const dates = useDates();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { wallet, balanceMinor, openingMinor, history, inUse } = detail;
  const money = (amountMinor: number) => ({ currency: wallet.currency, amountMinor });
  const [panel, setPanel] = useState<Panel>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [busy, setBusy] = useState(false);
  useFocusFirstInvalid(problem, busy);
  const [name, setName] = useState(wallet.name);
  const [type, setType] = useState<string>(wallet.type);
  const [classification, setClassification] = useState(() => walletClassificationOf(wallet));
  // EP-041: bank details and credit terms, in their own record (option A).
  const storedDetails = useQuery({
    queryKey: ['wallets', 'details', wallet.id],
    queryFn: () => walletDetailsOf(active, wallet.id),
  });
  const [detailsForm, setDetailsForm] = useState(() => walletDetailsFormOf(null, wallet));
  const offered = walletClassificationOptions(type);
  const [amount, setAmount] = useState('');
  // New key each time a posting panel opens: one confirmation posts at most once.
  const [key, setKey] = useState(() => deps.ids.newId());
  const archived = wallet.archivedAt !== null;
  const view = walletBalanceView(wallet.type, balanceMinor);
  // Cached details can be out of date until a refresh ends, and their version with them.
  const locked = busy || refreshing;
  // A form saves against the version it was opened with, so a later change is a conflict.
  const [opened, setOpened] = useState(wallet);
  // EP-107 remediation: each panel's action is bound to this wallet when it opens, and checked
  // again before it runs; a mismatch cancels it and writes nothing.
  const action = useRecordAction(wallet.id);
  const [bound, setBound] = useState<ActionBinding | null>(null);
  const [cancelled, setCancelled] = useState(false);

  const open = (next: Panel) => {
    setPanel(next);
    setOpened(wallet);
    setBound(action.bind());
    setCancelled(false);
    setProblem(null);
    setAmount('');
    setName(wallet.name);
    setType(wallet.type);
    setClassification(walletClassificationOf(wallet));
    setDetailsForm(walletDetailsFormOf(storedDetails.data ?? null, wallet));
    setKey(deps.ids.newId());
  };

  /**
   * Runs an action bound to `binding` against the wallet `targetId`. What follows it (closing
   * the panel, the toast, a move) happens only while this screen still shows that wallet.
   */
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
        setPanel(null);
        after?.();
      },
      failed: (error) => setProblem(problemOf(error)),
      cancelled: () => {
        setPanel(null);
        setCancelled(true);
      },
    });
  };

  const base = panel === 'opening' ? openingMinor : balanceMinor;
  const difference = previewDifference(amount, wallet, base);

  return (
    <section className="screen screen-wide" data-screen-id="S07" aria-labelledby="screen-title">
      <h1 id="screen-title" className="screen-title">
        {wallet.name}
      </h1>
      <NewerVersionNotice id={wallet.id} />
      <p className="meta-line">
        {t(`walletType.${wallet.type}`)} · <bdi dir="ltr">{wallet.currency}</bdi>
      </p>
      {archived && <p className="hint">{t('wallet.archivedNote')}</p>}
      <ConflictBanner />
      {cancelled && (
        <p role="alert" className="card notice">
          {t('record.actionCancelled')}
        </p>
      )}

      <PremiumBalanceCard
        label={<span data-testid="balance-label">{t(BALANCE_LABELS[view.label])}</span>}
        money={money(view.amountMinor)}
        icon={walletIconName(wallet.type)}
        amountTestId="balance"
      >
        <dl className="balance-card-lines">
          <div>
            <dt>{t('wallet.opening')}</dt>
            <dd data-testid="opening">
              <AmountText money={money(openingMinor)} />
            </dd>
          </div>
        </dl>
        {view.warnNegative && (
          <p className="badge-warning balance-card-warning" role="note">
            {t('wallet.negativeWarning')}
          </p>
        )}
      </PremiumBalanceCard>

      {wallet.type === 'credit' && (
        <CreditPanelCard walletId={wallet.id} active={!archived && wallet.deletedAt === null} />
      )}
      {storedDetails.data && (storedDetails.data.bankName || storedDetails.data.accountLast4) && (
        <p className="meta-line" data-testid="wallet-bank">
          {[
            storedDetails.data.bankName,
            storedDetails.data.accountLast4 ? `••${storedDetails.data.accountLast4}` : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      )}

      {problem === 'conflict' && (
        <div role="alert" className="card notice">
          <p>{t('wallet.error.conflict')}</p>
          <button
            type="button"
            className="button-secondary"
            onClick={() => {
              setProblem(null);
              setPanel(null);
              void queryClient.invalidateQueries({ queryKey: ['wallets'] });
            }}
          >
            {t('startup.reloadAction')}
          </button>
        </div>
      )}

      {!archived && (
        <div className="actions actions-start wallet-actions">
          <Link
            className="button-primary button-compact link-button"
            href={editorHref({ action: 'create', walletId: wallet.id })}
          >
            {t('wallet.addTransaction')}
          </Link>
          <Link
            className="button-secondary button-compact link-button"
            href={editorHref({ action: 'create', type: 'transfer', walletId: wallet.id })}
          >
            {t('wallet.transfer')}
          </Link>
        </div>
      )}

      <div className="actions actions-start wallet-actions">
        <button
          type="button"
          className="button-secondary button-compact"
          disabled={locked}
          onClick={() => open('edit')}
        >
          {t('wallet.edit')}
        </button>
        {!archived && (
          <>
            <button
              type="button"
              className="button-secondary button-compact"
              disabled={locked}
              onClick={() => open('adjust')}
            >
              {t('wallet.adjust')}
            </button>
            <button
              type="button"
              className="button-secondary button-compact"
              disabled={locked}
              onClick={() => open('opening')}
            >
              {t('wallet.correctOpening')}
            </button>
          </>
        )}
        <button
          type="button"
          className="button-secondary button-compact"
          disabled={locked}
          onClick={() =>
            run(action.bind(), wallet.id, () =>
              archived
                ? unarchiveWallet(deps, active, wallet)
                : archiveWallet(deps, active, wallet),
            )
          }
        >
          {t(archived ? 'wallet.unarchive' : 'wallet.archive')}
        </button>
        {!inUse && (
          <button
            type="button"
            className="button-secondary button-compact"
            disabled={locked}
            onClick={() => open('delete')}
          >
            {t('wallet.delete')}
          </button>
        )}
      </div>
      {inUse && <p className="hint">{t('wallet.inUse')}</p>}

      {panel === 'edit' && (
        <form
          className="card"
          aria-label={t('wallet.edit')}
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            run(
              bound,
              opened.id,
              async () =>
                updateWallet(deps, active, opened, {
                  name,
                  type,
                  ...classification,
                  details: walletDetailsInputOf(detailsForm, type, opened.currency),
                }),
              toast.saved,
            );
          }}
        >
          <div className="field">
            <label className="label" htmlFor="edit-name">
              {t('wallet.name')}
            </label>
            <input
              id="edit-name"
              className="input"
              value={name}
              aria-invalid={problem === 'name'}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <TypeSelect value={type} onChange={setType} />
          {(['includeInAvailableCash', 'isRestricted'] as const).map(
            (key) =>
              offered[key] && (
                <div className="field" key={key}>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={classification[key]}
                      aria-describedby={`${key}-hint`}
                      onChange={(e) =>
                        setClassification((c) => ({ ...c, [key]: e.target.checked }))
                      }
                    />
                    {t(key === 'isRestricted' ? 'wallet.restricted' : 'wallet.availableCash')}
                  </label>
                  <p className="hint" id={`${key}-hint`}>
                    {t(
                      key === 'isRestricted'
                        ? 'wallet.restricted.hint'
                        : 'wallet.availableCash.hint',
                    )}
                  </p>
                </div>
              ),
          )}
          <WalletDetailsFields
            type={type}
            currency={wallet.currency}
            value={detailsForm}
            onChange={setDetailsForm}
            problem={problem}
          />
          {problem === 'cardsOfOtherKind' && (
            <p className="field-error" role="alert">
              {t('card.error.typeChange')}
            </p>
          )}
          {problem !== 'conflict' && <ProblemText problem={problem} />}
          <div className="actions">
            <button type="button" className="button-secondary" onClick={() => setPanel(null)}>
              {t('common.cancel')}
            </button>
            <button type="submit" className="button-primary" disabled={locked}>
              {t('common.save')}
            </button>
          </div>
        </form>
      )}

      {(panel === 'adjust' || panel === 'opening') && (
        <form
          className="card"
          aria-label={t(panel === 'adjust' ? 'wallet.adjust' : 'wallet.correctOpening')}
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            run(
              bound,
              wallet.id,
              () =>
                panel === 'adjust'
                  ? adjustWalletBalance(deps, active, wallet, amount, key)
                  : correctWalletOpening(deps, active, wallet, amount, key),
              toast.saved,
            );
          }}
        >
          <p className="hint">
            {t(panel === 'adjust' ? 'wallet.adjust.body' : 'wallet.correctOpening.body')}
          </p>
          <AmountField
            id="wallet-amount"
            currency={wallet.currency}
            label={t(panel === 'adjust' ? 'wallet.adjust.actual' : 'wallet.correctOpening.new')}
            value={amount}
            onChange={setAmount}
            invalid={problem === 'amount'}
            {...(wallet.type === 'credit' ? { hint: t('wallet.creditEntryHint') } : {})}
          />
          {difference !== null && (
            <p className="preview" data-testid="difference">
              {difference === 0 ? (
                t('wallet.noChange')
              ) : (
                <>
                  {t('wallet.difference')}: <AmountText money={money(difference)} />
                </>
              )}
            </p>
          )}
          {problem !== 'conflict' && <ProblemText problem={problem} currency={wallet.currency} />}
          <div className="actions">
            <button type="button" className="button-secondary" onClick={() => setPanel(null)}>
              {t('common.cancel')}
            </button>
            <button type="submit" className="button-primary" disabled={locked}>
              {t('common.confirm')}
            </button>
          </div>
        </form>
      )}

      {panel === 'delete' && (
        <div className="card notice" role="alertdialog" aria-labelledby="delete-text">
          <p id="delete-text">{t('wallet.deleteConfirm', { name: wallet.name })}</p>
          {problem !== 'conflict' && <ProblemText problem={problem} />}
          <div className="actions">
            <button type="button" className="button-secondary" onClick={() => setPanel(null)}>
              {t('common.cancel')}
            </button>
            <button
              type="button"
              className="button-primary"
              disabled={locked}
              onClick={() =>
                run(
                  bound,
                  opened.id,
                  () => deleteWallet(deps, active, opened),
                  () => router.push('/wallets/'),
                )
              }
            >
              {t('wallet.delete')}
            </button>
          </div>
        </div>
      )}

      <WalletCardsSection wallet={wallet} />
      <InvestmentWalletSection wallet={wallet} />

      <h2 className="card-title section-title">{t('wallet.history')}</h2>
      {/* D4: the shared row, keeping the movement labels and "balance after". */}
      <ol className="history-list wallet-history card" data-testid="history">
        {history.map(({ entry, kind, link, runningMinor, debtId, assetId, holdingId }) => {
          const label =
            link !== null && link.type === 'transfer'
              ? t('history.transfer')
              : t(`history.${kind}`);
          const href =
            link === null && debtId !== null
              ? debtHref(debtId)
              : link === null && assetId !== null
                ? assetHref(assetId)
                : link === null && holdingId !== null
                  ? holdingHref(holdingId)
                  : link === null
                    ? undefined
                    : detailHref(link);
          return (
            <li key={entry.id} className="wallet-history-row history-item" data-kind={kind}>
              <TransactionListItem
                icon={historyIcon(kind, entry.deltaMinor)}
                title={label}
                meta={
                  <>
                    <span>{formatLocalDate(entry.occurredLocalDate, language, dates)}</span>
                    <span>
                      {t('wallet.balanceAfter')}: <AmountText money={money(runningMinor)} />
                    </span>
                  </>
                }
                money={money(entry.deltaMinor)}
                {...(href ? { href } : {})}
              />
            </li>
          );
        })}
      </ol>
    </section>
  );
}
