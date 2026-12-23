// EP-043 PR D (ADR-023, ADR-031; owner, 2026-12-22): S34 Investments, a gold holding and its buy
// and sell form on Android. A trade moves cash only through its holding command, never income or
// expense; a correction voids the trade and it is entered again. Prices are manual and dated, and
// post nothing. Value and unrealized gain cover only what has a valuation, and say so.
import {
  addGoldPrice,
  annotateHolding,
  deleteGoldPrice,
  deleteHolding,
  holdingDetail,
  holdingIssueOf,
  investmentsOverview,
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
  type HoldingRow,
  type HoldingTotals,
  type InvestmentWalletRow,
  type InvestmentWalletTotals,
  type TradeEditor,
  type TradeField,
  type TradeForm,
  type ValuationStatus,
} from '@expense-planner/application';
import type { CurrencyCode, HoldingTrade, WeightUnit } from '@expense-planner/contracts';
import { RADIUS, SPACE, TYPE, formatAmount, formatLocalDate } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { useServices } from '../app-state/AppProvider.tsx';
import { useFormInstance } from '../app-state/useFormInstance.ts';
import { AlertText } from '../components/AlertText.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { ChoiceList } from '../components/ChoiceList.tsx';
import { DateField } from '../components/DateField.tsx';
import { Field } from '../components/Field.tsx';
import { RecordRow } from '../components/ListRows.tsx';
import { Screen } from '../components/Screen.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { Text } from '../components/Text.tsx';
import { useToast } from '../components/Toast.tsx';
import { CategoryIcon, EmptyState } from '../components/premium.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDates } from '../language/useDates.ts';
import { useTheme } from '../theme/useTheme.ts';
import {
  GOLD_FORMS,
  TRADE_FIELDS,
  WEIGHT_UNITS,
  holdingMessageOf,
  holdingRoute,
  holdingTitle,
  purityText,
  statusText,
  tradeFieldMessage,
  tradeRoute,
} from './parts.ts';

export function FactLine({
  label,
  children,
  testID,
}: {
  label: string;
  children: ReactNode;
  testID?: string;
}) {
  const colors = useTheme();
  return (
    <View style={styles.inline} testID={testID}>
      <Text style={[styles.caption, { color: colors.textMuted }]}>{label}</Text>
      {typeof children === 'string' ? (
        <Text style={{ color: colors.text }}>{children}</Text>
      ) : (
        children
      )}
    </View>
  );
}

/** Q2 (owner, 2026-12-22): a valuation's age, always with its date. Display only. */
export function StatusLine({
  status,
  testID,
  add,
}: {
  status: ValuationStatus;
  testID: string;
  add?: { label: string; onPress: () => void } | undefined;
}) {
  const { t, language } = useLanguage();
  const dates = useDates();
  const colors = useTheme();
  const text = statusText(status, t, language, dates);
  return (
    <View style={styles.status} testID={testID}>
      {status.kind === 'outdated' ? (
        <AlertText style={{ color: colors.warning }}>{text}</AlertText>
      ) : (
        <Text style={[styles.caption, { color: colors.textMuted }]}>{text}</Text>
      )}
      {status.kind === 'unavailable' && add && (
        <Button kind="secondary" size="compact" label={add.label} onPress={add.onPress} />
      )}
    </View>
  );
}

export function GoldTotalsCard({ total }: { total: HoldingTotals }) {
  const { t } = useLanguage();
  const colors = useTheme();
  const money = (amountMinor: number) => ({ currency: total.currency, amountMinor });
  const counted = t('inv.valuedCount', {
    valued: String(total.valued),
    count: String(total.count),
  });
  return (
    <Card title={t('inv.goldTotals', { currency: total.currency })}>
      <View testID={`gold-totals-${total.currency}`} style={styles.stack}>
        <FactLine label={t('inv.remainingCost')} testID="gold-total-cost">
          <AmountText money={money(total.remainingCostMinor)} />
        </FactLine>
        <FactLine label={`${t('inv.value')} · ${counted}`} testID="gold-total-value">
          {total.valued === 0 ? (
            t('inv.status.unavailable')
          ) : (
            <AmountText money={money(total.valueMinor)} />
          )}
        </FactLine>
        {total.valued > 0 && (
          <FactLine label={t('inv.unrealized')} testID="gold-total-unrealized">
            <AmountText money={money(total.unrealizedGainMinor)} />
          </FactLine>
        )}
        <FactLine label={t('inv.realized')} testID="gold-total-realized">
          <AmountText money={money(total.realizedGainMinor)} />
        </FactLine>
        {total.valued < total.count && (
          <AlertText style={{ color: colors.warning }} testID="gold-total-incomplete">
            {t('inv.incomplete', { valued: String(total.valued), count: String(total.count) })}
          </AlertText>
        )}
        {total.withheld > 0 && (
          <AlertText style={{ color: colors.warning }} testID="gold-total-withheld">
            {t('inv.withheld', { count: String(total.withheld) })}
          </AlertText>
        )}
        <Text style={[styles.caption, { color: colors.textMuted }]}>
          {t('inv.performanceHint')}
        </Text>
      </View>
    </Card>
  );
}

