'use client';

// EP-042 part 1 (ADR-019, ADR-023): S33 Assets on web. An asset's cash moves only through its own
// commands (a purchase or a sale, never income or expense); its value, share, valuations and
// ownership changes are estimates that post nothing.
import {
  ASSET_KINDS,
  addAssetCoOwner,
  addAssetOwnership,
  addAssetValuation,
  assetDamageProblem,
  assetDetail,
  assetDisposalProblem,
  assetFormProblem,
  assetIssueOf,
  assetRowProblem,
  assetWalletOptions,
  assetsView,
  checkAssetSale,
  deleteAsset,
  deleteAssetDamage,
  deleteAssetOwnership,
  deleteAssetValuation,
  disposeAsset,
  openAssetEditor,
  parsePositiveAmount,
  amountText,
  correctFinancedAssetPrice,
  reopenAsset,
  saveAsset,
  saveAssetDamage,
  sellAsset,
  undoAssetPartSale,
  type AssetCoOwnerForm,
  type AssetDamageForm,
  type AssetDetail,
  type AssetDisposalForm,
  type AssetEditor,
  type AssetForm,
  type AssetIssue,
  type AssetPeriod,
  type AssetRowForm,
  type AssetSaleForm,
  type AssetSummary,
} from '@expense-planner/application';
import type {
  AssetEvent,
  AssetKind,
  AssetOwnership,
  AssetPartSale,
  AssetValuation,
} from '@expense-planner/contracts';
import { formatBasisPoints, ownershipOn } from '@expense-planner/domain';
import {
  formatAmount,
  formatLocalDate,
  type ActionBinding,
  type MessageKey,
} from '@expense-planner/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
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
import { PhotosSection } from '../photos/Photos.tsx';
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
import { debtHref } from '../debts/parts.ts';
import { detailHref, walletHref } from '../transactions/parts.ts';
import {
  ASSET_FIELDS,
  ASSET_KIND_ICONS,
  assetEditHref,
  assetOverviewHref,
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
              <Link
                className="section-link"
                href={assetOverviewHref}
                data-testid="asset-overview-link"
              >
                {t('assetDash.overview')}
              </Link>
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

type PeriodChoice = 'all' | 'year' | 'month';

/** The period of the income and costs card (ADR-029): all time, this year or this month. */
const periodOf = (choice: PeriodChoice, today: string): AssetPeriod | null =>
  choice === 'all'
    ? null
    : choice === 'year'
      ? { from: `${today.slice(0, 4)}-01-01`, to: today }
      : { from: `${today.slice(0, 7)}-01`, to: today };

export function AssetDetailScreen() {
  const id = useScreenParams('assetDetail').id;
  const { active } = useServices();
  const { t } = useLanguage();
  const [period, setPeriod] = useState<PeriodChoice>('all');
  const detail = useQuery({
    queryKey: ['assets', 'detail', id, period],
    queryFn: () => {
      const today = todayOf(active.profile.timeZone);
      return assetDetail(active, id ?? '', today, periodOf(period, today));
    },
    enabled: id !== undefined,
    // Changing the period keeps the screen in place while the card is read again.
    placeholderData: keepPreviousData,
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
  return <AssetDetailView detail={detail.data!} period={period} onPeriod={setPeriod} />;
}

type Confirming =
  | { kind: 'asset' }
  | { kind: 'valuation'; row: AssetValuation }
  | { kind: 'ownership'; row: AssetOwnership }
  | { kind: 'partSale'; sale: AssetPartSale }
  | { kind: 'damage'; event: AssetEvent };

const CONFIRM_TEXT = {
  asset: ['asset.deleteConfirm', 'asset.delete'],
  valuation: ['asset.row.deleteConfirm', 'asset.row.delete'],
  ownership: ['asset.row.deleteConfirm', 'asset.row.delete'],
  partSale: ['asset.partSale.undoConfirm', 'asset.partSale.undo'],
  damage: ['asset.damage.deleteConfirm', 'asset.damage.delete'],
} as const;

/**
 * EP-117 (ADR-054): how a financed asset was paid for, and its price correction. The correction is
 * bound to this asset when its form opens (ADR-047) and checked again before it runs.
 */
function FinancedCard({
  detail,
  financed,
  action,
  run,
  onSaved,
}: {
  detail: AssetDetail;
  financed: NonNullable<AssetDetail['financed']>;
  action: ReturnType<typeof useRecordAction>;
  run: (binding: ActionBinding | null, work: () => Promise<unknown>, after?: () => void) => void;
  onSaved: () => void;
}) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const { asset } = detail;
  const money = (amountMinor: number) => ({ currency: asset.currency, amountMinor });
  const [form, setForm] = useState<{ binding: ActionBinding; key: string; price: string } | null>(
    null,
  );
  const [invalid, setInvalid] = useState(false);
  return (
    <div className="card" data-testid="asset-financed">
      <h2 className="card-title">{t('asset.financed.title')}</h2>
      <dl className="facts">
        <div className="fact">
          <dt className="hint">{t('asset.financed.price')}</dt>
          <dd data-testid="asset-financed-price">
            <AmountText money={money(financed.priceMinor)} />
          </dd>
        </div>
        <div className="fact">
          <dt className="hint">{t('asset.financed.downPayment')}</dt>
          <dd data-testid="asset-financed-down">
            <AmountText money={money(financed.downPaymentMinor)} />
          </dd>
        </div>
        <div className="fact">
          <dt className="hint">{t('asset.financed.principal')}</dt>
          <dd data-testid="asset-financed-principal">
            <AmountText money={money(financed.principalMinor)} />
          </dd>
        </div>
        <div className="fact">
          <dt className="hint">{t('asset.financed.owed', { name: financed.counterpartyName })}</dt>
          <dd data-testid="asset-financed-owed">
            <AmountText money={money(financed.owedMinor)} />
          </dd>
        </div>
      </dl>
      <p className="hint">{t('asset.financed.hint')}</p>
      <div className="actions actions-start">
        <Link className="section-link" href={debtHref(financed.debtId)}>
          {t('asset.financed.openDebt')}
        </Link>
        {financed.canCorrect && form === null && (
          <button
            type="button"
            className="button-secondary"
            onClick={() => {
              setInvalid(false);
              setForm({
                binding: action.bind(),
                key: deps.ids.newId(),
                price: amountText(financed.priceMinor, asset.currency),
              });
            }}
          >
            {t('asset.financed.correct')}
          </button>
        )}
      </div>
      {form !== null && (
        <form
          noValidate
          data-testid="asset-financed-form"
          onSubmit={(e) => {
            e.preventDefault();
            const priceMinor = parsePositiveAmount(form.price, asset.currency);
            if (priceMinor === null) {
              setInvalid(true);
              return;
            }
            setInvalid(false);
            run(
              form.binding,
              () => correctFinancedAssetPrice(deps, active, asset, priceMinor, form.key),
              () => {
                setForm(null);
                onSaved();
              },
            );
          }}
        >
          <CurrencyAmountInput
            id="asset-financed-price-input"
            label={t('asset.financed.newPrice')}
            value={form.price}
            currency={asset.currency}
            onChange={(price) => setForm({ ...form, price })}
            error={invalid ? t('asset.error.value') : undefined}
          />
          <p className="hint">{t('asset.financed.correctHint')}</p>
          <div className="actions actions-start">
            <button type="submit" className="button-primary">
              {t('asset.financed.save')}
            </button>
            <button type="button" className="button-secondary" onClick={() => setForm(null)}>
              {t('asset.financed.cancel')}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

function AssetDetailView({
  detail,
  period,
  onPeriod,
}: {
  detail: AssetDetail;
  period: PeriodChoice;
  onPeriod: (period: PeriodChoice) => void;
}) {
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
  const [damageForm, setDamageForm] = useState<{ event: AssetEvent | null } | null>(null);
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
          {asset.totalCostMinor != null && (
            <div className="fact">
              <dt className="hint">{t('asset.totalCost')}</dt>
              <dd data-testid="asset-total-cost">
                <AmountText money={money(asset.totalCostMinor)} />
              </dd>
            </div>
          )}
          <div className="fact">
            <dt className="hint">{t('asset.yourCost')}</dt>
            <dd data-testid="asset-cost">
              {figures.costBasis.known ? (
                <AmountText money={money(figures.costBasis.costMinor)} />
              ) : (
                t('asset.costUnavailable')
              )}
            </dd>
          </div>
          <div className="fact">
            <dt className="hint">{t('asset.totalValue')}</dt>
            <dd data-testid="asset-value">
              <AmountText money={money(figures.valueMinor)} />
            </dd>
          </div>
          <div className="fact">
            <dt className="hint">
              {t('asset.yourValue', { percent: formatBasisPoints(figures.basisPoints) })}
            </dt>
            <dd data-testid="asset-share">
              <AmountText money={money(figures.shareMinor)} />
            </dd>
          </div>
          {figures.depreciatedValueMinor !== null && (
            <>
              <div className="fact">
                <dt className="hint">{t('asset.depreciatedValue')}</dt>
                <dd data-testid="asset-depreciated">
                  <AmountText money={money(figures.depreciatedValueMinor)} />
                </dd>
              </div>
              <div className="fact">
                <dt className="hint">{t('asset.depreciationToDate')}</dt>
                <dd data-testid="asset-depreciation">
                  <AmountText money={money(figures.depreciationMinor ?? 0)} />
                </dd>
              </div>
              {figures.valuationMinor !== null && detail.valuations[0] && (
                <div className="fact">
                  <dt className="hint">
                    {t('asset.yourValuation', {
                      date: formatLocalDate(detail.valuations[0].date, language, dates),
                    })}
                  </dt>
                  <dd data-testid="asset-valuation-latest">
                    <AmountText money={money(figures.valuationMinor)} />
                  </dd>
                </div>
              )}
            </>
          )}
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
              {(asset.disposal.sellingCostsMinor ?? 0) > 0 && (
                <div className="fact">
                  <dt className="hint">{t('asset.partSale.costs')}</dt>
                  <dd>
                    <AmountText money={money(asset.disposal.sellingCostsMinor ?? 0)} />
                  </dd>
                </div>
              )}
            </>
          )}
          {figures.partSales.length > 0 && !disposed && figures.remainingCostMinor !== null && (
            <div className="fact">
              <dt className="hint">{t('asset.remainingCost')}</dt>
              <dd data-testid="asset-remaining-cost">
                <AmountText money={money(figures.remainingCostMinor)} />
              </dd>
            </div>
          )}
          {(disposed || figures.partSales.length > 0) && (
            <GainFact
              testId="asset-gain"
              gainMinor={figures.realizedGainMinor}
              labels={['asset.realizedGain', 'asset.realizedLoss']}
              money={money}
            />
          )}
          {!disposed && (
            <GainFact
              testId="asset-unrealized"
              gainMinor={figures.unrealizedGainMinor}
              labels={['asset.unrealizedGain', 'asset.unrealizedLoss']}
              money={money}
            />
          )}
          {asset.note && (
            <div className="fact">
              <dt className="hint">{t('asset.note')}</dt>
              <dd>{asset.note}</dd>
            </div>
          )}
        </dl>
        <p className="hint">{t('asset.estimateHint')}</p>
        {figures.valuedBy === 'depreciation' && (
          <p className="hint">{t('asset.valueSource.depreciation')}</p>
        )}
        <p className="hint">{t('asset.gainsHint')}</p>
        {figures.ownershipProblem !== null && (
          <p className="field-error" role="alert" data-testid="asset-ownership-problem">
            {t(`asset.ownershipProblem.${figures.ownershipProblem}`)}
          </p>
        )}
      </div>
      {detail.financed && (
        <FinancedCard
          detail={detail}
          financed={detail.financed}
          action={action}
          run={run}
          onSaved={() => setProblem(null)}
        />
      )}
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

      {asset.partSales && asset.partSales.length > 0 && (
        <div className="card" data-testid="asset-part-sales">
          <h2 className="card-title">{t('asset.partSales')}</h2>
          <ul className="history">
            {[...asset.partSales].reverse().map((sale) => {
              const result = figures.partSales.find((r) => r.sale.id === sale.id);
              return (
                <li key={sale.id} className="asset-damage-item" data-testid="asset-part-sale">
                  <span className="history-label">
                    {t('asset.partSale.line', { percent: formatBasisPoints(sale.basisPointsSold) })}
                    {` · ${formatLocalDate(sale.occurredLocalDate, language, dates)}`}
                    {sale.undoneAt !== null && ` · ${t('asset.partSale.undone')}`}
                  </span>
                  <dl className="facts">
                    <div className="fact">
                      <dt className="hint">{t('asset.sell.gross')}</dt>
                      <dd>
                        <AmountText money={money(sale.grossMinor)} />
                      </dd>
                    </div>
                    {sale.sellingCostsMinor > 0 && (
                      <div className="fact">
                        <dt className="hint">{t('asset.partSale.costs')}</dt>
                        <dd>
                          <AmountText money={money(sale.sellingCostsMinor)} />
                        </dd>
                      </div>
                    )}
                    <div className="fact">
                      <dt className="hint">{t('asset.partSale.net')}</dt>
                      <dd>
                        <AmountText money={money(sale.proceedsMinor)} />
                      </dd>
                    </div>
                    {result && (
                      <>
                        <div className="fact">
                          <dt className="hint">{t('asset.partSale.cost')}</dt>
                          <dd>
                            {result.costRemovedMinor === null ? (
                              t('asset.costUnavailable')
                            ) : (
                              <AmountText money={money(result.costRemovedMinor)} />
                            )}
                          </dd>
                        </div>
                        <GainFact
                          gainMinor={result.gainMinor}
                          labels={['asset.realizedGain', 'asset.realizedLoss']}
                          money={money}
                        />
                      </>
                    )}
                  </dl>
                  {sale.undoneAt === null && !disposed && (
                    <div className="actions actions-start">
                      <button
                        type="button"
                        className="button-secondary button-compact"
                        data-testid="asset-part-sale-undo"
                        onClick={() => confirm({ kind: 'partSale', sale })}
                      >
                        {t('asset.partSale.undo')}
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <div className="card" data-testid="asset-co-owners">
        <h2 className="card-title">{t('asset.coOwners')}</h2>
        {detail.coOwners.length === 0 ? (
          <p className="hint">{t('asset.coOwners.none')}</p>
        ) : (
          <ul className="history">
            {detail.coOwners.map((c) => (
              <li key={c.personId} className="history-item" data-testid="asset-co-owner">
                <span className="history-label">{c.name}</span>
                <span className="history-delta" dir="ltr">
                  {t('asset.percent', { percent: formatBasisPoints(c.basisPoints) })}
                </span>
              </li>
            ))}
          </ul>
        )}
        {!disposed && <AssetCoOwnerFormView detail={detail} />}
        {detail.coOwnerRows.length > 0 && (
          <>
            <h3 className="card-subtitle">{t('asset.coOwner.history')}</h3>
            <ul className="history">
              {detail.coOwnerRows.map(({ row, name }) => (
                <li key={row.id} className="history-item" data-testid="asset-co-owner-row">
                  <span className="history-label">
                    {`${name} · ${formatLocalDate(row.date, language, dates)}`}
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
          </>
        )}
      </div>

      <div className="card" data-testid="asset-damage">
        <h2 className="card-title">{t('asset.damage')}</h2>
        {damageForm === null ? (
          <div className="actions actions-start">
            <button
              type="button"
              className="button-secondary"
              data-testid="asset-damage-add"
              onClick={() => setDamageForm({ event: null })}
            >
              {t('asset.damage.add')}
            </button>
          </div>
        ) : (
          damageForm.event === null && (
            <AssetDamageFormView detail={detail} event={null} onDone={() => setDamageForm(null)} />
          )
        )}
        {detail.damage.length === 0 ? (
          <p className="hint">{t('asset.damage.none')}</p>
        ) : (
          <ul className="history">
            {detail.damage.map((event) => (
              <li key={event.id} className="asset-damage-item" data-testid="asset-damage-row">
                {damageForm?.event?.id === event.id ? (
                  <AssetDamageFormView
                    detail={detail}
                    event={event}
                    onDone={() => setDamageForm(null)}
                  />
                ) : (
                  <>
                    <span className="history-label">
                      {`${formatLocalDate(event.date, language, dates)} · ${event.description}`}
                    </span>
                    {event.note && <span className="hint">{event.note}</span>}
                    <div className="actions actions-start">
                      <button
                        type="button"
                        className="button-secondary button-compact"
                        onClick={() => setDamageForm({ event })}
                      >
                        {t('asset.damage.edit')}
                      </button>
                      <button
                        type="button"
                        className="button-secondary button-compact"
                        onClick={() => confirm({ kind: 'damage', event })}
                      >
                        {t('asset.damage.delete')}
                      </button>
                    </div>
                  </>
                )}
                <PhotosSection subject={{ kind: 'assetEvent', id: event.id }} nested />
              </li>
            ))}
          </ul>
        )}
      </div>

      <PhotosSection subject={{ kind: 'asset', id: asset.id }} />

      <div className="card" data-testid="asset-operating">
        <h2 className="card-title">{t('asset.operating')}</h2>
        <SegmentedControl<PeriodChoice>
          label={t('asset.period')}
          wrap
          options={[
            { value: 'all', label: t('asset.period.all') },
            { value: 'year', label: t('asset.period.year') },
            { value: 'month', label: t('asset.period.month') },
          ]}
          value={period}
          onChange={onPeriod}
        />
        {detail.operating.length === 0 ? (
          <p className="hint">{t('asset.operating.none')}</p>
        ) : (
          detail.operating.map((total) => {
            const inCurrency = (amountMinor: number) => ({ currency: total.currency, amountMinor });
            return (
              <dl key={total.currency} className="facts" data-testid="asset-operating-total">
                <div className="fact">
                  <dt className="hint">{t('asset.operating.income')}</dt>
                  <dd>
                    <AmountText money={inCurrency(total.incomeMinor)} />
                  </dd>
                </div>
                <div className="fact">
                  <dt className="hint">{t('asset.operating.expenses')}</dt>
                  <dd>
                    <AmountText money={inCurrency(total.expensesMinor)} />
                  </dd>
                </div>
                <div className="fact">
                  <dt className="hint">{t('asset.operating.net')}</dt>
                  <dd data-testid="asset-operating-net">
                    <AmountText money={inCurrency(total.netMinor)} />
                  </dd>
                </div>
              </dl>
            );
          })
        )}
        <p className="hint">{t('asset.operating.hint')}</p>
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
          message={t(CONFIRM_TEXT[confirming.kind][0])}
          confirmLabel={t(CONFIRM_TEXT[confirming.kind][1])}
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
            } else if (target.kind === 'ownership') {
              run(binding?.binding ?? null, () => deleteAssetOwnership(deps, active, target.row));
            } else if (target.kind === 'partSale') {
              run(binding?.binding ?? null, () =>
                undoAssetPartSale(
                  deps,
                  active,
                  asset,
                  target.sale.id,
                  binding?.key ?? deps.ids.newId(),
                ),
              );
            } else {
              run(binding?.binding ?? null, () => deleteAssetDamage(deps, active, target.event));
            }
          }}
        />
      )}
    </section>
  );
}

/** A gain or loss, shown only (ADR-029); "Cost basis unavailable" when the cost is unknown. */
function GainFact({
  gainMinor,
  labels,
  money,
  testId,
}: {
  gainMinor: number | null;
  labels: readonly [MessageKey, MessageKey];
  money: (amountMinor: number) => {
    currency: AssetDetail['asset']['currency'];
    amountMinor: number;
  };
  testId?: string;
}) {
  const { t } = useLanguage();
  return (
    <div className="fact">
      <dt className="hint">{t(gainMinor !== null && gainMinor < 0 ? labels[1] : labels[0])}</dt>
      <dd data-testid={testId}>
        {gainMinor === null ? (
          t('asset.costUnavailable')
        ) : (
          <AmountText money={money(Math.abs(gainMinor))} />
        )}
      </dd>
    </div>
  );
}

const SALE_FIELDS: readonly AssetIssue[] = [
  'wallet',
  'proceeds',
  'sellingCosts',
  'percentSold',
  'soldTooMuch',
];

/**
 * Sold, all or part of the share (cash into a wallet, never income; ADR-029, F2), or closed (lost
 * or written off, no cash). The wallet receives the price less selling costs.
 */
function AssetDisposalFormView({ detail, onDone }: { detail: AssetDetail; onDone: () => void }) {
  const { deps, active } = useServices();
  const { t, language } = useLanguage();
  const toast = useToast();
  const { asset } = detail;
  const today = todayOf(active.profile.timeZone);
  const [kind, setKind] = useState<'sold' | 'closed'>('sold');
  const [form, setForm] = useState<AssetSaleForm>({
    portion: 'all',
    percentSold: '',
    walletId: detail.saleWallets.some((w) => w.id === asset.walletId) ? asset.walletId! : '',
    gross: '',
    sellingCosts: '',
    date: today,
    note: '',
  });
  // The sale's ids and the action's key are made once per opening of the form (EP-109).
  const [ids] = useState(() => ({
    movementId: deps.ids.newId(),
    saleId: deps.ids.newId(),
    key: deps.ids.newId(),
  }));
  const [problem, setProblem] = useState<AssetIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const { save, cancelled } = useBoundSave(asset.id, setBusy);
  useFocusFirstInvalid(problem, busy);
  const set = (changes: Partial<AssetSaleForm>) => setForm((f) => ({ ...f, ...changes }));
  const options = detail.saleWallets;
  const money = (amountMinor: number) => ({ currency: asset.currency, amountMinor });
  const held = /^\d{4}-\d{2}-\d{2}$/.test(form.date)
    ? ownershipOn(asset, detail.ownership, form.date)
    : null;
  const checked = checkAssetSale(asset, detail.ownership, options, today, form);
  const fieldError = (issue: AssetIssue) =>
    problem === issue ? t(assetMessageOf(issue)) : undefined;
  const submit = () => {
    if (kind === 'closed') {
      const closing: AssetDisposalForm = {
        kind: 'closed',
        walletId: '',
        proceeds: '',
        date: form.date,
        note: form.note,
      };
      const first = assetDisposalProblem(asset, options, today, closing);
      if (first) return setProblem(first);
      setProblem(null);
      return save(
        () => disposeAsset(deps, active, asset, options, ids.movementId, closing, ids.key),
        () => {
          toast.saved();
          onDone();
        },
        (err) => setProblem(assetIssueOf(err)),
      );
    }
    if (checked.problem !== null) return setProblem(checked.problem);
    setProblem(null);
    save(
      () => sellAsset(deps, active, asset, detail.ownership, options, ids, form, ids.key),
      () => {
        toast.saved();
        onDone();
      },
      (err) => setProblem(assetIssueOf(err)),
    );
  };
  return (
    <form
      className="card"
      noValidate
      data-testid="asset-sell-form"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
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
        value={kind}
        onChange={setKind}
      />
      <p className="hint">{t(kind === 'sold' ? 'asset.sell.soldHint' : 'asset.sell.closedHint')}</p>
      {kind === 'sold' && (
        <>
          <SegmentedControl<'all' | 'part'>
            label={t('asset.sell.portion')}
            wrap
            options={[
              { value: 'all', label: t('asset.sell.all') },
              { value: 'part', label: t('asset.sell.part') },
            ]}
            value={form.portion}
            onChange={(portion) => set({ portion })}
          />
          {form.portion === 'part' && (
            <div className="field">
              <label className="label" htmlFor="asset-sale-percent">
                {t('asset.sell.percent')}
              </label>
              <input
                id="asset-sale-percent"
                className="input"
                dir="ltr"
                inputMode="decimal"
                value={form.percentSold}
                aria-invalid={problem === 'percentSold' || problem === 'soldTooMuch' || undefined}
                aria-describedby="asset-sale-held"
                onChange={(e) => set({ percentSold: e.target.value })}
              />
              {(fieldError('percentSold') ?? fieldError('soldTooMuch')) ? (
                <p className="field-error" role="alert">
                  {fieldError('percentSold') ?? fieldError('soldTooMuch')}
                </p>
              ) : null}
            </div>
          )}
          {held !== null && (
            <p className="hint" id="asset-sale-held" data-testid="asset-sale-held">
              {t('asset.sell.held', { percent: formatBasisPoints(held) })}
            </p>
          )}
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
            {options.length === 0 && (
              <p className="hint">{t('asset.wallet.none', { currency: asset.currency })}</p>
            )}
            {problem === 'wallet' && (
              <p className="field-error" role="alert">
                {t('asset.error.wallet')}
              </p>
            )}
          </div>
          <CurrencyAmountInput
            id="asset-sale-gross"
            label={t('asset.sell.gross')}
            value={form.gross}
            currency={asset.currency}
            onChange={(gross) => set({ gross })}
            error={fieldError('proceeds')}
          />
          <CurrencyAmountInput
            id="asset-sale-costs"
            label={t('asset.sell.costs')}
            value={form.sellingCosts}
            currency={asset.currency}
            onChange={(sellingCosts) => set({ sellingCosts })}
            error={fieldError('sellingCosts')}
          />
          <p className="hint">{t('asset.sell.costsHint')}</p>
          {checked.problem === null && (
            <p className="hint" data-testid="asset-sale-net">
              {t('asset.sell.net', {
                amount: formatAmount(money(checked.checked.netMinor), language).text,
              })}
            </p>
          )}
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
          aria-invalid={
            problem === 'date' ||
            problem === 'beforeAcquired' ||
            problem === 'beforePartSale' ||
            undefined
          }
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
      {problem !== null && !SALE_FIELDS.includes(problem) && (
        <p className="field-error" role="alert">
          {t(assetMessageOf(problem))}
        </p>
      )}
      {kind === 'sold' && detail.figures.costBasis.known && (
        <p className="hint">
          {t('asset.sell.paidWas', {
            amount: formatAmount(money(detail.figures.remainingCostMinor ?? 0), language).text,
          })}
        </p>
      )}
      <div className="actions actions-start">
        <button type="button" className="button-secondary" onClick={onDone}>
          {t('common.cancel')}
        </button>
        <button type="submit" className="button-primary" disabled={busy}>
          {t(
            kind === 'closed'
              ? 'asset.sell.confirmClosed'
              : form.portion === 'part'
                ? 'asset.sell.confirmPart'
                : 'asset.sell.confirmSold',
          )}
        </button>
      </div>
    </form>
  );
}

/** Adds a named co-owner's share from a date (ADR-029); "0" ends it. Posts nothing. */
function AssetCoOwnerFormView({ detail }: { detail: AssetDetail }) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const toast = useToast();
  const { asset } = detail;
  const today = todayOf(active.profile.timeZone);
  const empty: AssetCoOwnerForm = { personId: '', date: today, percent: '', note: '' };
  const [form, setForm] = useState<AssetCoOwnerForm>(empty);
  const [rowId, setRowId] = useState(() => deps.ids.newId());
  const [problem, setProblem] = useState<AssetIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const { save, cancelled } = useBoundSave(asset.id, setBusy);
  const set = (changes: Partial<AssetCoOwnerForm>) => setForm((f) => ({ ...f, ...changes }));
  if (detail.coOwnerChoices.length === 0) {
    return <p className="hint">{t('asset.coOwner.noPeople')}</p>;
  }
  return (
    <form
      className="goal-entry-form"
      noValidate
      data-testid="asset-co-owner-form"
      onSubmit={(e) => {
        e.preventDefault();
        save(
          () => addAssetCoOwner(deps, active, asset, rowId, form),
          () => {
            toast.saved();
            setForm(empty);
            setRowId(deps.ids.newId());
            setProblem(null);
          },
          (err) => setProblem(assetIssueOf(err)),
        );
      }}
    >
      <p className="hint">{t('asset.coOwner.hint')}</p>
      {cancelled && <ActionCancelled />}
      <div className="field">
        <label className="label" htmlFor="asset-co-owner-person">
          {t('asset.coOwner.person')}
        </label>
        <select
          id="asset-co-owner-person"
          className="input"
          value={form.personId}
          aria-invalid={problem === 'person' || undefined}
          onChange={(e) => set({ personId: e.target.value })}
        >
          <option value="">{t('asset.coOwner.choose')}</option>
          {detail.coOwnerChoices.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </div>
      <div className="field-row">
        <div className="field">
          <label className="label" htmlFor="asset-co-owner-percent">
            {t('asset.coOwner.percent')}
          </label>
          <input
            id="asset-co-owner-percent"
            className="input"
            dir="ltr"
            inputMode="decimal"
            value={form.percent}
            aria-invalid={problem === 'ownership' || undefined}
            onChange={(e) => set({ percent: e.target.value })}
          />
        </div>
        <div className="field">
          <label className="label" htmlFor="asset-co-owner-date">
            {t('asset.row.date')}
          </label>
          <input
            id="asset-co-owner-date"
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
        <label className="label" htmlFor="asset-co-owner-note">
          {t('asset.note')}
        </label>
        <input
          id="asset-co-owner-note"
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
          {t('asset.coOwner.add')}
        </button>
      </div>
    </form>
  );
}

/** Adds or edits a damage record: date, description and note. Posts nothing (ADR-029). */
function AssetDamageFormView({
  detail,
  event,
  onDone,
}: {
  detail: AssetDetail;
  event: AssetEvent | null;
  onDone: () => void;
}) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const toast = useToast();
  const { asset } = detail;
  const today = todayOf(active.profile.timeZone);
  const [form, setForm] = useState<AssetDamageForm>({
    date: event?.date ?? today,
    description: event?.description ?? '',
    note: event?.note ?? '',
  });
  const [id] = useState(() => event?.id ?? deps.ids.newId());
  const [problem, setProblem] = useState<AssetIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const { save, cancelled } = useBoundSave(asset.id, setBusy);
  useFocusFirstInvalid(problem, busy);
  const set = (changes: Partial<AssetDamageForm>) => setForm((f) => ({ ...f, ...changes }));
  return (
    <form
      className="goal-entry-form"
      noValidate
      data-testid="asset-damage-form"
      onSubmit={(e) => {
        e.preventDefault();
        const first = assetDamageProblem(asset, today, form);
        if (first) {
          setProblem(first);
          return;
        }
        setProblem(null);
        save(
          () => saveAssetDamage(deps, active, asset, id, event, form),
          () => {
            toast.saved();
            onDone();
          },
          (err) => setProblem(assetIssueOf(err)),
        );
      }}
    >
      <p className="hint">{t('asset.damage.hint')}</p>
      {cancelled && <ActionCancelled />}
      <div className="field">
        <label className="label" htmlFor="asset-damage-description">
          {t('asset.damage.description')}
        </label>
        <input
          id="asset-damage-description"
          className="input"
          maxLength={120}
          value={form.description}
          aria-invalid={problem === 'description' || undefined}
          onChange={(e) => set({ description: e.target.value })}
        />
      </div>
      <div className="field">
        <label className="label" htmlFor="asset-damage-date">
          {t('asset.row.date')}
        </label>
        <input
          id="asset-damage-date"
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
        <label className="label" htmlFor="asset-damage-note">
          {t('asset.note')}
        </label>
        <textarea
          id="asset-damage-note"
          className="input"
          maxLength={500}
          rows={2}
          value={form.note}
          aria-invalid={problem === 'note' || undefined}
          onChange={(e) => set({ note: e.target.value })}
        />
      </div>
      {problem !== null && (
        <p className="field-error" role="alert">
          {t(assetMessageOf(problem))}
        </p>
      )}
      <div className="actions actions-start">
        <button type="button" className="button-secondary" onClick={onDone}>
          {t('common.cancel')}
        </button>
        <button type="submit" className="button-primary" disabled={busy}>
          {t('asset.damage.save')}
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
        <CurrencyAmountInput
          id="asset-total-cost"
          label={t('asset.totalCost.input')}
          value={form.totalCost}
          currency={form.currency}
          onChange={(totalCost) => set({ totalCost })}
          error={problem === 'totalCost' ? t('asset.error.totalCost') : undefined}
        />
        <p className="hint">{t('asset.totalCost.hint')}</p>
        {form.acquisition === 'owned' && (
          <>
            <CurrencyAmountInput
              id="asset-historical-cost"
              label={t('asset.historicalCost')}
              value={form.historicalCost}
              currency={form.currency}
              onChange={(historicalCost) => set({ historicalCost })}
              error={problem === 'historicalCost' ? t('asset.error.historicalCost') : undefined}
            />
            <p className="hint">{t('asset.historicalCost.hint')}</p>
          </>
        )}
        <fieldset className="field">
          <legend className="label">{t('asset.depreciation')}</legend>
          <label className="check">
            <input
              type="checkbox"
              checked={form.depreciate}
              onChange={(e) =>
                set({
                  depreciate: e.target.checked,
                  depreciationStart: form.depreciationStart || form.date,
                })
              }
            />
            <span>{t('asset.depreciation.on')}</span>
          </label>
          {form.depreciate && (
            <>
              <div className="field">
                <label className="label" htmlFor="asset-depreciation-start">
                  {t('asset.depreciation.start')}
                </label>
                <input
                  id="asset-depreciation-start"
                  className="input"
                  type="date"
                  value={form.depreciationStart}
                  aria-invalid={problem === 'depreciationStart' || undefined}
                  onChange={(e) => set({ depreciationStart: e.target.value })}
                />
                <HijriHint value={form.depreciationStart} />
                {error('depreciationStart')}
              </div>
              <div className="field">
                <label className="label" htmlFor="asset-life-years">
                  {t('asset.depreciation.life')}
                </label>
                <input
                  id="asset-life-years"
                  className="input"
                  dir="ltr"
                  inputMode="decimal"
                  value={form.lifeYears}
                  aria-invalid={problem === 'lifeYears' || undefined}
                  onChange={(e) => set({ lifeYears: e.target.value })}
                />
                {error('lifeYears')}
              </div>
              <CurrencyAmountInput
                id="asset-residual"
                label={t('asset.depreciation.residual')}
                value={form.residual}
                currency={form.currency}
                onChange={(residual) => set({ residual })}
                error={problem === 'residual' ? t('asset.error.residual') : undefined}
              />
            </>
          )}
          <p className="hint">{t('asset.depreciation.hint')}</p>
        </fieldset>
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
