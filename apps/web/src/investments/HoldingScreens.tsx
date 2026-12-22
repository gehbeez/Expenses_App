'use client';

// EP-043 PR D (ADR-023, ADR-031, ADR-047; owner, 2026-12-22): a gold holding and its buy and sell
// form on web. A trade moves cash only through its holding command (`HOLDING_BUY`/`HOLDING_SELL`),
// never income or expense; a correction voids the trade and it is entered again. Prices are manual,
// dated, and post nothing. Every action on a holding is bound to it (ADR-047).
import {
  addGoldPrice,
  annotateHolding,
  deleteGoldPrice,
  deleteHolding,
  holdingDetail,
  holdingIssueOf,
  openTradeEditor,
  parseGoldPrice,
  saveTrade,
  tradeCurrency,
  tradeFormProblem,
  tradeNeedsConversion,
  tradePreview,
  tradeWallet,
  TradeEditorNotFound,
  TradeFormInvalid,
  voidGoldTrade,
  type HoldingDetail,
  type HoldingIssue,
  type TradeEditor,
  type TradeField,
  type TradeForm,
} from '@expense-planner/application';
import type {
  CurrencyCode,
  GoldForm,
  HoldingPrice,
  HoldingTrade,
  WeightUnit,
} from '@expense-planner/contracts';
import { formatAmount, formatLocalDate, type ActionBinding } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { useServices } from '../app-state/AppProvider.tsx';
import { useFormInstance } from '../app-state/useFormInstance.ts';
import { AmountText } from '../components/AmountText.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { SegmentedControl } from '../components/SegmentedControl.tsx';
import { useToast } from '../components/Toast.tsx';
import { useFocusFirstInvalid } from '../components/useFocusFirstInvalid.ts';
import { CategoryIcon, CurrencyAmountInput } from '../components/premium.tsx';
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
import { screenHref, useMalformedId, useScreenParams } from '../navigation/screenParams.ts';
import {
  GOLD_FORMS,
  WEIGHT_UNITS,
  holdingHref,
  holdingMessageOf,
  holdingTitle,
  investmentsHref,
  purityText,
  tradeFieldMessage,
  tradeHref,
  ValuationStatusLine,
} from './parts.tsx';

function HoldingNotFound() {
  return (
    <RecordNotFound
      screenId="S34"
      title="screen.S34"
      message="inv.error.notFound"
      list={{ href: investmentsHref, label: 'screen.S34' }}
    />
  );
}

function Fact({ label, testId, children }: { label: string; testId: string; children: ReactNode }) {
  return (
    <div className="fact">
      <dt className="hint">{label}</dt>
      <dd data-testid={testId}>{children}</dd>
    </div>
  );
}

export function HoldingDetailScreen() {
  const id = useScreenParams('holdingDetail').id;
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const detail = useQuery({
    queryKey: ['investments', 'holding', id],
    queryFn: () => holdingDetail(deps, active, id ?? ''),
    enabled: id !== undefined,
  });
  if (id === undefined || (detail.isSuccess && detail.data === null)) return <HoldingNotFound />;
  if (detail.isPending) return <p role="status">{t('common.loading')}</p>;
  if (detail.isError) {
    return (
      <section className="screen" data-screen-id="S34">
        <h1 className="screen-title">{t('inv.holding')}</h1>
        <ScreenError message={t('error.generic')} onRetry={() => void detail.refetch()} />
      </section>
    );
  }
  return <HoldingView detail={detail.data!} />;
}

type Confirming =
  | { kind: 'holding' }
  | { kind: 'trade'; trade: HoldingTrade }
  | { kind: 'price'; price: HoldingPrice };