export function WalletTotalsCard({ total }: { total: InvestmentWalletTotals }) {
  const { t } = useLanguage();
  const colors = useTheme();
  const money = (amountMinor: number) => ({ currency: total.costCurrency, amountMinor });
  const counted = t('inv.valuedCount', {
    valued: String(total.valued),
    count: String(total.count),
  });
  return (
    <Card title={t('inv.walletTotals', { currency: total.costCurrency })}>
      <View testID={`wallet-inv-totals-${total.costCurrency}`} style={styles.stack}>
        <FactLine label={t('inv.cost')} testID="wallet-inv-total-cost">
          <AmountText money={money(total.costMinor)} />
        </FactLine>
        <FactLine label={`${t('inv.valueKnownPart')} · ${counted}`} testID="wallet-inv-total-value">
          {total.valued === 0 ? (
            t('inv.status.unavailable')
          ) : (
            <AmountText money={money(total.valueMinor)} />
          )}
        </FactLine>
        {total.valued > 0 && (
          <FactLine label={t('inv.unrealized')} testID="wallet-inv-total-unrealized">
            <AmountText money={money(total.unrealizedGainMinor)} />
          </FactLine>
        )}
        <FactLine label={t('inv.realized')} testID="wallet-inv-total-realized">
          <AmountText money={money(total.realizedGainMinor)} />
        </FactLine>
        {total.valued < total.count && (
          <AlertText style={{ color: colors.warning }} testID="wallet-inv-total-incomplete">
            {t('inv.incomplete', { valued: String(total.valued), count: String(total.count) })}
          </AlertText>
        )}
        {total.uncosted > 0 && (
          <Text style={[styles.caption, { color: colors.textMuted }]}>{t('inv.uncostedHint')}</Text>
        )}
        {total.incompleteGains && (
          <Text style={[styles.caption, { color: colors.textMuted }]}>
            {t('inv.incompleteGains')}
          </Text>
        )}
      </View>
    </Card>
  );
}

export function HoldingListRow({ row }: { row: HoldingRow }) {
  const { t, language } = useLanguage();
  const dates = useDates();
  const router = useRouter();
  const meta = row.sold
    ? [t('inv.soldState')]
    : [
        `${t('inv.held')}: ${t('inv.grams', { grams: row.grams })}`,
        `${t('inv.remainingCost')}: ${formatAmount({ currency: row.holding.currency, amountMinor: row.remainingCostMinor }, language).text}`,
        statusText(row.status, t, language, dates),
      ];
  return (
    <RecordRow
      icon={<CategoryIcon icon="chart" />}
      title={holdingTitle(row.holding, t)}
      amount={
        !row.sold && row.valueMinor !== null ? (
          <AmountText money={{ currency: row.holding.currency, amountMinor: row.valueMinor }} />
        ) : undefined
      }
      meta={meta}
      onPress={() => router.push(holdingRoute(row.holding.id))}
      testID={`holding-row-${holdingTitle(row.holding, t)}`}
    />
  );
}

export function InvestmentWalletListRow({ row }: { row: InvestmentWalletRow }) {
  const { t, language } = useLanguage();
  const dates = useDates();
  const router = useRouter();
  const period = row.period;
  const meta: string[] = [];
  if (period) {
    meta.push(
      `${t('inv.cost')}: ${formatAmount({ currency: period.costCurrency, amountMinor: period.costMinor }, language).text}`,
    );
    if (row.costedValueMinor !== null) {
      meta.push(
        `${t('inv.valueKnownPart')}: ${formatAmount({ currency: period.costCurrency, amountMinor: row.costedValueMinor }, language).text}`,
      );
    }
    if (period.uncostedMinor > 0) {
      meta.push(
        `${t('inv.uncosted')}: ${formatAmount({ currency: row.wallet.currency, amountMinor: period.uncostedMinor }, language).text}`,
      );
    }
  }
  if (row.tracking) meta.push(statusText(row.status, t, language, dates));
  return (
    <RecordRow
      icon={<CategoryIcon icon="wallets" />}
      title={row.wallet.name}
      amount={
        period ? (
          <AmountText
            money={{
              currency: row.wallet.currency,
              amountMinor: period.costedMinor + period.uncostedMinor,
            }}
          />
        ) : undefined
      }
      meta={meta}
      onPress={() => router.push(`/wallets/${row.wallet.id}`)}
      testID={`inv-wallet-row-${row.wallet.name}`}
    />
  );
}

