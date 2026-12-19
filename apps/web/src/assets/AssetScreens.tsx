'use client';

// EP-042 part 1 (ADR-019, ADR-023): S33 Assets on web. An asset's cash moves only through its own
// commands (a purchase or a sale, never income or expense); its value, share, valuations and
// ownership changes are estimates that post nothing.
import {
  ASSET_KINDS,
  addAssetOwnership,
  addAssetValuation,
  assetDetail,
  assetDisposalProblem,
  assetFormProblem,
  assetIssueOf,
  assetRowProblem,
  assetWalletOptions,
  assetsView,
  deleteAsset,
  deleteAssetOwnership,
  deleteAssetValuation,
  disposeAsset,
  openAssetEditor,
  parsePositiveAmount,
  reopenAsset,
  saveAsset,
  type AssetDetail,
  type AssetDisposalForm,
  type AssetEditor,
  type AssetForm,
  type AssetIssue,
  type AssetRowForm,
  type AssetSummary,
} from '@expense-planner/application';
import type { AssetKind, AssetOwnership, AssetValuation } from '@expense-planner/contracts';
import { formatBasisPoints } from '@expense-planner/domain';
import { formatAmount, formatLocalDate, type ActionBinding } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useServices } from '../app-state/AppProvider.tsx';
import { useFormInstance } from '../app-state/useFormInstance.ts';
import { AmountText } from '../components/AmountText.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { SegmentedControl } from '../components/SegmentedControl.tsx';
import { useToast } from '../components/Toast.tsx';
import { useFocusFirstInvalid } from '../components/useFocusFirstInvalid.ts';
import { CategoryIcon, CurrencyAmountInput, EmptyState } from '../components/premium.tsx';
import { todayOf } from '../goals/parts.ts';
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
import { detailHref, walletHref } from '../transactions/parts.ts';
import {
  ASSET_FIELDS,
  ASSET_KIND_ICONS,
  assetEditHref,
  assetHref,
  assetMessageOf,
  assetsHref,
} from './parts.ts';

function AssetRow({ summary }: { summary: AssetSummary }) {
  const { t, language } = useLanguage();
  const dates = useDates();
  const { asset, figures } = summary;
  const money = (amountMinor: number) => ({ currency: asset.currency, amountMinor });
  return (
    <li className="card asset-card" data-testid="asset-row" data-asset={asset.name}>
      <div className="asset-card-head">
        <CategoryIcon icon={ASSET_KIND_ICONS[asset.kind]} size="md" />
        <Link className="record-title" href={assetHref(asset.id)}>
          {asset.name}
        </Link>
        <span className="hint">{t(`asset.kind.${asset.kind}`)}</span>
      </div>
      {asset.disposal === null ? (
        <dl className="facts">
          <div className="fact">
            <dt className="hint">{t('asset.estimate')}</dt>
            <dd data-testid="asset-value">
              <AmountText money={money(figures.valueMinor)} />
            </dd>
          </div>
          <div className="fact">
            <dt className="hint">
              {t('asset.yourShare', { percent: formatBasisPoints(figures.basisPoints) })}
            </dt>
            <dd data-testid="asset-share">
              <AmountText money={money(figures.shareMinor)} />
            </dd>
          </div>
        </dl>
      ) : (
        <p className="hint">
          {t(asset.disposal.kind === 'sold' ? 'asset.soldOn' : 'asset.closedOn', {
            date: formatLocalDate(asset.disposal.occurredLocalDate, language, dates),
          })}
        </p>
      )}
    </li>
  );
}