function HoldingView({ detail }: { detail: HoldingDetail }) {
  const { deps, active } = useServices();
  const { t, language } = useLanguage();
  const dates = useDates();
  const router = useRouter();
  const { figures } = detail;
  const { holding } = figures;
  const money = (amountMinor: number) => ({ currency: holding.currency, amountMinor });
  const [panel, setPanel] = useState<'price' | 'details' | null>(null);
  const [confirming, setConfirming] = useState<Confirming | null>(null);
  const [problem, setProblem] = useState<HoldingIssue | null>(null);
  // ADR-047: an action is bound to this holding when its confirmation opens, with its own key.
  const action = useRecordAction(holding.id);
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
    runBound(action, binding, holding.id, work, {
      busy: () => undefined,
      done: () => after?.(),
      failed: (error) => setProblem(holdingIssueOf(error)),
      cancelled: () => setCancelled(true),
    });
  };
  const held = figures.grams !== '0';
  const hasTrades = figures.lines.length > 0;
  const date = (d: string) => formatLocalDate(d, language, dates);
  return (
    <section className="screen" data-screen-id="S34" aria-labelledby="screen-title">
      <h1 id="screen-title" className="screen-title">
        {holdingTitle(holding, t)}
      </h1>
      {cancelled && <ActionCancelled />}
      <div className="card" data-testid="holding-detail">
        <div className="asset-card-head">
          <CategoryIcon icon="chart" size="md" />
          <span>
            {t(`inv.form.${holding.form}`)} · {purityText(holding.purity, t)}
          </span>
          {figures.sold && (
            <span className="hint" data-testid="holding-state">
              {t('inv.soldState')}
            </span>
          )}
        </div>
        {figures.oversold ? (
          <p className="notice" role="note" data-testid="holding-withheld">
            {t('inv.withheld', { count: '1' })}
          </p>
        ) : (
          <dl className="facts">
            <Fact label={t('inv.held')} testId="holding-grams">
              <bdi dir="ltr">{t('inv.grams', { grams: figures.grams })}</bdi>
            </Fact>
            <Fact label={t('inv.pure')} testId="holding-pure">
              <bdi dir="ltr">{t('inv.grams', { grams: figures.pureGrams })}</bdi>
            </Fact>
            <Fact label={t('inv.costCurrency')} testId="holding-currency">
              <bdi dir="ltr">{holding.currency}</bdi>
            </Fact>
            <Fact label={t('inv.remainingCost')} testId="holding-cost">
              <AmountText money={money(figures.remainingCostMinor)} />
            </Fact>
            {figures.averageCostPerGramMinor !== null && (
              <Fact label={t('inv.avgCostPerGram')} testId="holding-average">
                <AmountText money={money(figures.averageCostPerGramMinor)} />
              </Fact>
            )}
            {held && figures.valueMinor !== null && (
              <Fact label={t('inv.value')} testId="holding-value">
                <AmountText money={money(figures.valueMinor)} />
              </Fact>
            )}
            {held && figures.unrealizedGainMinor !== null && (
              <Fact label={t('inv.unrealized')} testId="holding-unrealized">
                <AmountText money={money(figures.unrealizedGainMinor)} />
              </Fact>
            )}
            <Fact label={t('inv.realized')} testId="holding-realized">
              <AmountText money={money(figures.realizedGainMinor)} />
            </Fact>
          </dl>
        )}
        {held && (
          <>
            <ValuationStatusLine status={detail.status} testId="holding-status" />
            {figures.price && (
              <p className="hint" data-testid="holding-price-used">
                {t('inv.priceUsed', {
                  price: formatAmount(money(figures.price.priceMinor), language).text,
                  unit: t(`inv.unit.${figures.price.unit}`),
                  date: date(figures.price.date),
                })}
              </p>
            )}
          </>
        )}
        <p className="hint">{t('inv.performanceHint')}</p>
        <div className="actions">
          <Link className="button-secondary link-button" href={tradeHref('buy', holding.id)}>
            {t('inv.buyMore')}
          </Link>
          {held && (
            <Link
              className="button-secondary link-button"
              href={tradeHref('sell', holding.id)}
              data-testid="holding-sell"
            >
              {t('inv.sell')}
            </Link>
          )}
          <button
            type="button"
            className="button-secondary"
            aria-expanded={panel === 'price'}
            onClick={() => setPanel(panel === 'price' ? null : 'price')}
          >
            {t('inv.addPrice')}
          </button>
          <button
            type="button"
            className="button-secondary"
            aria-expanded={panel === 'details'}
            onClick={() => setPanel(panel === 'details' ? null : 'details')}
          >
            {t('inv.editDetails')}
          </button>
          {!hasTrades && (
            <button
              type="button"
              className="button-secondary"
              data-testid="holding-delete"
              onClick={() => confirm({ kind: 'holding' })}
            >
              {t('inv.delete')}
            </button>
          )}
        </div>
        {hasTrades && <p className="hint">{t('inv.deleteHint')}</p>}
        {problem && (
          <p className="field-error" role="alert" data-testid="holding-error">
            {t(holdingMessageOf(problem))}
          </p>
        )}
      </div>

      {panel === 'price' && <PriceForm detail={detail} onDone={() => setPanel(null)} />}
      {panel === 'details' && <DetailsForm detail={detail} onDone={() => setPanel(null)} />}

      <h2 className="card-title section-title">{t('inv.trades')}</h2>
      <ol className="card trade-list" data-testid="trades">
        {[...figures.lines].reverse().map((line) => (
          <TradeRow
            key={line.trade.id}
            detail={detail}
            trade={line.trade}
            costRemovedMinor={line.costRemovedMinor}
            realizedGainMinor={line.realizedGainMinor}
            heldAfterGrams={null}
            onVoid={() => confirm({ kind: 'trade', trade: line.trade })}
          />
        ))}
      </ol>
      {figures.voided.length > 0 && (
        <details className="card" data-testid="trades-voided">
          <summary>{t('inv.voided', { count: String(figures.voided.length) })}</summary>
          <ol className="trade-list">
            {figures.voided.map((trade) => (
              <TradeRow
                key={trade.id}
                detail={detail}
                trade={trade}
                costRemovedMinor={null}
                realizedGainMinor={null}
                heldAfterGrams={null}
              />
            ))}
          </ol>
        </details>
      )}

      <h2 className="card-title section-title">{t('inv.prices')}</h2>
      <div className="card" data-testid="prices">
        <p className="hint">{t('inv.pricesHint', { currency: holding.currency })}</p>
        {detail.prices.length === 0 ? (
          <p className="hint">{t('inv.noPrices')}</p>
        ) : (
          <ul className="plain-list">
            {detail.prices.map((price) => (
              <li key={price.id} className="row-with-action" data-testid="price-row">
                <span>
                  {date(price.date)} · <AmountText money={money(price.priceMinor)} /> /{' '}
                  {t(`inv.unit.${price.unit}`)}
                </span>
                <button
                  type="button"
                  className="button-secondary button-compact"
                  onClick={() => confirm({ kind: 'price', price })}
                >
                  {t('inv.priceDelete')}
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="hint">{t('inv.status.manual')}</p>
      </div>

      {confirming && (
        <ConfirmDialog
          message={t(
            confirming.kind === 'holding'
              ? 'inv.deleteConfirm'
              : confirming.kind === 'trade'
                ? 'inv.trade.voidConfirm'
                : 'inv.priceDeleteConfirm',
          )}
          confirmLabel={t(
            confirming.kind === 'holding'
              ? 'inv.delete'
              : confirming.kind === 'trade'
                ? 'inv.trade.void'
                : 'inv.priceDelete',
          )}
          onCancel={() => {
            setConfirming(null);
            setBound(null);
          }}
          onConfirm={() => {
            const target = confirming;
            const binding = bound;
            setConfirming(null);
            setBound(null);
            if (!binding) return;
            if (target.kind === 'holding') {
              run(
                binding.binding,
                () => deleteHolding(deps, active, holding, binding.key),
                () => router.replace(investmentsHref),
              );
            } else if (target.kind === 'trade') {
              run(binding.binding, () => voidGoldTrade(deps, active, target.trade, binding.key));
            } else {
              run(binding.binding, () => deleteGoldPrice(deps, active, target.price));
            }
          }}
        />
      )}
    </section>
  );
}

function TradeRow({
  detail,
  trade,
  costRemovedMinor,
  realizedGainMinor,
  onVoid,
}: {
  detail: HoldingDetail;
  trade: HoldingTrade;
  costRemovedMinor: number | null;
  realizedGainMinor: number | null;
  heldAfterGrams: string | null;
  onVoid?: () => void;
}) {
  const { t, language } = useLanguage();
  const dates = useDates();
  const wallet = detail.wallets[trade.walletId];
  const walletCurrency = wallet?.currency ?? detail.figures.holding.currency;
  const cash = (amountMinor: number) => ({ currency: walletCurrency, amountMinor });
  const cost = (amountMinor: number) => ({
    currency: detail.figures.holding.currency,
    amountMinor,
  });
  const voided = trade.status === 'void';
  return (
    <li className="trade-row" data-testid="trade-row" data-side={trade.side}>
      <div className="trade-row-head">
        <strong>{t(trade.side === 'buy' ? 'inv.trade.buy' : 'inv.trade.sell')}</strong>
        <span className="hint">{formatLocalDate(trade.occurredLocalDate, language, dates)}</span>
        {voided && <span className="hint">{t('inv.voidedState')}</span>}
      </div>
      <dl className="facts">
        <Fact label={t('inv.weight')} testId="trade-grams">
          <bdi dir="ltr">{t('inv.grams', { grams: trade.grams })}</bdi>
          {trade.enteredUnit !== 'g' && (
            <span className="hint">
              {' · '}
              {t('inv.trade.entered', {
                weight: trade.enteredWeight,
                unit: t(`inv.unitShort.${trade.enteredUnit}`),
              })}
            </span>
          )}
        </Fact>
        <Fact label={t('inv.trade.wallet')} testId="trade-wallet">
          {wallet ? (
            <Link href={screenHref('walletDetail', { id: wallet.id })}>{wallet.name}</Link>
          ) : (
            '—'
          )}
        </Fact>
        <Fact
          label={t(trade.side === 'buy' ? 'inv.preview.paid' : 'inv.preview.received')}
          testId="trade-cash"
        >
          <AmountText money={cash(trade.amountMinor)} />
        </Fact>
        {trade.purchase && (
          <>
            <Fact label={t('inv.priceTotal')} testId="trade-price">
              <AmountText money={cash(trade.purchase.priceMinor)} />
            </Fact>
            {trade.purchase.makingChargesMinor > 0 && (
              <Fact label={t('inv.makingCharges')} testId="trade-making">
                <AmountText money={cash(trade.purchase.makingChargesMinor)} />
              </Fact>
            )}
            {trade.purchase.taxMinor > 0 && (
              <Fact label={t('inv.tax')} testId="trade-tax">
                <AmountText money={cash(trade.purchase.taxMinor)} />
              </Fact>
            )}
            {trade.purchase.feesMinor > 0 && (
              <Fact label={t('inv.fees')} testId="trade-fees">
                <AmountText money={cash(trade.purchase.feesMinor)} />
              </Fact>
            )}
          </>
        )}
        {trade.sale && (
          <>
            <Fact label={t('inv.gross')} testId="trade-gross">
              <AmountText money={cash(trade.sale.grossMinor)} />
            </Fact>
            {trade.sale.sellingCostsMinor > 0 && (
              <Fact label={t('inv.sellingCosts')} testId="trade-selling-costs">
                <AmountText money={cash(trade.sale.sellingCostsMinor)} />
              </Fact>
            )}
          </>
        )}
        {costRemovedMinor !== null && (
          <Fact label={t('inv.trade.costRemoved')} testId="trade-cost-removed">
            <AmountText money={cost(costRemovedMinor)} />
          </Fact>
        )}
        {realizedGainMinor !== null && (
          <Fact label={t('inv.realized')} testId="trade-realized">
            <AmountText money={cost(realizedGainMinor)} />
          </Fact>
        )}
      </dl>
      {trade.conversion && (
        <p className="hint" data-testid="trade-conversion">
          {trade.conversion.rate !== null
            ? t('inv.trade.converted', {
                currency: detail.figures.holding.currency,
                amount: formatAmount(cost(trade.conversion.convertedMinor), language).text,
                rate: trade.conversion.rate,
                date: formatLocalDate(trade.conversion.rateDate, language, dates),
              })
            : t('inv.trade.convertedAmount', {
                currency: detail.figures.holding.currency,
                amount: formatAmount(cost(trade.conversion.convertedMinor), language).text,
                date: formatLocalDate(trade.conversion.rateDate, language, dates),
              })}
        </p>
      )}
      {trade.note && <p className="hint">{trade.note}</p>}
      {onVoid && !voided && (
        <button type="button" className="button-secondary button-compact" onClick={onVoid}>
          {t('inv.trade.void')}
        </button>
      )}
    </li>
  );
}

function PriceForm({ detail, onDone }: { detail: HoldingDetail; onDone: () => void }) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const toast = useToast();
  const { holding } = detail.figures;
  // EP-115: the price's id is made once per opening, so a retried save adds one price.
  const [id] = useState(() => deps.ids.newId());
  const [unit, setUnit] = useState<WeightUnit>('g');
  const [price, setPrice] = useState('');
  const [date, setDate] = useState(detail.today);
  const [note, setNote] = useState('');
  const [problem, setProblem] = useState<'price' | 'date' | HoldingIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const { save, cancelled } = useBoundSave(holding.id, setBusy);
  useFocusFirstInvalid(problem, busy);
  return (
    <form
      className="card"
      data-testid="price-form"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const priceMinor = parseGoldPrice(price, holding.currency);
        if (priceMinor === null) return setProblem('price');
        if (date === '' || date > detail.today) return setProblem('date');
        setProblem(null);
        save(
          () =>
            addGoldPrice(deps, active, id, {
              form: holding.form,
              purity: holding.purity,
              unit,
              currency: holding.currency,
              priceMinor,
              date,
              note,
            }),
          () => {
            toast.saved();
            onDone();
          },
          (error) => setProblem(holdingIssueOf(error)),
        );
      }}
    >
      <h2 className="card-title">{t('inv.addPrice')}</h2>
      {cancelled && <ActionCancelled />}
      <p className="hint">
        {t(`inv.form.${holding.form}`)} · {purityText(holding.purity, t)} ·{' '}
        <bdi dir="ltr">{holding.currency}</bdi>
      </p>
      <div className="field">
        <label className="label" htmlFor="price-unit">
          {t('inv.unit')}
        </label>
        <select
          id="price-unit"
          className="input"
          value={unit}
          onChange={(e) => setUnit(e.target.value as WeightUnit)}
        >
          {WEIGHT_UNITS.map((u) => (
            <option key={u} value={u}>
              {t(`inv.unit.${u}`)}
            </option>
          ))}
        </select>
      </div>
      <CurrencyAmountInput
        id="price-amount"
        label={t('inv.price')}
        value={price}
        currency={holding.currency}
        onChange={setPrice}
        error={problem === 'price' ? t('inv.error.price') : undefined}
      />
      <div className="field">
        <label className="label" htmlFor="price-date">
          {t('inv.priceDate')}
        </label>
        <input
          id="price-date"
          className="input"
          type="date"
          max={detail.today}
          value={date}
          aria-invalid={problem === 'date' || undefined}
          onChange={(e) => setDate(e.target.value)}
        />
        <HijriHint value={date} />
        {problem === 'date' && (
          <p className="field-error" role="alert">
            {t('inv.error.date')}
          </p>
        )}
      </div>
      <div className="field">
        <label className="label" htmlFor="price-note">
          {t('inv.note')}
        </label>
        <input
          id="price-note"
          className="input"
          maxLength={200}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </div>
      {problem && problem !== 'price' && problem !== 'date' && (
        <p className="field-error" role="alert">
          {t(holdingMessageOf(problem))}
        </p>
      )}
      <div className="actions">
        <button type="button" className="button-secondary" onClick={onDone}>
          {t('common.cancel')}
        </button>
        <button type="submit" className="button-primary" disabled={busy}>
          {t('inv.addPrice')}
        </button>
      </div>
    </form>
  );
}

function DetailsForm({ detail, onDone }: { detail: HoldingDetail; onDone: () => void }) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const toast = useToast();
  const { holding } = detail.figures;
  const [key] = useState(() => deps.ids.newId());
  const [name, setName] = useState(holding.name ?? '');
  const [note, setNote] = useState(holding.note ?? '');
  const [problem, setProblem] = useState<HoldingIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const { save, cancelled } = useBoundSave(holding.id, setBusy);
  return (
    <form
      className="card"
      data-testid="details-form"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        setProblem(null);
        save(
          () => annotateHolding(deps, active, holding, { name, note }, key),
          () => {
            toast.saved();
            onDone();
          },
          (error) => setProblem(holdingIssueOf(error)),
        );
      }}
    >
      <h2 className="card-title">{t('inv.editDetails')}</h2>
      {cancelled && <ActionCancelled />}
      <div className="field">
        <label className="label" htmlFor="holding-name">
          {t('inv.name')}
        </label>
        <input
          id="holding-name"
          className="input"
          maxLength={80}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </div>
      <div className="field">
        <label className="label" htmlFor="holding-note">
          {t('inv.note')}
        </label>
        <textarea
          id="holding-note"
          className="input"
          maxLength={500}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </div>
      {problem && (
        <p className="field-error" role="alert">
          {t(holdingMessageOf(problem))}
        </p>
      )}
      <div className="actions">
        <button type="button" className="button-secondary" onClick={onDone}>
          {t('common.cancel')}
        </button>
        <button type="submit" className="button-primary" disabled={busy}>
          {t('common.save')}
        </button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------------------------