/** S34 (EP-043) on the More stack. */
export function InvestmentsScreen() {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const [showSold, setShowSold] = useState(false);
  const view = useQuery({
    queryKey: ['investments', 'overview'],
    queryFn: () => investmentsOverview(deps, active),
  });
  const data = view.data;
  const empty =
    data !== undefined &&
    data.holdings.length === 0 &&
    data.sold.length === 0 &&
    data.wallets.length === 0;
  const buy = (
    <Button
      label={t('inv.buyGold')}
      onPress={() => router.push(tradeRoute('buy'))}
      testID="inv-buy-gold"
    />
  );
  return (
    <Screen title={t('screen.S34')} testID="screen-S34">
      <Text style={{ color: colors.textMuted }}>{t('inv.hint')}</Text>
      {data && !empty && <View style={styles.actions}>{buy}</View>}
      {view.isPending ? (
        <Text style={{ color: colors.text }}>{t('common.loading')}</Text>
      ) : view.isError ? (
        <ScreenError message={t('error.generic')} onRetry={() => void view.refetch()} />
      ) : empty ? (
        <View testID="investments-empty">
          <EmptyState icon="chart" title={t('inv.empty')} text={t('inv.emptyHint')} action={buy} />
        </View>
      ) : (
        <>
          <Text accessibilityRole="header" style={[styles.heading, { color: colors.text }]}>
            {t('inv.gold')}
          </Text>
          {data!.holdingTotals.map((total) => (
            <GoldTotalsCard key={total.currency} total={total} />
          ))}
          {data!.holdings.map((row) => (
            <HoldingListRow key={row.holding.id} row={row} />
          ))}
          {data!.sold.length > 0 && (
            <>
              <Button
                kind="secondary"
                label={`${showSold ? '▾' : '▸'} ${t('inv.sold', { count: String(data!.sold.length) })}`}
                expanded={showSold}
                onPress={() => setShowSold(!showSold)}
                testID="holdings-sold"
              />
              {showSold &&
                data!.sold.map((row) => <HoldingListRow key={row.holding.id} row={row} />)}
            </>
          )}
          <Text accessibilityRole="header" style={[styles.heading, { color: colors.text }]}>
            {t('inv.wallets')}
          </Text>
          {data!.wallets.length === 0 ? (
            <Text style={{ color: colors.textMuted }} testID="inv-wallets-empty">
              {t('inv.walletsHint')}
            </Text>
          ) : (
            <>
              {data!.walletTotals.map((total) => (
                <WalletTotalsCard key={total.costCurrency} total={total} />
              ))}
              {data!.wallets.map((row) => (
                <InvestmentWalletListRow key={row.wallet.id} row={row} />
              ))}
            </>
          )}
          <Text style={[styles.caption, { color: colors.textMuted }]}>
            {t('inv.status.manual')}
          </Text>
        </>
      )}
    </Screen>
  );
}

// ---------------------------------------------------------------------------------------------
// Holding detail
// ---------------------------------------------------------------------------------------------

/** A gold holding, above the tabs (a stack route of its own, ADR-047). */
export function HoldingDetailScreen({ id }: { id: string }) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const detail = useQuery({
    queryKey: ['investments', 'holding', id],
    queryFn: () => holdingDetail(deps, active, id),
  });
  if (detail.isPending) return <Screen title={t('common.loading')}>{null}</Screen>;
  if (detail.isError || detail.data === null) {
    return (
      <Screen title={t('inv.holding')} testID="screen-S34-holding">
        <ScreenError message={t('inv.error.notFound')} onRetry={() => void detail.refetch()} />
      </Screen>
    );
  }
  return <HoldingView detail={detail.data} />;
}