/** S33 (EP-042): active assets with their estimate and your share; sold or closed ones apart. */
export function AssetsScreen() {
  const { active } = useServices();
  const { t, language } = useLanguage();
  const view = useQuery({
    queryKey: ['assets', 'list'],
    queryFn: () => assetsView(active, todayOf(active.profile.timeZone)),
  });
  const empty = view.data && view.data.active.length === 0 && view.data.disposed.length === 0;
  return (
    <section className="screen" data-screen-id="S33" aria-labelledby="screen-title">
      <div className="screen-header">
        <h1 id="screen-title" className="screen-title">
          {t('screen.S33')}
        </h1>
        {/* An empty list offers its one action in the empty state (EP-093), not twice. */}
        {view.data && !empty && (
          <Link className="button-primary link-button" href={assetEditHref()}>
            {t('asset.add')}
          </Link>
        )}
      </div>
      <p className="hint">{t('asset.hint')}</p>
      {view.isPending ? (
        <p role="status">{t('common.loading')}</p>
      ) : view.isError ? (
        <ScreenError message={t('error.generic')} onRetry={() => void view.refetch()} />
      ) : empty ? (
        <div className="card" data-testid="assets-empty">
          <EmptyState
            icon="gem"
            title={t('asset.empty')}
            action={
              <Link className="button-primary link-button" href={assetEditHref()}>
                {t('asset.add')}
              </Link>
            }
          />
        </div>
      ) : (
        <>
          {view.data.totals.length > 0 && (
            <div className="card" data-testid="asset-totals">
              <h2 className="card-title">{t('asset.totals')}</h2>
              <dl className="facts">
                {view.data.totals.map((total) => (
                  <div className="fact" key={total.currency} data-testid="asset-total">
                    <dt className="hint">
                      {t('asset.totalsLine', {
                        currency: total.currency,
                        value: formatAmount(
                          { currency: total.currency, amountMinor: total.valueMinor },
                          language,
                        ).text,
                      })}
                    </dt>
                    <dd>
                      <AmountText
                        money={{ currency: total.currency, amountMinor: total.shareMinor }}
                      />
                    </dd>
                  </div>
                ))}
              </dl>
              <p className="hint">{t('asset.totalsHint')}</p>
            </div>
          )}
          {view.data.active.length > 0 && (
            <ul className="asset-list" data-testid="assets">
              {view.data.active.map((summary) => (
                <AssetRow key={summary.asset.id} summary={summary} />
              ))}
            </ul>
          )}
          {view.data.disposed.length > 0 && (
            <details className="card" data-testid="assets-disposed">
              <summary>
                {t('asset.disposed')} ({view.data.disposed.length})
              </summary>
              <ul className="asset-list">
                {view.data.disposed.map((summary) => (
                  <AssetRow key={summary.asset.id} summary={summary} />
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </section>
  );
}

/** EP-107 (ADR-046): the address names no asset of this profile. */
function AssetNotFound() {
  return (
    <RecordNotFound
      screenId="S33"
      title="screen.S33"
      message="asset.error.notFound"
      list={{ href: assetsHref, label: 'screen.S33' }}
    />
  );
}

export function AssetDetailScreen() {
  const id = useScreenParams('assetDetail').id;
  const { active } = useServices();
  const { t } = useLanguage();
  const detail = useQuery({
    queryKey: ['assets', 'detail', id],
    queryFn: () => assetDetail(active, id ?? '', todayOf(active.profile.timeZone)),
    enabled: id !== undefined,
  });
  if (id === undefined || (detail.isSuccess && detail.data === null)) return <AssetNotFound />;
  if (detail.isPending) return <p role="status">{t('common.loading')}</p>;
  if (detail.isError) {
    return (
      <section className="screen" data-screen-id="S33">
        <h1 className="screen-title">{t('screen.S33')}</h1>
        <ScreenError message={t('error.generic')} onRetry={() => void detail.refetch()} />
      </section>
    );
  }
  return <AssetDetailView detail={detail.data!} />;
}

type Confirming =
  | { kind: 'asset' }
  | { kind: 'valuation'; row: AssetValuation }
  | { kind: 'ownership'; row: AssetOwnership };

function AssetDetailView({ detail }: { detail: AssetDetail }) {
  const { deps, active } = useServices();
  const { t, language } = useLanguage();
  const dates = useDates();
  const router = useRouter();
  const { asset, figures } = detail;
  const money = (amountMinor: number) => ({ currency: asset.currency, amountMinor });
  const disposed = asset.disposal !== null;
  const [confirming, setConfirming] = useState<Confirming | null>(null);
  const [problem, setProblem] = useState<AssetIssue | null>(null);
  const [selling, setSelling] = useState(false);
  // EP-107 (ADR-047): a delete is bound to this asset when its confirmation opens, Reopen at the
  // tap; each is checked again before it runs. Each action's key is made when it is bound.
  const action = useRecordAction(asset.id);
  const [bound, setBound] = useState<{ binding: ActionBinding; key: string } | null>(null);
  const [cancelled, setCancelled] = useState(false);
  const confirm = (target: Confirming) => {
    setConfirming(target);
    setBound({ binding: action.bind(), key: deps.ids.newId() });
    setCancelled(false);
  };
  const run = (binding: ActionBinding | null, work: () => Promise<unknown>, after?: () => void) => {
    setProblem(null);
    setCancelled(false);
    runBound(action, binding, asset.id, work, {
      busy: () => undefined,
      done: () => after?.(),
      failed: (error) => setProblem(assetIssueOf(error)),
      cancelled: () => setCancelled(true),
    });
  };
  return (
    <section className="screen" data-screen-id="S33" aria-labelledby="screen-title">
      <h1 id="screen-title" className="screen-title">
        {asset.name}
      </h1>
      <div className="card" data-testid="asset-detail">
        <div className="asset-card-head">
          <CategoryIcon icon={ASSET_KIND_ICONS[asset.kind]} size="md" />
          <span>{t(`asset.kind.${asset.kind}`)}</span>
          {disposed && (
            <span className="hint" data-testid="asset-state">
              {t(asset.disposal!.kind === 'sold' ? 'asset.state.sold' : 'asset.state.closed')}
            </span>
          )}
        </div>
        <dl className="facts">
          <div className="fact">
            <dt className="hint">{t('asset.estimate')}</dt>
            <dd data-testid="asset-value">
              <AmountText money={money(figures.valueMinor)} />
            </dd>
          </div>
          <div className="fact">
            <dt className="hint">
              {t('asset.yourShare', { percent: formatBasisPoints(figures.basisPoints) })}
            </dt>
            <dd data-testid="asset-share">
              <AmountText money={money(figures.shareMinor)} />
            </dd>
          </div>
          <div className="fact">
            <dt className="hint">{t('asset.valuedOn')}</dt>
            <dd>{formatLocalDate(figures.valuedOn, language, dates)}</dd>
          </div>
          <div className="fact">
            <dt className="hint">{t('asset.acquired')}</dt>
            <dd>{formatLocalDate(asset.occurredLocalDate, language, dates)}</dd>
          </div>
          <div className="fact">
            <dt className="hint">{t('asset.paid')}</dt>
            <dd data-testid="asset-paid">
              {figures.paidMinor === null ? (
                t('asset.paid.none')
              ) : (
                <AmountText money={money(figures.paidMinor)} />
              )}
            </dd>
          </div>
          {figures.paidMinor !== null && detail.walletName && (
            <div className="fact">
              <dt className="hint">{t('asset.wallet')}</dt>
              <dd>{detail.walletName}</dd>
            </div>
          )}
          {asset.disposal && (
            <>
              <div className="fact">
                <dt className="hint">
                  {t(
                    asset.disposal.kind === 'sold' ? 'asset.soldOn.label' : 'asset.closedOn.label',
                  )}
                </dt>
                <dd>{formatLocalDate(asset.disposal.occurredLocalDate, language, dates)}</dd>
              </div>
              {figures.proceedsMinor !== null && (
                <div className="fact">
                  <dt className="hint">{t('asset.proceeds')}</dt>
                  <dd data-testid="asset-proceeds">
                    <AmountText money={money(figures.proceedsMinor)} />
                  </dd>
                </div>
              )}
              {figures.proceedsMinor !== null && detail.saleWalletName && (
                <div className="fact">
                  <dt className="hint">{t('asset.sell.wallet')}</dt>
                  <dd>{detail.saleWalletName}</dd>
                </div>
              )}
              {figures.gainMinor !== null && (
                <div className="fact">
                  <dt className="hint">{t(figures.gainMinor < 0 ? 'asset.loss' : 'asset.gain')}</dt>
                  <dd data-testid="asset-gain">
                    <AmountText money={money(Math.abs(figures.gainMinor))} />
                  </dd>
                </div>
              )}
            </>
          )}
          {asset.note && (
            <div className="fact">
              <dt className="hint">{t('asset.note')}</dt>
              <dd>{asset.note}</dd>
            </div>
          )}
        </dl>
        <p className="hint">{t('asset.estimateHint')}</p>
        {figures.gainMinor !== null && <p className="hint">{t('asset.gainHint')}</p>}
      </div>
      {cancelled && <ActionCancelled />}
      {problem !== null && (
        <p className="field-error" role="alert">
          {t(assetMessageOf(problem))}
        </p>
      )}
      <div className="actions actions-start">
        <Link className="button-secondary link-button" href={assetEditHref(asset.id)}>
          {t('asset.editAction')}
        </Link>
        {disposed ? (
          <button
            type="button"
            className="button-secondary"
            data-testid="asset-reopen"
            onClick={() => {
              const key = deps.ids.newId();
              run(action.bind(), () => reopenAsset(deps, active, asset, key));
            }}
          >
            {t(asset.disposal!.kind === 'sold' ? 'asset.reopen.sold' : 'asset.reopen.closed')}
          </button>
        ) : (
          <button
            type="button"
            className="button-secondary"
            data-testid="asset-sell"
            aria-expanded={selling}
            onClick={() => setSelling((s) => !s)}
          >
            {t('asset.sell')}
          </button>
        )}
        {detail.canDelete && (
          <button
            type="button"
            className="button-secondary"
            data-testid="asset-delete"
            onClick={() => confirm({ kind: 'asset' })}
          >
            {t('asset.delete')}
          </button>
        )}
      </div>
      {!detail.canDelete && !disposed && <p className="hint">{t('asset.deleteHint')}</p>}
      {selling && !disposed && (
        <AssetDisposalFormView detail={detail} onDone={() => setSelling(false)} />
      )}

      <div className="card" data-testid="asset-valuations">
        <h2 className="card-title">{t('asset.valuations')}</h2>
        {!disposed && <AssetRowFormView detail={detail} kind="valuation" />}
        {detail.valuations.length === 0 ? (
          <p className="hint">{t('asset.valuations.none')}</p>
        ) : (
          <ul className="history">
            {detail.valuations.map((row) => (
              <li key={row.id} className="history-item" data-testid="asset-valuation">
                <span className="history-label">
                  {formatLocalDate(row.date, language, dates)}
                  {row.note && ` · ${row.note}`}
                </span>
                <span className="history-delta">
                  <AmountText money={money(row.valueMinor)} />
                </span>
                {!disposed && (
                  <button
                    type="button"
                    className="button-secondary button-compact"
                    onClick={() => confirm({ kind: 'valuation', row })}
                  >
                    {t('asset.row.delete')}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="card" data-testid="asset-ownership">
        <h2 className="card-title">{t('asset.ownership')}</h2>
        <p className="hint">
          {t('asset.ownership.start', {
            percent: formatBasisPoints(asset.ownershipBasisPoints),
            date: formatLocalDate(asset.occurredLocalDate, language, dates),
          })}
        </p>
        {!disposed && <AssetRowFormView detail={detail} kind="ownership" />}
        {detail.ownership.length > 0 && (
          <ul className="history">
            {detail.ownership.map((row) => (
              <li key={row.id} className="history-item" data-testid="asset-ownership-row">
                <span className="history-label">
                  {formatLocalDate(row.date, language, dates)}
                  {row.note && ` · ${row.note}`}
                </span>
                <span className="history-delta" dir="ltr">
                  {t('asset.percent', { percent: formatBasisPoints(row.basisPoints) })}
                </span>
                {!disposed && (
                  <button
                    type="button"
                    className="button-secondary button-compact"
                    onClick={() => confirm({ kind: 'ownership', row })}
                  >
                    {t('asset.row.delete')}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="card" data-testid="asset-linked">
        <h2 className="card-title">{t('asset.linked')}</h2>
        {detail.linked.length === 0 ? (
          <p className="hint">{t('asset.linked.none')}</p>
        ) : (
          <ul className="history">
            {detail.linked.map((tx) => (
              <li key={tx.id} className="history-item" data-testid="asset-linked-row">
                <Link
                  className="history-label"
                  href={detailHref({ type: 'transaction', id: tx.id })}
                >
                  {tx.note ?? t(tx.kind === 'income' ? 'tx.type.income' : 'tx.type.expense')}
                </Link>
                <span className="history-delta">
                  <AmountText
                    money={{ currency: tx.currency, amountMinor: tx.amountMinor }}
                    kind={tx.kind}
                  />
                </span>
                <span className="hint">
                  {formatLocalDate(tx.occurredLocalDate, language, dates)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {detail.movements.length > 0 && (
        <div className="card" data-testid="asset-movements">
          <h2 className="card-title">{t('asset.movements')}</h2>
          <ul className="history">
            {detail.movements.map(({ movement, walletName }) => (
              <li key={movement.id} className="history-item" data-testid="asset-movement">
                <Link className="history-label" href={walletHref(movement.walletId)}>
                  {t(movement.purpose === 'ASSET_SELL' ? 'history.assetSell' : 'history.assetBuy')}
                  {` · ${walletName}`}
                  {movement.status === 'void' && ` · ${t('asset.movement.voided')}`}
                </Link>
                <span className="history-delta">
                  <AmountText money={money(movement.amountMinor)} />
                </span>
                <span className="hint">
                  {formatLocalDate(movement.occurredAt.slice(0, 10), language, dates)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {confirming !== null && (
        <ConfirmDialog
          message={t(
            confirming.kind === 'asset' ? 'asset.deleteConfirm' : 'asset.row.deleteConfirm',
          )}
          confirmLabel={t(confirming.kind === 'asset' ? 'asset.delete' : 'asset.row.delete')}
          onCancel={() => setConfirming(null)}
          onConfirm={() => {
            const target = confirming;
            const binding = bound;
            setConfirming(null);
            if (target.kind === 'asset') {
              run(
                binding?.binding ?? null,
                () => deleteAsset(deps, active, asset, binding?.key ?? deps.ids.newId()),
                () => router.replace(assetsHref),
              );
            } else if (target.kind === 'valuation') {
              run(binding?.binding ?? null, () => deleteAssetValuation(deps, active, target.row));
            } else {
              run(binding?.binding ?? null, () => deleteAssetOwnership(deps, active, target.row));
            }
          }}
        />
      )}
    </section>
  );
}

/** Sold (cash into a wallet, never income) or closed (lost or written off, no cash). */
function AssetDisposalFormView({ detail, onDone }: { detail: AssetDetail; onDone: () => void }) {
  const { deps, active } = useServices();
  const { t, language } = useLanguage();
  const toast = useToast();
  const { asset } = detail;
  const wallets = useQuery({
    queryKey: ['assets', 'sale-wallets', asset.currency],
    queryFn: async () =>
      (await active.session.wallets.list()).filter((w) => w.currency === asset.currency),
  });
  const today = todayOf(active.profile.timeZone);
  const [form, setForm] = useState<AssetDisposalForm>({
    kind: 'sold',
    walletId: asset.walletId ?? '',
    proceeds: '',
    date: today,
    note: '',
  });
  // The sale's movement and the action's key are made once per opening of the form (EP-109).
  const [ids] = useState(() => ({ movementId: deps.ids.newId(), key: deps.ids.newId() }));
  const [problem, setProblem] = useState<AssetIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const { save, cancelled } = useBoundSave(asset.id, setBusy);
  useFocusFirstInvalid(problem, busy);
  const set = (changes: Partial<AssetDisposalForm>) => setForm((f) => ({ ...f, ...changes }));
  const options = wallets.data ?? [];
  return (
    <form
      className="card"
      noValidate
      data-testid="asset-sell-form"
      onSubmit={(e) => {
        e.preventDefault();
        const first = assetDisposalProblem(asset, options, today, form);
        if (first) {
          setProblem(first);
          return;
        }
        setProblem(null);
        save(
          () => disposeAsset(deps, active, asset, options, ids.movementId, form, ids.key),
          () => {
            toast.saved();
            onDone();
          },
          (err) => setProblem(assetIssueOf(err)),
        );
      }}
    >
      <h2 className="card-title">{t('asset.sell')}</h2>
      {cancelled && <ActionCancelled />}
      <SegmentedControl<'sold' | 'closed'>
        label={t('asset.sell.kind')}
        wrap
        options={[
          { value: 'sold', label: t('asset.sell.sold') },
          { value: 'closed', label: t('asset.sell.closed') },
        ]}
        value={form.kind}
        onChange={(kind) => set({ kind })}
      />
      <p className="hint">
        {t(form.kind === 'sold' ? 'asset.sell.soldHint' : 'asset.sell.closedHint')}
      </p>
      {form.kind === 'sold' && (
        <>
          <div className="field">
            <label className="label" htmlFor="asset-sale-wallet">
              {t('asset.sell.wallet')}
            </label>
            <select
              id="asset-sale-wallet"
              className="input"
              value={form.walletId}
              aria-invalid={problem === 'wallet' || undefined}
              onChange={(e) => set({ walletId: e.target.value })}
            >
              <option value="">{t('asset.wallet.choose')}</option>
              {options.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
            {options.length === 0 && wallets.isSuccess && (
              <p className="hint">{t('asset.wallet.none', { currency: asset.currency })}</p>
            )}
            {problem === 'wallet' && (
              <p className="field-error" role="alert">
                {t('asset.error.wallet')}
              </p>
            )}
          </div>
          <CurrencyAmountInput
            id="asset-proceeds"
            label={t('asset.proceeds')}
            value={form.proceeds}
            currency={asset.currency}
            onChange={(proceeds) => set({ proceeds })}
            error={problem === 'proceeds' ? t('asset.error.proceeds') : undefined}
          />
        </>
      )}
      <div className="field">
        <label className="label" htmlFor="asset-sale-date">
          {t('asset.sell.date')}
        </label>
        <input
          id="asset-sale-date"
          className="input"
          type="date"
          max={today}
          value={form.date}
          aria-invalid={problem === 'date' || problem === 'beforeAcquired' || undefined}
          onChange={(e) => set({ date: e.target.value })}
        />
        <HijriHint value={form.date} />
      </div>
      <div className="field">
        <label className="label" htmlFor="asset-sale-note">
          {t('asset.note')}
        </label>
        <input
          id="asset-sale-note"
          className="input"
          maxLength={200}
          value={form.note}
          onChange={(e) => set({ note: e.target.value })}
        />
      </div>
      {problem !== null && problem !== 'wallet' && problem !== 'proceeds' && (
        <p className="field-error" role="alert">
          {t(assetMessageOf(problem))}
        </p>
      )}
      {form.kind === 'sold' && detail.figures.paidMinor !== null && (
        <p className="hint">
          {t('asset.sell.paidWas', {
            amount: formatAmount(
              { currency: asset.currency, amountMinor: detail.figures.paidMinor },
              language,
            ).text,
          })}
        </p>
      )}
      <div className="actions actions-start">
        <button type="button" className="button-secondary" onClick={onDone}>
          {t('common.cancel')}
        </button>
        <button type="submit" className="button-primary" disabled={busy}>
          {t(form.kind === 'sold' ? 'asset.sell.confirmSold' : 'asset.sell.confirmClosed')}
        </button>
      </div>
    </form>
  );
}

/** Adds a valuation or an ownership change (Q2: added or deleted, never edited). */
function AssetRowFormView({
  detail,
  kind,
}: {
  detail: AssetDetail;
  kind: 'valuation' | 'ownership';
}) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const toast = useToast();
  const { asset } = detail;
  const today = todayOf(active.profile.timeZone);
  const empty: AssetRowForm = { date: today, amount: '', note: '' };
  const [form, setForm] = useState<AssetRowForm>(empty);
  const [rowId, setRowId] = useState(() => deps.ids.newId());
  const [problem, setProblem] = useState<AssetIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const { save, cancelled } = useBoundSave(asset.id, setBusy);
  const set = (changes: Partial<AssetRowForm>) => setForm((f) => ({ ...f, ...changes }));
  const prefix = `asset-${kind}`;
  const amountProblem = kind === 'valuation' ? 'value' : 'ownership';
  return (
    <form
      className="goal-entry-form"
      noValidate
      data-testid={`${prefix}-form`}
      onSubmit={(e) => {
        e.preventDefault();
        const first = assetRowProblem(asset, kind, today, form);
        if (first) {
          setProblem(first);
          return;
        }
        setProblem(null);
        save(
          (): Promise<unknown> =>
            kind === 'valuation'
              ? addAssetValuation(deps, active, asset, rowId, form)
              : addAssetOwnership(deps, active, asset, rowId, form),
          () => {
            toast.saved();
            setForm(empty);
            setRowId(deps.ids.newId());
          },
          (err) => setProblem(assetIssueOf(err)),
        );
      }}
    >
      <p className="hint">
        {t(kind === 'valuation' ? 'asset.valuation.hint' : 'asset.ownership.hint')}
      </p>
      {cancelled && <ActionCancelled />}
      <div className="field-row">
        <div className="field">
          <label className="label" htmlFor={`${prefix}-amount`}>
            {t(kind === 'valuation' ? 'asset.valuation.value' : 'asset.ownership.percent')}
          </label>
          <input
            id={`${prefix}-amount`}
            className="input"
            dir="ltr"
            inputMode="decimal"
            value={form.amount}
            aria-invalid={problem === amountProblem || undefined}
            onChange={(e) => set({ amount: e.target.value })}
          />
        </div>
        <div className="field">
          <label className="label" htmlFor={`${prefix}-date`}>
            {t('asset.row.date')}
          </label>
          <input
            id={`${prefix}-date`}
            className="input"
            type="date"
            max={today}
            value={form.date}
            aria-invalid={problem === 'date' || problem === 'beforeAcquired' || undefined}
            onChange={(e) => set({ date: e.target.value })}
          />
          <HijriHint value={form.date} />
        </div>
      </div>
      <div className="field">
        <label className="label" htmlFor={`${prefix}-note`}>
          {t('asset.note')}
        </label>
        <input
          id={`${prefix}-note`}
          className="input"
          maxLength={200}
          value={form.note}
          onChange={(e) => set({ note: e.target.value })}
        />
      </div>
      {problem !== null && (
        <p className="field-error" role="alert">
          {t(assetMessageOf(problem))}
        </p>
      )}
      <div className="actions actions-start">
        <button type="submit" className="button-primary" disabled={busy}>
          {t(kind === 'valuation' ? 'asset.valuation.add' : 'asset.ownership.add')}
        </button>
      </div>
    </form>
  );
}

/** S33 asset form: /asset/edit/ adds an asset, #id=… edits one. */
export function AssetEditorScreen() {
  const id = useScreenParams('assetEdit').id ?? null;
  const malformed = useMalformedId('assetEdit');
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const instance = useFormInstance();
  const loaded = useQuery({
    queryKey: ['assets', 'editor', id ?? 'new', instance],
    queryFn: () => openAssetEditor(deps, active, id),
    staleTime: Infinity,
    gcTime: 0,
  });
  if (malformed || (loaded.isError && assetIssueOf(loaded.error) === 'notFound')) {
    return <AssetNotFound />;
  }
  if (loaded.isPending) return <p role="status">{t('common.loading')}</p>;
  if (loaded.isError) {
    return (
      <section className="screen" data-screen-id="S33">
        <h1 className="screen-title">{t('asset.edit')}</h1>
        <ScreenError message={t('error.generic')} onRetry={() => void loaded.refetch()} />
      </section>
    );
  }
  // EP-109: keyed by the address, not by the editor's ids, so a refresh keeps what was typed.
  return <AssetEditorForm key={id ?? 'new'} editor={loaded.data} />;
}

function AssetEditorForm({ editor: loaded }: { editor: AssetEditor }) {
  const { deps, active } = useServices();
  // EP-109: a new asset keeps the ids the form opened with; an edit reads the newest version.
  const [ids] = useState(() => ({
    assetId: loaded.assetId,
    newMovementId: loaded.newMovementId,
    key: deps.ids.newId(),
  }));
  const editor: AssetEditor = {
    ...loaded,
    assetId: ids.assetId,
    newMovementId: ids.newMovementId,
  };
  const toast = useToast();
  const { t, language } = useLanguage();
  const router = useRouter();
  const [form, setForm] = useState<AssetForm>(loaded.form);
  const [problem, setProblem] = useState<AssetIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const { save, cancelled } = useBoundSave(ids.assetId, setBusy);
  useFocusFirstInvalid(problem, busy);
  const editing = editor.asset !== null;
  const set = (changes: Partial<AssetForm>) => setForm((f) => ({ ...f, ...changes }));
  const wallets = assetWalletOptions(editor, form.currency);
  const paidMinor =
    form.acquisition === 'cash' && form.currency !== ''
      ? parsePositiveAmount(form.paid, form.currency)
      : null;
  const error = (issue: AssetIssue) =>
    problem === issue ? (
      <p className="field-error" role="alert">
        {t(assetMessageOf(issue))}
      </p>
    ) : null;
  return (
    <section className="screen" data-screen-id="S33" aria-labelledby="screen-title">
      <h1 id="screen-title" className="screen-title">
        {editing ? t('asset.edit') : t('asset.add')}
      </h1>
      {cancelled && <ActionCancelled />}
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          const first = assetFormProblem(editor, form);
          if (first) {
            setProblem(first);
            return;
          }
          setProblem(null);
          save(
            () => saveAsset(deps, active, editor, form, ids.key),
            (saved) => {
              toast.saved();
              router.replace(assetHref(saved.id));
            },
            (err) => setProblem(assetIssueOf(err)),
          );
        }}
      >
        <div className="field">
          <label className="label" htmlFor="asset-name">
            {t('asset.name')}
          </label>
          <input
            id="asset-name"
            className="input"
            maxLength={80}
            value={form.name}
            aria-invalid={problem === 'name' || undefined}
            onChange={(e) => set({ name: e.target.value })}
          />
          {error('name')}
        </div>
        <div className="field">
          <label className="label" htmlFor="asset-kind">
            {t('asset.kind')}
          </label>
          <select
            id="asset-kind"
            className="input"
            value={form.kind}
            onChange={(e) => set({ kind: e.target.value as AssetKind })}
          >
            {ASSET_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {t(`asset.kind.${kind}`)}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label className="label" htmlFor="asset-currency">
            {t('asset.currency')}
          </label>
          <select
            id="asset-currency"
            className="input"
            value={form.currency}
            disabled={editing}
            aria-invalid={problem === 'currency' || undefined}
            onChange={(e) =>
              set({ currency: e.target.value as AssetForm['currency'], walletId: '' })
            }
          >
            {editor.currencies.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          {editing && <p className="hint">{t('asset.currency.fixed')}</p>}
          {error('currency')}
        </div>
        <CurrencyAmountInput
          id="asset-value"
          label={t('asset.value')}
          value={form.value}
          currency={form.currency}
          onChange={(value) => set({ value })}
          error={problem === 'value' ? t('asset.error.value') : undefined}
        />
        <div className="field">
          <label className="label" htmlFor="asset-ownership-start">
            {t('asset.ownership.yours')}
          </label>
          <input
            id="asset-ownership-start"
            className="input"
            dir="ltr"
            inputMode="decimal"
            value={form.ownership}
            aria-invalid={problem === 'ownership' || undefined}
            aria-describedby="asset-ownership-hint"
            onChange={(e) => set({ ownership: e.target.value })}
          />
          <p className="hint" id="asset-ownership-hint">
            {t('asset.ownership.yoursHint')}
          </p>
          {error('ownership')}
        </div>
        <div className="field">
          <label className="label" htmlFor="asset-date">
            {t('asset.date')}
          </label>
          <input
            id="asset-date"
            className="input"
            type="date"
            max={editor.today}
            value={form.date}
            disabled={editor.cashLocked}
            aria-invalid={problem === 'date' || problem === 'rowsBefore' || undefined}
            onChange={(e) => set({ date: e.target.value })}
          />
          <HijriHint value={form.date} />
          {error('date')}
        </div>
        <fieldset className="field" disabled={editor.cashLocked}>
          <legend className="label" id="asset-acquisition-label">
            {t('asset.acquisition')}
          </legend>
          <SegmentedControl<'cash' | 'owned'>
            labelledBy="asset-acquisition-label"
            wrap
            options={[
              { value: 'cash', label: t('asset.acquisition.cash'), disabled: editor.cashLocked },
              { value: 'owned', label: t('asset.acquisition.owned'), disabled: editor.cashLocked },
            ]}
            value={form.acquisition}
            onChange={(acquisition) => set({ acquisition })}
          />
          <p className="hint">
            {t(
              form.acquisition === 'cash'
                ? 'asset.acquisition.cashHint'
                : 'asset.acquisition.ownedHint',
            )}
          </p>
          {editor.cashLocked && <p className="hint">{t('asset.cashLocked')}</p>}
        </fieldset>
        {form.acquisition === 'cash' && (
          <>
            <div className="field">
              <label className="label" htmlFor="asset-wallet">
                {t('asset.wallet')}
              </label>
              <select
                id="asset-wallet"
                className="input"
                value={form.walletId}
                disabled={editor.cashLocked}
                aria-invalid={problem === 'wallet' || undefined}
                onChange={(e) => set({ walletId: e.target.value })}
              >
                <option value="">{t('asset.wallet.choose')}</option>
                {wallets.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
              {wallets.length === 0 && (
                <p className="hint">{t('asset.wallet.none', { currency: form.currency })}</p>
              )}
              {error('wallet')}
            </div>
            <CurrencyAmountInput
              id="asset-paid"
              label={t('asset.paid.input')}
              value={form.paid}
              currency={form.currency}
              onChange={(paid) => set({ paid })}
              error={problem === 'paid' ? t('asset.error.paid') : undefined}
            />
          </>
        )}
        <div className="field">
          <label className="label" htmlFor="asset-note">
            {t('asset.note')}
          </label>
          <input
            id="asset-note"
            className="input"
            maxLength={200}
            value={form.note}
            aria-invalid={problem === 'note' || undefined}
            onChange={(e) => set({ note: e.target.value })}
          />
          {error('note')}
        </div>
        {paidMinor !== null && form.currency !== '' && (
          <p className="hint" data-testid="asset-cash-effect">
            {t('asset.cashEffect', {
              amount: formatAmount({ currency: form.currency, amountMinor: paidMinor }, language)
                .text,
            })}
          </p>
        )}
        {problem !== null && !ASSET_FIELDS.includes(problem) && (
          <p className="field-error" role="alert">
            {t(assetMessageOf(problem))}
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