// Buy and sell form
// ---------------------------------------------------------------------------------------------

export function TradeScreen() {
  const params = useScreenParams('holdingTrade');
  const malformed = useMalformedId('holdingTrade');
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const instance = useFormInstance();
  const side = params.side === 'sell' ? 'sell' : 'buy';
  const id = params.id ?? null;
  const loaded = useQuery({
    queryKey: ['investments', 'trade', side, id ?? 'new', instance],
    queryFn: () => openTradeEditor(deps, active, { side, holdingId: id }),
    staleTime: Infinity,
    gcTime: 0,
    retry: (count, error) => !(error instanceof TradeEditorNotFound) && count < 2,
  });
  if (malformed || (loaded.isError && loaded.error instanceof TradeEditorNotFound)) {
    return <HoldingNotFound />;
  }
  if (loaded.isPending) return <p role="status">{t('common.loading')}</p>;
  if (loaded.isError) {
    return (
      <section className="screen" data-screen-id="S34">
        <h1 className="screen-title">{t(side === 'buy' ? 'inv.buyTitle' : 'inv.sellTitle')}</h1>
        <ScreenError message={t('error.generic')} onRetry={() => void loaded.refetch()} />
      </section>
    );
  }
  // EP-109: keyed by the address, so a refresh keeps what was typed and the ids it opened with.
  return <TradeFormView key={`${side}:${id ?? 'new'}`} editor={loaded.data} />;
}