function HoldingView({ detail }: { detail: HoldingDetail }) {
  const { deps, active } = useServices();
  const { t, language } = useLanguage();
  const dates = useDates();
  const colors = useTheme();
  const router = useRouter();
  const { figures } = detail;
  const { holding } = figures;
  const money = (amountMinor: number) => ({ currency: holding.currency, amountMinor });
  const [panel, setPanel] = useState<'price' | 'details' | null>(null);
  const [problem, setProblem] = useState<HoldingIssue | null>(null);
  const [showVoided, setShowVoided] = useState(false);
  const held = figures.grams !== '0';
  const date = (d: string) => formatLocalDate(d, language, dates);
  const run = (work: () => Promise<unknown>) => {
    setProblem(null);
    work().catch((error: unknown) => setProblem(holdingIssueOf(error)));
  };
  const confirm = (message: string, label: string, work: () => Promise<unknown>) =>
    Alert.alert(message, undefined, [
      { text: t('common.cancel'), style: 'cancel' },
      { text: label, style: 'destructive', onPress: () => run(work) },
    ]);
  return (
    <Screen title={holdingTitle(holding, t)} testID="screen-S34-holding">
      <Card>
        <View style={styles.stack}>
          <View style={styles.head}>
            <CategoryIcon icon="chart" />
            <Text style={{ color: colors.text }}>
              {`${t(`inv.form.${holding.form}`)} · ${purityText(holding.purity, t)}`}
            </Text>
            {figures.sold && (
              <Text style={[styles.bold, { color: colors.textMuted }]} testID="holding-state">
                {t('inv.soldState')}
              </Text>
            )}
          </View>
          {figures.oversold ? (
            <AlertText style={{ color: colors.warning }} testID="holding-withheld">
              {t('inv.withheld', { count: '1' })}
            </AlertText>
          ) : (
            <>
              <FactLine label={t('inv.held')} testID="holding-grams">
                {t('inv.grams', { grams: figures.grams })}
              </FactLine>
              <FactLine label={t('inv.pure')} testID="holding-pure">
                {t('inv.grams', { grams: figures.pureGrams })}
              </FactLine>
              <FactLine label={t('inv.costCurrency')}>{holding.currency}</FactLine>
              <FactLine label={t('inv.remainingCost')} testID="holding-cost">
                <AmountText money={money(figures.remainingCostMinor)} />
              </FactLine>
              {figures.averageCostPerGramMinor !== null && (
                <FactLine label={t('inv.avgCostPerGram')} testID="holding-average">
                  <AmountText money={money(figures.averageCostPerGramMinor)} />
                </FactLine>
              )}
              {held && figures.valueMinor !== null && (
                <FactLine label={t('inv.value')} testID="holding-value">
                  <AmountText money={money(figures.valueMinor)} />
                </FactLine>
              )}
              {held && figures.unrealizedGainMinor !== null && (
                <FactLine label={t('inv.unrealized')} testID="holding-unrealized">
                  <AmountText money={money(figures.unrealizedGainMinor)} />
                </FactLine>
              )}
              <FactLine label={t('inv.realized')} testID="holding-realized">
                <AmountText money={money(figures.realizedGainMinor)} />
              </FactLine>
            </>
          )}
          {held && <StatusLine status={detail.status} testID="holding-status" />}
          {held && figures.price && (
            <Text style={[styles.caption, { color: colors.textMuted }]}>
              {t('inv.priceUsed', {
                price: formatAmount(money(figures.price.priceMinor), language).text,
                unit: t(`inv.unit.${figures.price.unit}`),
                date: date(figures.price.date),
              })}
            </Text>
          )}
          <Text style={[styles.caption, { color: colors.textMuted }]}>
            {t('inv.performanceHint')}
          </Text>
        </View>
      </Card>
      {problem !== null && (
        <AlertText style={{ color: colors.expense }} testID="holding-error">
          {t(holdingMessageOf(problem))}
        </AlertText>
      )}
      <View style={styles.actions}>
        <Button
          kind="secondary"
          label={t('inv.buyMore')}
          onPress={() => router.push(tradeRoute('buy', holding.id))}
          testID="holding-buy"
        />
        {held && (
          <Button
            kind="secondary"
            label={t('inv.sell')}
            onPress={() => router.push(tradeRoute('sell', holding.id))}
            testID="holding-sell"
          />
        )}
        <Button
          kind="secondary"
          label={t('inv.addPrice')}
          expanded={panel === 'price'}
          onPress={() => setPanel(panel === 'price' ? null : 'price')}
          testID="holding-add-price"
        />
        <Button
          kind="secondary"
          label={t('inv.editDetails')}
          expanded={panel === 'details'}
          onPress={() => setPanel(panel === 'details' ? null : 'details')}
          testID="holding-edit"
        />
        {figures.lines.length === 0 && (
          <Button
            kind="secondary"
            label={t('inv.delete')}
            testID="holding-delete"
            onPress={() => {
              const key = deps.ids.newId();
              confirm(t('inv.deleteConfirm'), t('inv.delete'), async () => {
                await deleteHolding(deps, active, holding, key);
                router.back();
              });
            }}
          />
        )}
      </View>
      {figures.lines.length > 0 && (
        <Text style={[styles.caption, { color: colors.textMuted }]}>{t('inv.deleteHint')}</Text>
      )}
      {panel === 'price' && <PriceForm detail={detail} onDone={() => setPanel(null)} />}
      {panel === 'details' && <DetailsForm detail={detail} onDone={() => setPanel(null)} />}

      <Card title={t('inv.trades')}>
        {[...figures.lines].reverse().map((line) => (
          <TradeRowView
            key={line.trade.id}
            detail={detail}
            trade={line.trade}
            costRemovedMinor={line.costRemovedMinor}
            realizedGainMinor={line.realizedGainMinor}
            onVoid={() => {
              const key = deps.ids.newId();
              confirm(t('inv.trade.voidConfirm'), t('inv.trade.void'), () =>
                voidGoldTrade(deps, active, line.trade, key),
              );
            }}
          />
        ))}
        {figures.voided.length > 0 && (
          <>
            <Button
              kind="secondary"
              size="compact"
              label={`${showVoided ? '▾' : '▸'} ${t('inv.voided', { count: String(figures.voided.length) })}`}
              expanded={showVoided}
              onPress={() => setShowVoided(!showVoided)}
              testID="trades-voided"
            />
            {showVoided &&
              figures.voided.map((trade) => (
                <TradeRowView
                  key={trade.id}
                  detail={detail}
                  trade={trade}
                  costRemovedMinor={null}
                  realizedGainMinor={null}
                />
              ))}
          </>
        )}
      </Card>

      <Card title={t('inv.prices')}>
        <Text style={[styles.caption, { color: colors.textMuted }]}>
          {t('inv.pricesHint', { currency: holding.currency })}
        </Text>
        {detail.prices.length === 0 ? (
          <Text style={{ color: colors.textMuted }}>{t('inv.noPrices')}</Text>
        ) : (
          detail.prices.map((price) => (
            <View
              key={price.id}
              style={[styles.row, { borderColor: colors.border }]}
              testID="price-row"
            >
              <View style={styles.inline}>
                <Text style={{ color: colors.text }}>
                  {`${date(price.date)} · ${t(`inv.unit.${price.unit}`)}`}
                </Text>
                <AmountText money={money(price.priceMinor)} />
              </View>
              <Button
                kind="secondary"
                size="compact"
                label={t('inv.priceDelete')}
                onPress={() =>
                  confirm(t('inv.priceDeleteConfirm'), t('inv.priceDelete'), () =>
                    deleteGoldPrice(deps, active, price),
                  )
                }
              />
            </View>
          ))
        )}
        <Text style={[styles.caption, { color: colors.textMuted }]}>{t('inv.status.manual')}</Text>
      </Card>
    </Screen>
  );
}

function TradeRowView({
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
  onVoid?: () => void;
}) {
  const { t, language } = useLanguage();
  const dates = useDates();
  const colors = useTheme();
  const router = useRouter();
  const wallet = detail.wallets[trade.walletId];
  const costCurrency = detail.figures.holding.currency;
  const walletCurrency = wallet?.currency ?? costCurrency;
  const cash = (amountMinor: number) => ({ currency: walletCurrency, amountMinor });
  const cost = (amountMinor: number) => ({ currency: costCurrency, amountMinor });
  const voided = trade.status === 'void';
  return (
    <View style={[styles.row, { borderColor: colors.border }]} testID={`trade-row-${trade.side}`}>
      <View style={styles.head}>
        <Text style={[styles.bold, { color: colors.text }]}>
          {t(trade.side === 'buy' ? 'inv.trade.buy' : 'inv.trade.sell')}
        </Text>
        <Text style={{ color: colors.textMuted }}>
          {formatLocalDate(trade.occurredLocalDate, language, dates)}
        </Text>
        {voided && <Text style={{ color: colors.textMuted }}>{t('inv.voidedState')}</Text>}
      </View>
      <FactLine label={t('inv.weight')} testID="trade-grams">
        {trade.enteredUnit === 'g'
          ? t('inv.grams', { grams: trade.grams })
          : `${t('inv.grams', { grams: trade.grams })} · ${t('inv.trade.entered', {
              weight: trade.enteredWeight,
              unit: t(`inv.unitShort.${trade.enteredUnit}`),
            })}`}
      </FactLine>
      <FactLine label={t(trade.side === 'buy' ? 'inv.preview.paid' : 'inv.preview.received')}>
        <AmountText money={cash(trade.amountMinor)} />
      </FactLine>
      {trade.purchase && (
        <>
          <FactLine label={t('inv.priceTotal')}>
            <AmountText money={cash(trade.purchase.priceMinor)} />
          </FactLine>
          {trade.purchase.makingChargesMinor > 0 && (
            <FactLine label={t('inv.makingCharges')}>
              <AmountText money={cash(trade.purchase.makingChargesMinor)} />
            </FactLine>
          )}
          {trade.purchase.taxMinor > 0 && (
            <FactLine label={t('inv.tax')}>
              <AmountText money={cash(trade.purchase.taxMinor)} />
            </FactLine>
          )}
          {trade.purchase.feesMinor > 0 && (
            <FactLine label={t('inv.fees')}>
              <AmountText money={cash(trade.purchase.feesMinor)} />
            </FactLine>
          )}
        </>
      )}
      {trade.sale && (
        <>
          <FactLine label={t('inv.gross')}>
            <AmountText money={cash(trade.sale.grossMinor)} />
          </FactLine>
          {trade.sale.sellingCostsMinor > 0 && (
            <FactLine label={t('inv.sellingCosts')}>
              <AmountText money={cash(trade.sale.sellingCostsMinor)} />
            </FactLine>
          )}
        </>
      )}
      {costRemovedMinor !== null && (
        <FactLine label={t('inv.trade.costRemoved')} testID="trade-cost-removed">
          <AmountText money={cost(costRemovedMinor)} />
        </FactLine>
      )}
      {realizedGainMinor !== null && (
        <FactLine label={t('inv.realized')} testID="trade-realized">
          <AmountText money={cost(realizedGainMinor)} />
        </FactLine>
      )}
      {trade.conversion && (
        <Text style={[styles.caption, { color: colors.textMuted }]}>
          {trade.conversion.rate !== null
            ? t('inv.trade.converted', {
                currency: costCurrency,
                amount: formatAmount(cost(trade.conversion.convertedMinor), language).text,
                rate: trade.conversion.rate,
                date: formatLocalDate(trade.conversion.rateDate, language, dates),
              })
            : t('inv.trade.convertedAmount', {
                currency: costCurrency,
                amount: formatAmount(cost(trade.conversion.convertedMinor), language).text,
                date: formatLocalDate(trade.conversion.rateDate, language, dates),
              })}
        </Text>
      )}
      {trade.note ? <Text style={{ color: colors.textMuted }}>{trade.note}</Text> : null}
      <View style={styles.actions}>
        {wallet && (
          <Button
            kind="secondary"
            size="compact"
            label={wallet.name}
            onPress={() => router.push(`/wallets/${wallet.id}`)}
          />
        )}
        {onVoid && !voided && (
          <Button kind="secondary" size="compact" label={t('inv.trade.void')} onPress={onVoid} />
        )}
      </View>
    </View>
  );
}