const FIELD_IDS: Record<TradeField, string> = {
  purity: 'trade-purity',
  weight: 'trade-weight',
  wallet: 'trade-wallet',
  date: 'trade-date',
  price: 'trade-price',
  makingCharges: 'trade-making',
  tax: 'trade-tax',
  fees: 'trade-fees',
  gross: 'trade-gross',
  sellingCosts: 'trade-selling-costs',
  rate: 'trade-rate',
  rateDate: 'trade-rate-date',
  converted: 'trade-converted',
  oversold: 'trade-weight',
};

function TradeFormView({ editor: loaded }: { editor: TradeEditor }) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const toast = useToast();
  const router = useRouter();
  // EP-109, EP-115: the ids and key the form opened with stay with what is typed.
  const [ids] = useState(loaded.ids);
  const editor: TradeEditor = { ...loaded, ids };
  const [form, setForm] = useState<TradeForm>(loaded.form);
  const [problem, setProblem] = useState<TradeField | HoldingIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const { save, cancelled } = useBoundSave(ids.holdingId, setBusy);
  useFocusFirstInvalid(problem, busy);
  const set = (changes: Partial<TradeForm>) => setForm((f) => ({ ...f, ...changes }));
  const buying = editor.side === 'buy';
  const currency = tradeCurrency(editor, form);
  const wallet = tradeWallet(editor, form);
  const walletCurrency = wallet?.currency ?? currency;
  const converting = tradeNeedsConversion(editor, form);
  const preview = tradePreview(editor, form);
  const fieldError = (field: TradeField) =>
    problem === field ? (
      <p className="field-error" role="alert">
        {t(tradeFieldMessage(field))}
      </p>
    ) : null;
  const invalid = (field: TradeField) => problem === field || undefined;
  const title = buying ? t('inv.buyTitle') : t('inv.sellTitle');
  return (
    <section className="screen" data-screen-id="S34" aria-labelledby="screen-title">
      <h1 id="screen-title" className="screen-title">
        {title}
      </h1>
      {editor.holding && (
        <p className="hint" data-testid="trade-holding">
          <Link href={holdingHref(editor.holding.id)}>{holdingTitle(editor.holding, t)}</Link>
          {!buying && <> · {t('inv.heldNow', { grams: editor.heldGrams })}</>}
        </p>
      )}
      {cancelled && <ActionCancelled />}
      <form
        className="form-column"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          const first = tradeFormProblem(editor, form);
          if (first) {
            setProblem(first);
            return;
          }
          setProblem(null);
          save(
            () => saveTrade(deps, active, editor, form),
            (trade) => {
              toast.saved();
              // Opened from its holding (Buy more, Sell): back to it, so the holding is not in
              // the history twice; a new holding replaces the form.
              if (editor.holding?.id === trade.holdingId) router.back();
              else router.replace(holdingHref(trade.holdingId));
            },
            (error) =>
              setProblem(error instanceof TradeFormInvalid ? error.field : holdingIssueOf(error)),
          );
        }}
      >
        {editor.holding === null && (
          <>
            <div className="field">
              <label className="label" htmlFor="trade-name">
                {t('inv.name')}
              </label>
              <input
                id="trade-name"
                className="input"
                maxLength={80}
                value={form.name}
                onChange={(e) => set({ name: e.target.value })}
              />
            </div>
            <div className="field">
              <span className="label" id="trade-form-label">
                {t('inv.form')}
              </span>
              <SegmentedControl
                labelledBy="trade-form-label"
                wrap
                value={form.form}
                onChange={(value: GoldForm) => set({ form: value })}
                options={GOLD_FORMS.map((f) => ({ value: f, label: t(`inv.form.${f}`) }))}
              />
            </div>
            <fieldset className="field">
              <legend className="label">{t('inv.purity')}</legend>
              <SegmentedControl
                label={t('inv.purity')}
                value={form.purityKind}
                onChange={(value: 'karat' | 'fineness') => set({ purityKind: value })}
                options={[
                  { value: 'karat', label: t('inv.purity.karat') },
                  { value: 'fineness', label: t('inv.purity.fineness') },
                ]}
              />
              {form.purityKind === 'karat' ? (
                <>
                  <label className="label" htmlFor="trade-purity">
                    {t('inv.purity.karat')}
                  </label>
                  <input
                    id="trade-purity"
                    className="input"
                    dir="ltr"
                    inputMode="numeric"
                    list="trade-karats"
                    value={form.karat}
                    aria-invalid={invalid('purity')}
                    aria-describedby="trade-purity-hint"
                    onChange={(e) => set({ karat: e.target.value })}
                  />
                  <datalist id="trade-karats">
                    {['24', '22', '21', '18'].map((k) => (
                      <option key={k} value={k} />
                    ))}
                  </datalist>
                  <p className="hint" id="trade-purity-hint">
                    {t('inv.karatHint')}
                  </p>
                </>
              ) : (
                <>
                  <label className="label" htmlFor="trade-purity">
                    {t('inv.purity.fineness')}
                  </label>
                  <input
                    id="trade-purity"
                    className="input"
                    dir="ltr"
                    inputMode="decimal"
                    value={form.fineness}
                    aria-invalid={invalid('purity')}
                    aria-describedby="trade-purity-hint"
                    onChange={(e) => set({ fineness: e.target.value })}
                  />
                  <p className="hint" id="trade-purity-hint">
                    {t('inv.finenessHint')}
                  </p>
                </>
              )}
              {fieldError('purity')}
            </fieldset>
            <div className="field">
              <label className="label" htmlFor="trade-currency">
                {t('inv.costCurrency')}
              </label>
              <select
                id="trade-currency"
                className="input"
                value={form.currency}
                onChange={(e) => set({ currency: e.target.value as CurrencyCode })}
              >
                {editor.currencies.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </>
        )}
        <div className="field">
          <label className="label" htmlFor="trade-weight">
            {t('inv.weight')}
          </label>
          <div className="input-with-unit">
            <input
              id="trade-weight"
              className="input"
              dir="ltr"
              inputMode="decimal"
              value={form.weight}
              aria-invalid={invalid('weight') ?? invalid('oversold')}
              onChange={(e) => set({ weight: e.target.value })}
            />
            <select
              className="input"
              aria-label={t('inv.unit')}
              data-testid="trade-unit"
              value={form.unit}
              onChange={(e) => set({ unit: e.target.value as WeightUnit })}
            >
              {WEIGHT_UNITS.map((u) => (
                <option key={u} value={u}>
                  {t(`inv.unit.${u}`)}
                </option>
              ))}
            </select>
          </div>
          {fieldError('weight')}
          {fieldError('oversold')}
        </div>
        <div className="field">
          <label className="label" htmlFor="trade-wallet">
            {t('inv.wallet')}
          </label>
          <select
            id="trade-wallet"
            className="input"
            value={form.walletId}
            aria-invalid={invalid('wallet')}
            onChange={(e) => set({ walletId: e.target.value })}
          >
            <option value="" disabled>
              —
            </option>
            {editor.wallets.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name} {w.currency}
              </option>
            ))}
          </select>
          {fieldError('wallet')}
        </div>
        <div className="field">
          <label className="label" htmlFor="trade-date">
            {t('inv.date')}
          </label>
          <input
            id="trade-date"
            className="input"
            type="date"
            max={editor.today}
            value={form.date}
            aria-invalid={invalid('date')}
            onChange={(e) => set({ date: e.target.value })}
          />
          <HijriHint value={form.date} />
          {fieldError('date')}
        </div>
        {buying ? (
          <>
            <CurrencyAmountInput
              id="trade-price"
              label={t('inv.priceTotal')}
              value={form.price}
              currency={walletCurrency}
              onChange={(price) => set({ price })}
              error={problem === 'price' ? t('inv.error.amount') : undefined}
            />
            <CurrencyAmountInput
              id="trade-making"
              label={t('inv.makingCharges')}
              value={form.makingCharges}
              currency={walletCurrency}
              onChange={(makingCharges) => set({ makingCharges })}
              error={problem === 'makingCharges' ? t('inv.error.optionalAmount') : undefined}
            />
            <CurrencyAmountInput
              id="trade-tax"
              label={t('inv.tax')}
              value={form.tax}
              currency={walletCurrency}
              onChange={(tax) => set({ tax })}
              error={problem === 'tax' ? t('inv.error.optionalAmount') : undefined}
            />
            <CurrencyAmountInput
              id="trade-fees"
              label={t('inv.fees')}
              value={form.fees}
              currency={walletCurrency}
              onChange={(fees) => set({ fees })}
              error={problem === 'fees' ? t('inv.error.optionalAmount') : undefined}
            />
            <p className="hint">{t('inv.chargesHint')}</p>
          </>
        ) : (
          <>
            <CurrencyAmountInput
              id="trade-gross"
              label={t('inv.gross')}
              value={form.gross}
              currency={walletCurrency}
              onChange={(gross) => set({ gross })}
              error={problem === 'gross' ? t('inv.error.amount') : undefined}
            />
            <CurrencyAmountInput
              id="trade-selling-costs"
              label={t('inv.sellingCosts')}
              value={form.sellingCosts}
              currency={walletCurrency}
              onChange={(sellingCosts) => set({ sellingCosts })}
              error={problem === 'sellingCosts' ? t('inv.error.sellingCosts') : undefined}
            />
            <p className="hint">{t('inv.sellingCostsHint')}</p>
          </>
        )}
        {converting && (
          <fieldset className="field" data-testid="trade-conversion">
            <legend className="label">{t('inv.conversion', { currency })}</legend>
            <p className="hint">{t('inv.conversionHint', { wallet: walletCurrency, currency })}</p>
            <SegmentedControl
              label={t('inv.conversion', { currency })}
              value={form.conversionMode}
              onChange={(value: 'rate' | 'amount') => set({ conversionMode: value })}
              options={[
                { value: 'rate', label: t('inv.conversion.rate') },
                { value: 'amount', label: t('inv.conversion.amount', { currency }) },
              ]}
            />
            {form.conversionMode === 'rate' ? (
              <>
                <label className="label" htmlFor="trade-rate">
                  {t('inv.rate', { currency, wallet: walletCurrency })}
                </label>
                <input
                  id="trade-rate"
                  className="input"
                  dir="ltr"
                  inputMode="decimal"
                  value={form.rate}
                  aria-invalid={invalid('rate')}
                  onChange={(e) => set({ rate: e.target.value })}
                />
                {fieldError('rate')}
              </>
            ) : (
              <CurrencyAmountInput
                id="trade-converted"
                label={t('inv.conversion.amount', { currency })}
                value={form.converted}
                currency={currency}
                onChange={(converted) => set({ converted })}
                error={problem === 'converted' ? t('inv.error.converted') : undefined}
              />
            )}
            <label className="label" htmlFor="trade-rate-date">
              {t('inv.rateDate')}
            </label>
            <input
              id="trade-rate-date"
              className="input"
              type="date"
              max={editor.today}
              value={form.rateDate}
              aria-invalid={invalid('rateDate')}
              onChange={(e) => set({ rateDate: e.target.value })}
            />
            {fieldError('rateDate')}
          </fieldset>
        )}
        <div className="field">
          <label className="label" htmlFor="trade-note">
            {t('inv.note')}
          </label>
          <input
            id="trade-note"
            className="input"
            maxLength={500}
            value={form.note}
            onChange={(e) => set({ note: e.target.value })}
          />
        </div>
        <div className="card preview" data-testid="trade-preview" aria-live="polite">
          <dl className="facts">
            <Fact
              label={t(buying ? 'inv.preview.paid' : 'inv.preview.received')}
              testId="preview-cash"
            >
              {preview.cashMinor === null ? (
                '—'
              ) : (
                <AmountText money={{ currency: walletCurrency, amountMinor: preview.cashMinor }} />
              )}
            </Fact>
            {converting && preview.costMinor !== null && (
              <Fact
                label={t(buying ? 'inv.preview.cost' : 'inv.preview.proceeds', { currency })}
                testId="preview-cost"
              >
                <AmountText money={{ currency, amountMinor: preview.costMinor }} />
              </Fact>
            )}
            {preview.costRemovedMinor !== null && (
              <Fact label={t('inv.trade.costRemoved')} testId="preview-cost-removed">
                <AmountText money={{ currency, amountMinor: preview.costRemovedMinor }} />
              </Fact>
            )}
            {preview.realizedGainMinor !== null && (
              <Fact label={t('inv.realized')} testId="preview-realized">
                <AmountText money={{ currency, amountMinor: preview.realizedGainMinor }} />
              </Fact>
            )}
            {preview.heldAfterGrams !== null && (
              <Fact label={t('inv.trade.heldAfter')} testId="preview-held-after">
                <bdi dir="ltr">{t('inv.grams', { grams: preview.heldAfterGrams })}</bdi>
              </Fact>
            )}
          </dl>
          <p className="hint">{t('inv.preview.note')}</p>
        </div>
        {problem && !(problem in FIELD_IDS) && (
          <p className="field-error" role="alert" data-testid="trade-error">
            {t(holdingMessageOf(problem as HoldingIssue))}
          </p>
        )}
        <div className="actions">
          <button type="button" className="button-secondary" onClick={() => router.back()}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="button-primary" disabled={busy}>
            {t(buying ? 'inv.save.buy' : 'inv.save.sell')}
          </button>
        </div>
      </form>
    </section>
  );
}