function PriceForm({ detail, onDone }: { detail: HoldingDetail; onDone: () => void }) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const colors = useTheme();
  const toast = useToast();
  const { holding } = detail.figures;
  // EP-115: one id per opening, so a retried save adds one price.
  const [id] = useState(() => deps.ids.newId());
  const [unit, setUnit] = useState<WeightUnit>('g');
  const [price, setPrice] = useState('');
  const [date, setDate] = useState(detail.today);
  const [note, setNote] = useState('');
  const [problem, setProblem] = useState<'price' | 'date' | HoldingIssue | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Card title={t('inv.addPrice')}>
      <View style={styles.stack} testID="price-form">
        <ChoiceList
          label={t('inv.unit')}
          choices={WEIGHT_UNITS.map((u) => ({ value: u, label: t(`inv.unit.${u}`) }))}
          value={unit}
          onChange={(u) => setUnit(u as WeightUnit)}
          testID="price-unit"
        />
        <Field
          label={`${t('inv.price')} (${holding.currency})`}
          value={price}
          onChangeText={setPrice}
          keyboardType="decimal-pad"
          ltr
          error={problem === 'price' ? t('inv.error.price') : null}
          testID="price-amount"
        />
        <DateField
          hijri
          label={t('inv.priceDate')}
          value={date}
          onChange={setDate}
          testID="price-date"
        />
        {problem === 'date' && (
          <AlertText style={{ color: colors.expense }}>{t('inv.error.date')}</AlertText>
        )}
        <Field
          label={t('inv.note')}
          value={note}
          onChangeText={setNote}
          maxLength={200}
          testID="price-note"
        />
        {problem && problem !== 'price' && problem !== 'date' && (
          <AlertText style={{ color: colors.expense }}>{t(holdingMessageOf(problem))}</AlertText>
        )}
        <View style={styles.actions}>
          <Button kind="secondary" label={t('common.cancel')} onPress={onDone} />
          <Button
            label={t('inv.addPrice')}
            disabled={busy}
            testID="price-save"
            onPress={() => {
              const priceMinor = parseGoldPrice(price, holding.currency);
              if (priceMinor === null) return setProblem('price');
              if (date === '' || date > detail.today) return setProblem('date');
              setProblem(null);
              setBusy(true);
              addGoldPrice(deps, active, id, {
                form: holding.form,
                purity: holding.purity,
                unit,
                currency: holding.currency,
                priceMinor,
                date,
                note,
              })
                .then(() => {
                  toast.saved();
                  onDone();
                })
                .catch((e: unknown) => setProblem(holdingIssueOf(e)))
                .finally(() => setBusy(false));
            }}
          />
        </View>
      </View>
    </Card>
  );
}

function DetailsForm({ detail, onDone }: { detail: HoldingDetail; onDone: () => void }) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const colors = useTheme();
  const toast = useToast();
  const { holding } = detail.figures;
  const [key] = useState(() => deps.ids.newId());
  const [name, setName] = useState(holding.name ?? '');
  const [note, setNote] = useState(holding.note ?? '');
  const [problem, setProblem] = useState<HoldingIssue | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Card title={t('inv.editDetails')}>
      <View style={styles.stack}>
        <Field
          label={t('inv.name')}
          value={name}
          onChangeText={setName}
          maxLength={80}
          testID="holding-name"
        />
        <Field
          label={t('inv.note')}
          value={note}
          onChangeText={setNote}
          maxLength={500}
          testID="holding-note"
        />
        {problem && (
          <AlertText style={{ color: colors.expense }}>{t(holdingMessageOf(problem))}</AlertText>
        )}
        <View style={styles.actions}>
          <Button kind="secondary" label={t('common.cancel')} onPress={onDone} />
          <Button
            label={t('common.save')}
            disabled={busy}
            testID="holding-details-save"
            onPress={() => {
              setProblem(null);
              setBusy(true);
              annotateHolding(deps, active, holding, { name, note }, key)
                .then(() => {
                  toast.saved();
                  onDone();
                })
                .catch((e: unknown) => setProblem(holdingIssueOf(e)))
                .finally(() => setBusy(false));
            }}
          />
        </View>
      </View>
    </Card>
  );
}

// ---------------------------------------------------------------------------------------------
// Buy and sell form
// ---------------------------------------------------------------------------------------------

export function TradeScreen({ side, id }: { side: 'buy' | 'sell'; id: string | null }) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const instance = useFormInstance();
  const loaded = useQuery({
    queryKey: ['investments', 'trade', side, id ?? 'new', instance],
    queryFn: () => openTradeEditor(deps, active, { side, holdingId: id }),
    staleTime: Infinity,
    gcTime: 0,
    retry: (count, error) => !(error instanceof TradeEditorNotFound) && count < 2,
  });
  const title = t(side === 'buy' ? 'inv.buyTitle' : 'inv.sellTitle');
  if (loaded.isPending) return <Screen title={t('common.loading')}>{null}</Screen>;
  if (loaded.isError) {
    return (
      <Screen title={title} testID="screen-S34-trade">
        <ScreenError
          message={t(
            loaded.error instanceof TradeEditorNotFound ? 'inv.error.notFound' : 'error.generic',
          )}
          onRetry={() => void loaded.refetch()}
        />
      </Screen>
    );
  }
  return <TradeFormView editor={loaded.data} />;
}

function TradeFormView({ editor: loaded }: { editor: TradeEditor }) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const colors = useTheme();
  const toast = useToast();
  const router = useRouter();
  // EP-109, EP-115: the ids and key the form opened with stay with what is typed.
  const [ids] = useState(loaded.ids);
  const editor: TradeEditor = { ...loaded, ids };
  const [form, setForm] = useState<TradeForm>(loaded.form);
  const [problem, setProblem] = useState<TradeField | HoldingIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (changes: Partial<TradeForm>) => setForm((f) => ({ ...f, ...changes }));
  const buying = editor.side === 'buy';
  const currency = tradeCurrency(editor, form);
  const wallet = tradeWallet(editor, form);
  const walletCurrency = wallet?.currency ?? currency;
  const converting = tradeNeedsConversion(editor, form);
  const preview = tradePreview(editor, form);
  const err = (field: TradeField) => (problem === field ? t(tradeFieldMessage(field)) : null);
  const isField = (p: unknown): p is TradeField => TRADE_FIELDS.includes(p as TradeField);
  const amountField = (
    field: 'price' | 'makingCharges' | 'tax' | 'fees' | 'gross' | 'sellingCosts' | 'converted',
    label: string,
    unitCurrency: string,
    testID: string,
  ) => (
    <Field
      label={`${label} (${unitCurrency})`}
      value={form[field]}
      onChangeText={(value) => set({ [field]: value })}
      keyboardType="decimal-pad"
      ltr
      error={err(field)}
      testID={testID}
    />
  );
  const save = () => {
    const first = tradeFormProblem(editor, form);
    if (first) {
      setProblem(first);
      return;
    }
    setProblem(null);
    setBusy(true);
    saveTrade(deps, active, editor, form)
      .then((trade) => {
        toast.saved();
        // Opened from its holding (Buy more, Sell): back to it, so the holding is not in the
        // stack twice; a new holding replaces the form.
        if (editor.holding?.id === trade.holdingId && router.canGoBack()) router.back();
        else router.replace(holdingRoute(trade.holdingId));
      })
      .catch((e: unknown) =>
        setProblem(e instanceof TradeFormInvalid ? e.field : holdingIssueOf(e)),
      )
      .finally(() => setBusy(false));
  };
  return (
    <Screen
      title={t(buying ? 'inv.buyTitle' : 'inv.sellTitle')}
      testID="screen-S34-trade"
      avoidKeyboard
      footerNote={
        problem !== null ? (
          <AlertText style={{ color: colors.expense }} testID="trade-error">
            {t(isField(problem) ? tradeFieldMessage(problem) : holdingMessageOf(problem))}
          </AlertText>
        ) : null
      }
      footer={
        <>
          <View style={styles.grow}>
            <Button kind="secondary" label={t('common.cancel')} onPress={() => router.back()} />
          </View>
          <View style={styles.grow}>
            <Button
              label={t(buying ? 'inv.save.buy' : 'inv.save.sell')}
              disabled={busy}
              onPress={save}
              testID="trade-save"
            />
          </View>
        </>
      }
    >
      {editor.holding && (
        <Text style={{ color: colors.textMuted }} testID="trade-holding">
          {buying
            ? holdingTitle(editor.holding, t)
            : `${holdingTitle(editor.holding, t)} · ${t('inv.heldNow', { grams: editor.heldGrams })}`}
        </Text>
      )}
      {editor.holding === null && (
        <>
          <Field
            label={t('inv.name')}
            value={form.name}
            onChangeText={(name) => set({ name })}
            maxLength={80}
            testID="trade-name"
          />
          <ChoiceList
            label={t('inv.form')}
            choices={GOLD_FORMS.map((f) => ({ value: f, label: t(`inv.form.${f}`) }))}
            value={form.form}
            onChange={(value) => set({ form: value as TradeForm['form'] })}
            testID="trade-form"
          />
          <ChoiceList
            label={t('inv.purity')}
            choices={[
              { value: 'karat', label: t('inv.purity.karat') },
              { value: 'fineness', label: t('inv.purity.fineness') },
            ]}
            value={form.purityKind}
            onChange={(value) => set({ purityKind: value as TradeForm['purityKind'] })}
            testID="trade-purity-kind"
          />
          {form.purityKind === 'karat' ? (
            <Field
              label={t('inv.purity.karat')}
              hint={t('inv.karatHint')}
              value={form.karat}
              onChangeText={(karat) => set({ karat })}
              keyboardType="number-pad"
              ltr
              error={err('purity')}
              testID="trade-purity"
            />
          ) : (
            <Field
              label={t('inv.purity.fineness')}
              hint={t('inv.finenessHint')}
              value={form.fineness}
              onChangeText={(fineness) => set({ fineness })}
              keyboardType="decimal-pad"
              ltr
              error={err('purity')}
              testID="trade-purity"
            />
          )}
          <ChoiceList
            label={t('inv.costCurrency')}
            choices={editor.currencies.map((c) => ({ value: c, label: c }))}
            value={form.currency}
            onChange={(c) => set({ currency: c as CurrencyCode })}
            testID="trade-currency"
          />
        </>
      )}
      <Field
        label={t('inv.weight')}
        value={form.weight}
        onChangeText={(weight) => set({ weight })}
        keyboardType="decimal-pad"
        ltr
        error={err('weight') ?? err('oversold')}
        testID="trade-weight"
      />
      <ChoiceList
        label={t('inv.unit')}
        choices={WEIGHT_UNITS.map((u) => ({ value: u, label: t(`inv.unit.${u}`) }))}
        value={form.unit}
        onChange={(u) => set({ unit: u as WeightUnit })}
        testID="trade-unit"
      />
      <ChoiceList
        label={t('inv.wallet')}
        choices={editor.wallets.map((w) => ({ value: w.id, label: `${w.name} ${w.currency}` }))}
        value={form.walletId}
        onChange={(walletId) => set({ walletId })}
        error={err('wallet')}
        testID="trade-wallet"
      />
      <DateField
        hijri
        label={t('inv.date')}
        value={form.date}
        onChange={(date) => set({ date })}
        testID="trade-date"
      />
      {err('date') && <AlertText style={{ color: colors.expense }}>{err('date')}</AlertText>}
      {buying ? (
        <>
          {amountField('price', t('inv.priceTotal'), walletCurrency, 'trade-price')}
          {amountField('makingCharges', t('inv.makingCharges'), walletCurrency, 'trade-making')}
          {amountField('tax', t('inv.tax'), walletCurrency, 'trade-tax')}
          {amountField('fees', t('inv.fees'), walletCurrency, 'trade-fees')}
          <Text style={[styles.caption, { color: colors.textMuted }]}>{t('inv.chargesHint')}</Text>
        </>
      ) : (
        <>
          {amountField('gross', t('inv.gross'), walletCurrency, 'trade-gross')}
          {amountField(
            'sellingCosts',
            t('inv.sellingCosts'),
            walletCurrency,
            'trade-selling-costs',
          )}
          <Text style={[styles.caption, { color: colors.textMuted }]}>
            {t('inv.sellingCostsHint')}
          </Text>
        </>
      )}
      {converting && (
        <Card title={t('inv.conversion', { currency })}>
          <View style={styles.stack} testID="trade-conversion">
            <Text style={[styles.caption, { color: colors.textMuted }]}>
              {t('inv.conversionHint', { wallet: walletCurrency, currency })}
            </Text>
            <ChoiceList
              label={t('inv.conversion', { currency })}
              choices={[
                { value: 'rate', label: t('inv.conversion.rate') },
                { value: 'amount', label: t('inv.conversion.amount', { currency }) },
              ]}
              value={form.conversionMode}
              onChange={(value) => set({ conversionMode: value as TradeForm['conversionMode'] })}
              testID="trade-conversion-mode"
            />
            {form.conversionMode === 'rate' ? (
              <Field
                label={t('inv.rate', { currency, wallet: walletCurrency })}
                value={form.rate}
                onChangeText={(rate) => set({ rate })}
                keyboardType="decimal-pad"
                ltr
                error={err('rate')}
                testID="trade-rate"
              />
            ) : (
              amountField(
                'converted',
                t('inv.conversion.amount', { currency }),
                currency,
                'trade-converted',
              )
            )}
            <DateField
              label={t('inv.rateDate')}
              value={form.rateDate}
              onChange={(rateDate) => set({ rateDate })}
              testID="trade-rate-date"
            />
            {err('rateDate') && (
              <AlertText style={{ color: colors.expense }}>{err('rateDate')}</AlertText>
            )}
          </View>
        </Card>
      )}
      <Field
        label={t('inv.note')}
        value={form.note}
        onChangeText={(note) => set({ note })}
        maxLength={500}
        testID="trade-note"
      />
      <Card>
        <View style={styles.stack} testID="trade-preview">
          <FactLine
            label={t(buying ? 'inv.preview.paid' : 'inv.preview.received')}
            testID="preview-cash"
          >
            {preview.cashMinor === null ? (
              '—'
            ) : (
              <AmountText money={{ currency: walletCurrency, amountMinor: preview.cashMinor }} />
            )}
          </FactLine>
          {converting && preview.costMinor !== null && (
            <FactLine
              label={t(buying ? 'inv.preview.cost' : 'inv.preview.proceeds', { currency })}
              testID="preview-cost"
            >
              <AmountText money={{ currency, amountMinor: preview.costMinor }} />
            </FactLine>
          )}
          {preview.costRemovedMinor !== null && (
            <FactLine label={t('inv.trade.costRemoved')} testID="preview-cost-removed">
              <AmountText money={{ currency, amountMinor: preview.costRemovedMinor }} />
            </FactLine>
          )}
          {preview.realizedGainMinor !== null && (
            <FactLine label={t('inv.realized')} testID="preview-realized">
              <AmountText money={{ currency, amountMinor: preview.realizedGainMinor }} />
            </FactLine>
          )}
          {preview.heldAfterGrams !== null && (
            <FactLine label={t('inv.trade.heldAfter')} testID="preview-held-after">
              {t('inv.grams', { grams: preview.heldAfterGrams })}
            </FactLine>
          )}
          <Text style={[styles.caption, { color: colors.textMuted }]}>{t('inv.preview.note')}</Text>
        </View>
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  caption: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
  bold: { fontWeight: '700' },
  heading: { fontSize: TYPE.label.size, fontWeight: '700', marginTop: SPACE.md },
  head: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: SPACE.sm },
  stack: { gap: SPACE.sm },
  status: { gap: SPACE.xs },
  row: {
    marginTop: SPACE.sm,
    padding: SPACE.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.md,
    gap: SPACE.xs,
  },
  inline: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: SPACE.sm,
  },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm, marginTop: SPACE.md },
  grow: { flex: 1 },
});
