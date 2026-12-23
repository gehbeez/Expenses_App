// EP-042 part 1 (ADR-019, ADR-023): S33 Assets on Android. An asset's cash moves only through
// its own commands (a purchase or a sale, never income or expense); its value, share, valuations
// and ownership changes are estimates that post nothing.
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
  amountText,
  correctFinancedAssetPrice,
} from '@expense-planner/application';
import type { AssetEvent, AssetKind } from '@expense-planner/contracts';
import { formatBasisPoints, ownershipOn } from '@expense-planner/domain';
import {
  RADIUS,
  SPACE,
  TYPE,
  formatAmount,
  formatLocalDate,
  type MessageKey,
} from '@expense-planner/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, StyleSheet, Switch, View } from 'react-native';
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
import { CategoryIcon, EmptyState, TransactionListItem } from '../components/premium.tsx';
import { todayOf } from '../goals/parts.ts';
import { PhotosSection } from '../photos/Photos.tsx';
import { detailRoute } from '../transactions/parts.ts';
import { debtRoute } from '../debts/parts.ts';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDates } from '../language/useDates.ts';
import { useTheme } from '../theme/useTheme.ts';
import {
  ASSET_FIELDS,
  ASSET_KIND_ICONS,
  assetEditRoute,
  assetOverviewRoute,
  assetMessageOf,
  assetRoute,
} from './parts.ts';

function AssetRow({ summary }: { summary: AssetSummary }) {
  const { t, language } = useLanguage();
  const dates = useDates();
  const router = useRouter();
  const { asset, figures } = summary;
  const text = (amountMinor: number) =>
    formatAmount({ currency: asset.currency, amountMinor }, language).text;
  const meta =
    asset.disposal === null
      ? [
          t(`asset.kind.${asset.kind}`),
          `${t('asset.yourShare', { percent: formatBasisPoints(figures.basisPoints) })}: ${text(figures.shareMinor)}`,
        ]
      : [
          t(asset.disposal.kind === 'sold' ? 'asset.soldOn' : 'asset.closedOn', {
            date: formatLocalDate(asset.disposal.occurredLocalDate, language, dates),
          }),
        ];
  return (
    <RecordRow
      icon={<CategoryIcon icon={ASSET_KIND_ICONS[asset.kind]} />}
      title={asset.name}
      amount={
        asset.disposal === null ? (
          <AmountText money={{ currency: asset.currency, amountMinor: figures.valueMinor }} />
        ) : undefined
      }
      meta={meta}
      onPress={() => router.push(assetRoute(asset.id))}
      testID={`asset-row-${asset.name}`}
    />
  );
}

/** S33 (EP-042) on the More stack: active assets, then the sold or closed ones. */
export function AssetsScreen() {
  const { active } = useServices();
  const { t, language } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const [showDisposed, setShowDisposed] = useState(false);
  const view = useQuery({
    queryKey: ['assets', 'list'],
    queryFn: () => assetsView(active, todayOf(active.profile.timeZone)),
  });
  const empty = view.data && view.data.active.length === 0 && view.data.disposed.length === 0;
  return (
    <Screen title={t('screen.S33')} testID="screen-S33">
      <Text style={{ color: colors.textMuted }}>{t('asset.hint')}</Text>
      {/* An empty list offers its one action in the empty state (EP-093), not twice. */}
      {view.data && !empty && (
        <View style={styles.actions}>
          <Button
            label={t('asset.add')}
            onPress={() => router.push(assetEditRoute())}
            testID="asset-add"
          />
        </View>
      )}
      {view.isPending ? (
        <Text style={{ color: colors.text }}>{t('common.loading')}</Text>
      ) : view.isError ? (
        <ScreenError message={t('error.generic')} onRetry={() => void view.refetch()} />
      ) : empty ? (
        <View testID="assets-empty">
          <EmptyState
            icon="gem"
            title={t('asset.empty')}
            action={
              <Button
                label={t('asset.add')}
                onPress={() => router.push(assetEditRoute())}
                testID="asset-add"
              />
            }
          />
        </View>
      ) : (
        <>
          {view.data.totals.length > 0 && (
            <Card title={t('asset.totals')}>
              {view.data.totals.map((total) => (
                <View key={total.currency} style={styles.inline} testID="asset-total">
                  <Text style={[styles.caption, { color: colors.textMuted }]}>
                    {t('asset.totalsLine', {
                      currency: total.currency,
                      value: formatAmount(
                        { currency: total.currency, amountMinor: total.valueMinor },
                        language,
                      ).text,
                    })}
                  </Text>
                  <AmountText money={{ currency: total.currency, amountMinor: total.shareMinor }} />
                </View>
              ))}
              <Text style={[styles.caption, { color: colors.textMuted }]}>
                {t('asset.totalsHint')}
              </Text>
              <Button
                kind="secondary"
                size="compact"
                label={t('assetDash.overview')}
                onPress={() => router.push(assetOverviewRoute)}
                testID="asset-overview-link"
              />
            </Card>
          )}
          {view.data.active.map((summary) => (
            <AssetRow key={summary.asset.id} summary={summary} />
          ))}
          {view.data.disposed.length > 0 && (
            <>
              <Button
                kind="secondary"
                label={`${showDisposed ? '▾' : '▸'} ${t('asset.disposed')} (${view.data.disposed.length})`}
                onPress={() => setShowDisposed(!showDisposed)}
                testID="assets-disposed"
              />
              {showDisposed &&
                view.data.disposed.map((summary) => (
                  <AssetRow key={summary.asset.id} summary={summary} />
                ))}
            </>
          )}
        </>
      )}
    </Screen>
  );
}

/** S33 asset, above the tabs: figures, actions, valuations, ownership and linked records. */
type PeriodChoice = 'all' | 'year' | 'month';

/** The period of the income and costs card (ADR-029): all time, this year or this month. */
const periodOf = (choice: PeriodChoice, today: string): AssetPeriod | null =>
  choice === 'all'
    ? null
    : choice === 'year'
      ? { from: `${today.slice(0, 4)}-01-01`, to: today }
      : { from: `${today.slice(0, 7)}-01`, to: today };

export function AssetDetailScreen({ id }: { id: string }) {
  const { active } = useServices();
  const { t } = useLanguage();
  const [period, setPeriod] = useState<PeriodChoice>('all');
  const detail = useQuery({
    queryKey: ['assets', 'detail', id, period],
    queryFn: () => {
      const today = todayOf(active.profile.timeZone);
      return assetDetail(active, id, today, periodOf(period, today));
    },
    placeholderData: keepPreviousData,
  });
  if (detail.isPending) return <Screen title={t('common.loading')}>{null}</Screen>;
  if (detail.isError || detail.data === null) {
    return (
      <Screen title={t('screen.S33')} testID="screen-S33-detail">
        <ScreenError message={t('asset.error.notFound')} onRetry={() => void detail.refetch()} />
      </Screen>
    );
  }
  return <AssetDetailView detail={detail.data} period={period} onPeriod={setPeriod} />;
}

/** EP-117 (ADR-054): how a financed asset was paid for, and its price correction. */
function FinancedCard({
  detail,
  financed,
  run,
}: {
  detail: AssetDetail;
  financed: NonNullable<AssetDetail['financed']>;
  run: (work: () => Promise<unknown>) => void;
}) {
  const { deps, active } = useServices();
  const { t, language } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const { asset } = detail;
  const text = (amountMinor: number) =>
    formatAmount({ currency: asset.currency, amountMinor }, language).text;
  const [form, setForm] = useState<{ key: string; price: string } | null>(null);
  const [invalid, setInvalid] = useState(false);
  const line = (label: string, amountMinor: number, testID: string) => (
    <Text style={{ color: colors.text }} testID={testID}>{`${label}: ${text(amountMinor)}`}</Text>
  );
  return (
    <Card title={t('asset.financed.title')}>
      <View style={styles.financed} testID="asset-financed">
        {line(t('asset.financed.price'), financed.priceMinor, 'asset-financed-price')}
        {line(t('asset.financed.downPayment'), financed.downPaymentMinor, 'asset-financed-down')}
        {line(t('asset.financed.principal'), financed.principalMinor, 'asset-financed-principal')}
        {line(
          t('asset.financed.owed', { name: financed.counterpartyName }),
          financed.owedMinor,
          'asset-financed-owed',
        )}
        <Text style={{ color: colors.textMuted }}>{t('asset.financed.hint')}</Text>
        <Button
          kind="secondary"
          label={t('asset.financed.openDebt')}
          onPress={() => router.push(debtRoute(financed.debtId))}
          testID="asset-financed-debt"
        />
        {financed.canCorrect && form === null && (
          <Button
            kind="secondary"
            label={t('asset.financed.correct')}
            onPress={() => {
              setInvalid(false);
              setForm({
                key: deps.ids.newId(),
                price: amountText(financed.priceMinor, asset.currency),
              });
            }}
            testID="asset-financed-correct"
          />
        )}
        {form !== null && (
          <>
            <Field
              label={t('asset.financed.newPrice')}
              value={form.price}
              onChangeText={(price) => setForm({ ...form, price })}
              keyboardType="decimal-pad"
              ltr
              error={invalid ? t('asset.error.value') : null}
              testID="asset-financed-price-input"
            />
            <Text style={{ color: colors.textMuted }}>{t('asset.financed.correctHint')}</Text>
            <Button
              label={t('asset.financed.save')}
              onPress={() => {
                const priceMinor = parsePositiveAmount(form.price, asset.currency);
                if (priceMinor === null) {
                  setInvalid(true);
                  return;
                }
                setInvalid(false);
                run(async () => {
                  await correctFinancedAssetPrice(deps, active, asset, priceMinor, form.key);
                  setForm(null);
                });
              }}
              testID="asset-financed-save"
            />
            <Button
              kind="secondary"
              label={t('asset.financed.cancel')}
              onPress={() => setForm(null)}
            />
          </>
        )}
      </View>
    </Card>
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
  const colors = useTheme();
  const router = useRouter();
  const [problem, setProblem] = useState<AssetIssue | null>(null);
  const [selling, setSelling] = useState(false);
  const [damageForm, setDamageForm] = useState<{ event: AssetEvent | null } | null>(null);
  const { asset, figures } = detail;
  const disposed = asset.disposal !== null;
  const text = (amountMinor: number) =>
    formatAmount({ currency: asset.currency, amountMinor }, language).text;
  const date = (local: string) => formatLocalDate(local, language, dates);
  const run = (work: () => Promise<unknown>) => {
    setProblem(null);
    work().catch((error: unknown) => setProblem(assetIssueOf(error)));
  };
  const confirm = (message: string, label: string, work: () => Promise<unknown>) =>
    Alert.alert(message, undefined, [
      { text: t('common.cancel'), style: 'cancel' },
      { text: label, style: 'destructive', onPress: () => run(work) },
    ]);
  const fact = (label: string, value: string, testID?: string) => (
    <Text style={{ color: colors.text }} testID={testID}>{`${label}: ${value}`}</Text>
  );
  /** A gain or loss, shown only (ADR-029); "Cost basis unavailable" when the cost is unknown. */
  const gain = (
    gainMinor: number | null,
    gainLabel: MessageKey,
    lossLabel: MessageKey,
    testID?: string,
  ) =>
    fact(
      t(gainMinor !== null && gainMinor < 0 ? lossLabel : gainLabel),
      gainMinor === null ? t('asset.costUnavailable') : text(Math.abs(gainMinor)),
      testID,
    );
  return (
    <Screen title={asset.name} testID="screen-S33-detail">
      <Card>
        <View style={styles.head}>
          <CategoryIcon icon={ASSET_KIND_ICONS[asset.kind]} />
          <Text style={{ color: colors.text }}>{t(`asset.kind.${asset.kind}`)}</Text>
          {disposed && (
            <Text style={[styles.bold, { color: colors.textMuted }]} testID="asset-state">
              {t(asset.disposal!.kind === 'sold' ? 'asset.state.sold' : 'asset.state.closed')}
            </Text>
          )}
        </View>
        {asset.totalCostMinor != null &&
          fact(t('asset.totalCost'), text(asset.totalCostMinor), 'asset-total-cost')}
        {fact(
          t('asset.yourCost'),
          figures.costBasis.known ? text(figures.costBasis.costMinor) : t('asset.costUnavailable'),
          'asset-cost',
        )}
        {fact(t('asset.totalValue'), text(figures.valueMinor), 'asset-value')}
        {fact(
          t('asset.yourValue', { percent: formatBasisPoints(figures.basisPoints) }),
          text(figures.shareMinor),
          'asset-share',
        )}
        {figures.depreciatedValueMinor !== null && (
          <>
            {fact(
              t('asset.depreciatedValue'),
              text(figures.depreciatedValueMinor),
              'asset-depreciated',
            )}
            {fact(
              t('asset.depreciationToDate'),
              text(figures.depreciationMinor ?? 0),
              'asset-depreciation',
            )}
            {figures.valuationMinor !== null &&
              detail.valuations[0] &&
              fact(
                t('asset.yourValuation', { date: date(detail.valuations[0].date) }),
                text(figures.valuationMinor),
              )}
          </>
        )}
        {fact(t('asset.valuedOn'), date(figures.valuedOn))}
        {fact(t('asset.acquired'), date(asset.occurredLocalDate))}
        {fact(
          t('asset.paid'),
          figures.paidMinor === null
            ? t('asset.paid.none')
            : `${text(figures.paidMinor)}${detail.walletName ? ` · ${detail.walletName}` : ''}`,
          'asset-paid',
        )}
        {asset.disposal &&
          fact(
            t(asset.disposal.kind === 'sold' ? 'asset.soldOn.label' : 'asset.closedOn.label'),
            date(asset.disposal.occurredLocalDate),
          )}
        {figures.proceedsMinor !== null &&
          fact(
            t('asset.proceeds'),
            `${text(figures.proceedsMinor)}${detail.saleWalletName ? ` · ${detail.saleWalletName}` : ''}`,
            'asset-proceeds',
          )}
        {(asset.disposal?.sellingCostsMinor ?? 0) > 0 &&
          fact(t('asset.partSale.costs'), text(asset.disposal?.sellingCostsMinor ?? 0))}
        {figures.partSales.length > 0 &&
          !disposed &&
          figures.remainingCostMinor !== null &&
          fact(t('asset.remainingCost'), text(figures.remainingCostMinor), 'asset-remaining-cost')}
        {(disposed || figures.partSales.length > 0) &&
          gain(figures.realizedGainMinor, 'asset.realizedGain', 'asset.realizedLoss', 'asset-gain')}
        {!disposed &&
          gain(
            figures.unrealizedGainMinor,
            'asset.unrealizedGain',
            'asset.unrealizedLoss',
            'asset-unrealized',
          )}
        {asset.note ? fact(t('asset.note'), asset.note) : null}
        <Text style={[styles.caption, { color: colors.textMuted }]}>{t('asset.estimateHint')}</Text>
        {figures.valuedBy === 'depreciation' && (
          <Text style={[styles.caption, { color: colors.textMuted }]}>
            {t('asset.valueSource.depreciation')}
          </Text>
        )}
        <Text style={[styles.caption, { color: colors.textMuted }]}>{t('asset.gainsHint')}</Text>
        {figures.ownershipProblem !== null && (
          <AlertText style={{ color: colors.expense }} testID="asset-ownership-problem">
            {t(`asset.ownershipProblem.${figures.ownershipProblem}`)}
          </AlertText>
        )}
      </Card>
      {detail.financed && <FinancedCard detail={detail} financed={detail.financed} run={run} />}
      {problem !== null && (
        <AlertText style={{ color: colors.expense }}>{t(assetMessageOf(problem))}</AlertText>
      )}
      <View style={styles.actions}>
        <Button
          kind="secondary"
          label={t('asset.editAction')}
          onPress={() => router.push(assetEditRoute(asset.id))}
          testID="asset-edit"
        />
        {disposed ? (
          <Button
            kind="secondary"
            label={t(asset.disposal!.kind === 'sold' ? 'asset.reopen.sold' : 'asset.reopen.closed')}
            testID="asset-reopen"
            onPress={() => {
              const key = deps.ids.newId();
              run(() => reopenAsset(deps, active, asset, key));
            }}
          />
        ) : (
          <Button
            kind="secondary"
            label={t('asset.sell')}
            expanded={selling}
            onPress={() => setSelling((s) => !s)}
            testID="asset-sell"
          />
        )}
        {detail.canDelete && (
          <Button
            kind="secondary"
            label={t('asset.delete')}
            testID="asset-delete"
            onPress={() => {
              const key = deps.ids.newId();
              confirm(t('asset.deleteConfirm'), t('asset.delete'), async () => {
                await deleteAsset(deps, active, asset, key);
                router.back();
              });
            }}
          />
        )}
      </View>
      {!detail.canDelete && !disposed && (
        <Text style={[styles.caption, { color: colors.textMuted }]}>{t('asset.deleteHint')}</Text>
      )}
      {selling && !disposed && (
        <AssetDisposalFormView detail={detail} onDone={() => setSelling(false)} />
      )}

      <Card title={t('asset.valuations')}>
        {!disposed && <AssetRowFormView detail={detail} kind="valuation" />}
        {detail.valuations.length === 0 ? (
          <Text style={{ color: colors.textMuted }}>{t('asset.valuations.none')}</Text>
        ) : (
          detail.valuations.map((row) => (
            <View
              key={row.id}
              style={[styles.row, { borderColor: colors.border }]}
              testID="asset-valuation"
            >
              <View style={styles.inline}>
                <Text style={[styles.title, { color: colors.text }]}>
                  {`${date(row.date)}${row.note ? ` · ${row.note}` : ''}`}
                </Text>
                <AmountText money={{ currency: asset.currency, amountMinor: row.valueMinor }} />
              </View>
              {!disposed && (
                <Button
                  kind="secondary"
                  size="compact"
                  label={t('asset.row.delete')}
                  onPress={() =>
                    confirm(t('asset.row.deleteConfirm'), t('asset.row.delete'), () =>
                      deleteAssetValuation(deps, active, row),
                    )
                  }
                />
              )}
            </View>
          ))
        )}
      </Card>

      <Card title={t('asset.ownership')}>
        <Text style={[styles.caption, { color: colors.textMuted }]}>
          {t('asset.ownership.start', {
            percent: formatBasisPoints(asset.ownershipBasisPoints),
            date: date(asset.occurredLocalDate),
          })}
        </Text>
        {!disposed && <AssetRowFormView detail={detail} kind="ownership" />}
        {detail.ownership.map((row) => (
          <View
            key={row.id}
            style={[styles.row, { borderColor: colors.border }]}
            testID="asset-ownership-row"
          >
            <View style={styles.inline}>
              <Text style={[styles.title, { color: colors.text }]}>
                {`${date(row.date)}${row.note ? ` · ${row.note}` : ''}`}
              </Text>
              <Text style={{ color: colors.text }}>
                {t('asset.percent', { percent: formatBasisPoints(row.basisPoints) })}
              </Text>
            </View>
            {!disposed && (
              <Button
                kind="secondary"
                size="compact"
                label={t('asset.row.delete')}
                onPress={() =>
                  confirm(t('asset.row.deleteConfirm'), t('asset.row.delete'), () =>
                    deleteAssetOwnership(deps, active, row),
                  )
                }
              />
            )}
          </View>
        ))}
      </Card>

      {asset.partSales && asset.partSales.length > 0 && (
        <Card title={t('asset.partSales')}>
          {[...asset.partSales].reverse().map((sale) => {
            const result = figures.partSales.find((r) => r.sale.id === sale.id);
            return (
              <View
                key={sale.id}
                style={[styles.row, { borderColor: colors.border }]}
                testID="asset-part-sale"
              >
                <Text style={[styles.title, { color: colors.text }]}>
                  {`${t('asset.partSale.line', { percent: formatBasisPoints(sale.basisPointsSold) })} · ${date(sale.occurredLocalDate)}${sale.undoneAt !== null ? ` · ${t('asset.partSale.undone')}` : ''}`}
                </Text>
                {fact(t('asset.sell.gross'), text(sale.grossMinor))}
                {sale.sellingCostsMinor > 0 &&
                  fact(t('asset.partSale.costs'), text(sale.sellingCostsMinor))}
                {fact(t('asset.partSale.net'), text(sale.proceedsMinor))}
                {result &&
                  fact(
                    t('asset.partSale.cost'),
                    result.costRemovedMinor === null
                      ? t('asset.costUnavailable')
                      : text(result.costRemovedMinor),
                  )}
                {result && gain(result.gainMinor, 'asset.realizedGain', 'asset.realizedLoss')}
                {sale.undoneAt === null && !disposed && (
                  <Button
                    kind="secondary"
                    size="compact"
                    label={t('asset.partSale.undo')}
                    testID="asset-part-sale-undo"
                    onPress={() => {
                      const key = deps.ids.newId();
                      confirm(t('asset.partSale.undoConfirm'), t('asset.partSale.undo'), () =>
                        undoAssetPartSale(deps, active, asset, sale.id, key),
                      );
                    }}
                  />
                )}
              </View>
            );
          })}
        </Card>
      )}

      <Card title={t('asset.coOwners')}>
        {detail.coOwners.length === 0 ? (
          <Text style={{ color: colors.textMuted }}>{t('asset.coOwners.none')}</Text>
        ) : (
          detail.coOwners.map((c) => (
            <View key={c.personId} style={styles.inline} testID="asset-co-owner">
              <Text style={[styles.title, { color: colors.text }]}>{c.name}</Text>
              <Text style={{ color: colors.text }}>
                {t('asset.percent', { percent: formatBasisPoints(c.basisPoints) })}
              </Text>
            </View>
          ))
        )}
        {!disposed && <AssetCoOwnerFormView detail={detail} />}
        {detail.coOwnerRows.length > 0 && (
          <Text accessibilityRole="header" style={[styles.bold, { color: colors.text }]}>
            {t('asset.coOwner.history')}
          </Text>
        )}
        {detail.coOwnerRows.map(({ row, name }) => (
          <View
            key={row.id}
            style={[styles.row, { borderColor: colors.border }]}
            testID="asset-co-owner-row"
          >
            <View style={styles.inline}>
              <Text style={[styles.title, { color: colors.text }]}>
                {`${name} · ${date(row.date)}${row.note ? ` · ${row.note}` : ''}`}
              </Text>
              <Text style={{ color: colors.text }}>
                {t('asset.percent', { percent: formatBasisPoints(row.basisPoints) })}
              </Text>
            </View>
            {!disposed && (
              <Button
                kind="secondary"
                size="compact"
                label={t('asset.row.delete')}
                onPress={() =>
                  confirm(t('asset.row.deleteConfirm'), t('asset.row.delete'), () =>
                    deleteAssetOwnership(deps, active, row),
                  )
                }
              />
            )}
          </View>
        ))}
      </Card>

      <Card title={t('asset.damage')}>
        {damageForm === null ? (
          <Button
            kind="secondary"
            label={t('asset.damage.add')}
            testID="asset-damage-add"
            onPress={() => setDamageForm({ event: null })}
          />
        ) : (
          damageForm.event === null && (
            <AssetDamageFormView detail={detail} event={null} onDone={() => setDamageForm(null)} />
          )
        )}
        {detail.damage.length === 0 ? (
          <Text style={{ color: colors.textMuted }}>{t('asset.damage.none')}</Text>
        ) : (
          detail.damage.map((event) => (
            <View
              key={event.id}
              style={[styles.row, { borderColor: colors.border }]}
              testID="asset-damage-row"
            >
              {damageForm?.event?.id === event.id ? (
                <AssetDamageFormView
                  detail={detail}
                  event={event}
                  onDone={() => setDamageForm(null)}
                />
              ) : (
                <>
                  <Text style={[styles.title, { color: colors.text }]}>
                    {`${date(event.date)} · ${event.description}`}
                  </Text>
                  {event.note ? (
                    <Text style={[styles.caption, { color: colors.textMuted }]}>{event.note}</Text>
                  ) : null}
                  <View style={styles.actions}>
                    <Button
                      kind="secondary"
                      size="compact"
                      label={t('asset.damage.edit')}
                      testID="asset-damage-edit"
                      onPress={() => setDamageForm({ event })}
                    />
                    <Button
                      kind="secondary"
                      size="compact"
                      label={t('asset.damage.delete')}
                      testID="asset-damage-delete"
                      onPress={() =>
                        confirm(t('asset.damage.deleteConfirm'), t('asset.damage.delete'), () =>
                          deleteAssetDamage(deps, active, event),
                        )
                      }
                    />
                  </View>
                </>
              )}
              <PhotosSection subject={{ kind: 'assetEvent', id: event.id }} nested />
            </View>
          ))
        )}
      </Card>

      <PhotosSection subject={{ kind: 'asset', id: asset.id }} />

      <Card title={t('asset.operating')}>
        <ChoiceList
          label={t('asset.period')}
          choices={[
            { value: 'all', label: t('asset.period.all') },
            { value: 'year', label: t('asset.period.year') },
            { value: 'month', label: t('asset.period.month') },
          ]}
          value={period}
          onChange={(v) => onPeriod(v as PeriodChoice)}
          testID="asset-period"
        />
        {detail.operating.length === 0 ? (
          <Text style={{ color: colors.textMuted }} testID="asset-operating-none">
            {t('asset.operating.none')}
          </Text>
        ) : (
          detail.operating.map((total) => {
            const inCurrency = (amountMinor: number) =>
              formatAmount({ currency: total.currency, amountMinor }, language).text;
            return (
              <View key={total.currency} testID="asset-operating-total">
                {fact(t('asset.operating.income'), inCurrency(total.incomeMinor))}
                {fact(t('asset.operating.expenses'), inCurrency(total.expensesMinor))}
                {fact(t('asset.operating.net'), inCurrency(total.netMinor), 'asset-operating-net')}
              </View>
            );
          })
        )}
        <Text style={[styles.caption, { color: colors.textMuted }]}>
          {t('asset.operating.hint')}
        </Text>
      </Card>

      <Card title={t('asset.linked')}>
        {detail.linked.length === 0 ? (
          <Text style={{ color: colors.textMuted }}>{t('asset.linked.none')}</Text>
        ) : (
          detail.linked.map((tx) => (
            <TransactionListItem
              key={tx.id}
              icon={tx.kind === 'income' ? 'income' : 'expense'}
              title={tx.note ?? t(tx.kind === 'income' ? 'tx.type.income' : 'tx.type.expense')}
              meta={date(tx.occurredLocalDate)}
              money={{ currency: tx.currency, amountMinor: tx.amountMinor }}
              kind={tx.kind}
              role="link"
              onPress={() => router.push(detailRoute({ type: 'transaction', id: tx.id }))}
              testID="asset-linked-row"
            />
          ))
        )}
      </Card>

      {detail.movements.length > 0 && (
        <Card title={t('asset.movements')}>
          {detail.movements.map(({ movement, walletName }) => (
            <View
              key={movement.id}
              style={[styles.row, { borderColor: colors.border }]}
              testID="asset-movement"
            >
              <View style={styles.inline}>
                <Text style={[styles.title, { color: colors.text }]}>
                  {`${t(movement.purpose === 'ASSET_SELL' ? 'history.assetSell' : 'history.assetBuy')} · ${walletName}${movement.status === 'void' ? ` · ${t('asset.movement.voided')}` : ''}`}
                </Text>
                <AmountText
                  money={{ currency: asset.currency, amountMinor: movement.amountMinor }}
                />
              </View>
              <Text style={[styles.caption, { color: colors.textMuted }]}>
                {date(movement.occurredAt.slice(0, 10))}
              </Text>
            </View>
          ))}
        </Card>
      )}
    </Screen>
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
  const colors = useTheme();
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
  const set = (changes: Partial<AssetSaleForm>) => setForm((f) => ({ ...f, ...changes }));
  const options = detail.saleWallets;
  const text = (amountMinor: number) =>
    formatAmount({ currency: asset.currency, amountMinor }, language).text;
  const held = /^\d{4}-\d{2}-\d{2}$/.test(form.date)
    ? ownershipOn(asset, detail.ownership, form.date)
    : null;
  const checked = checkAssetSale(asset, detail.ownership, options, today, form);
  const err = (issue: AssetIssue) => (problem === issue ? t(assetMessageOf(issue)) : null);
  const finish = (work: Promise<unknown>) => {
    setBusy(true);
    setProblem(null);
    work
      .then(() => {
        toast.saved();
        onDone();
      })
      .catch((e: unknown) => setProblem(assetIssueOf(e)))
      .finally(() => setBusy(false));
  };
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
      return finish(disposeAsset(deps, active, asset, options, ids.movementId, closing, ids.key));
    }
    if (checked.problem !== null) return setProblem(checked.problem);
    finish(sellAsset(deps, active, asset, detail.ownership, options, ids, form, ids.key));
  };
  return (
    <Card title={t('asset.sell')}>
      <View style={styles.entryForm} testID="asset-sell-form">
        <ChoiceList
          label={t('asset.sell.kind')}
          choices={[
            { value: 'sold', label: t('asset.sell.sold') },
            { value: 'closed', label: t('asset.sell.closed') },
          ]}
          value={kind}
          onChange={(v) => setKind(v as 'sold' | 'closed')}
          testID="asset-sell-kind"
        />
        <Text style={[styles.caption, { color: colors.textMuted }]}>
          {t(kind === 'sold' ? 'asset.sell.soldHint' : 'asset.sell.closedHint')}
        </Text>
        {kind === 'sold' && (
          <>
            <ChoiceList
              label={t('asset.sell.portion')}
              choices={[
                { value: 'all', label: t('asset.sell.all') },
                { value: 'part', label: t('asset.sell.part') },
              ]}
              value={form.portion}
              onChange={(portion) => set({ portion: portion as AssetSaleForm['portion'] })}
              testID="asset-sell-portion"
            />
            {form.portion === 'part' && (
              <Field
                label={t('asset.sell.percent')}
                value={form.percentSold}
                onChangeText={(percentSold) => set({ percentSold })}
                keyboardType="decimal-pad"
                ltr
                error={err('percentSold') ?? err('soldTooMuch')}
                testID="asset-sale-percent"
              />
            )}
            {held !== null && (
              <Text style={[styles.caption, { color: colors.textMuted }]} testID="asset-sale-held">
                {t('asset.sell.held', { percent: formatBasisPoints(held) })}
              </Text>
            )}
            {options.length === 0 ? (
              <Text style={{ color: colors.textMuted }}>
                {t('asset.wallet.none', { currency: asset.currency })}
              </Text>
            ) : (
              <ChoiceList
                label={t('asset.sell.wallet')}
                choices={options.map((w) => ({ value: w.id, label: w.name }))}
                value={form.walletId}
                onChange={(walletId) => set({ walletId })}
                error={err('wallet')}
                testID="asset-sale-wallet"
              />
            )}
            <Field
              label={t('asset.sell.gross')}
              value={form.gross}
              onChangeText={(gross) => set({ gross })}
              keyboardType="decimal-pad"
              ltr
              error={err('proceeds')}
              testID="asset-proceeds-input"
            />
            <Field
              label={t('asset.sell.costs')}
              value={form.sellingCosts}
              onChangeText={(sellingCosts) => set({ sellingCosts })}
              keyboardType="decimal-pad"
              ltr
              error={err('sellingCosts')}
              testID="asset-costs-input"
            />
            <Text style={[styles.caption, { color: colors.textMuted }]}>
              {t('asset.sell.costsHint')}
            </Text>
            {checked.problem === null && (
              <Text style={[styles.caption, { color: colors.text }]} testID="asset-sale-net">
                {t('asset.sell.net', { amount: text(checked.checked.netMinor) })}
              </Text>
            )}
            {detail.figures.costBasis.known && (
              <Text style={[styles.caption, { color: colors.textMuted }]}>
                {t('asset.sell.paidWas', { amount: text(detail.figures.remainingCostMinor ?? 0) })}
              </Text>
            )}
          </>
        )}
        <DateField
          hijri
          label={t('asset.sell.date')}
          value={form.date}
          onChange={(date) => set({ date })}
          testID="asset-sale-date"
        />
        <Field
          label={t('asset.note')}
          value={form.note}
          onChangeText={(note) => set({ note })}
          maxLength={200}
          testID="asset-sale-note"
        />
        {problem !== null && !SALE_FIELDS.includes(problem) && (
          <AlertText style={{ color: colors.expense }}>{t(assetMessageOf(problem))}</AlertText>
        )}
        <View style={styles.actions}>
          <Button kind="secondary" label={t('common.cancel')} onPress={onDone} />
          <Button
            label={t(
              kind === 'closed'
                ? 'asset.sell.confirmClosed'
                : form.portion === 'part'
                  ? 'asset.sell.confirmPart'
                  : 'asset.sell.confirmSold',
            )}
            disabled={busy}
            testID="asset-sell-confirm"
            onPress={submit}
          />
        </View>
      </View>
    </Card>
  );
}

/** Adds a named co-owner's share from a date (ADR-029); "0" ends it. Posts nothing. */
function AssetCoOwnerFormView({ detail }: { detail: AssetDetail }) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const colors = useTheme();
  const toast = useToast();
  const { asset } = detail;
  const today = todayOf(active.profile.timeZone);
  const empty: AssetCoOwnerForm = { personId: '', date: today, percent: '', note: '' };
  const [form, setForm] = useState<AssetCoOwnerForm>(empty);
  const [rowId, setRowId] = useState(() => deps.ids.newId());
  const [problem, setProblem] = useState<AssetIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (changes: Partial<AssetCoOwnerForm>) => setForm((f) => ({ ...f, ...changes }));
  if (detail.coOwnerChoices.length === 0) {
    return (
      <Text style={[styles.caption, { color: colors.textMuted }]}>
        {t('asset.coOwner.noPeople')}
      </Text>
    );
  }
  return (
    <View style={styles.entryForm} testID="asset-co-owner-form">
      <Text style={[styles.caption, { color: colors.textMuted }]}>{t('asset.coOwner.hint')}</Text>
      <ChoiceList
        label={t('asset.coOwner.person')}
        choices={detail.coOwnerChoices.map((p) => ({ value: p.id, label: p.name }))}
        value={form.personId}
        onChange={(personId) => set({ personId })}
        error={problem === 'person' ? t(assetMessageOf('person')) : null}
        testID="asset-co-owner-person"
      />
      <Field
        label={t('asset.coOwner.percent')}
        value={form.percent}
        onChangeText={(percent) => set({ percent })}
        keyboardType="decimal-pad"
        ltr
        testID="asset-co-owner-percent"
      />
      <DateField
        hijri
        label={t('asset.row.date')}
        value={form.date}
        onChange={(date) => set({ date })}
        testID="asset-co-owner-date"
      />
      <Field
        label={t('asset.note')}
        value={form.note}
        onChangeText={(note) => set({ note })}
        maxLength={200}
        testID="asset-co-owner-note"
      />
      {problem !== null && problem !== 'person' && (
        <AlertText style={{ color: colors.expense }}>{t(assetMessageOf(problem))}</AlertText>
      )}
      <Button
        label={t('asset.coOwner.add')}
        disabled={busy}
        testID="asset-co-owner-save"
        onPress={() => {
          setBusy(true);
          setProblem(null);
          addAssetCoOwner(deps, active, asset, rowId, form)
            .then(() => {
              toast.saved();
              setForm(empty);
              setRowId(deps.ids.newId());
            })
            .catch((e: unknown) => setProblem(assetIssueOf(e)))
            .finally(() => setBusy(false));
        }}
      />
    </View>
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
  const colors = useTheme();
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
  const set = (changes: Partial<AssetDamageForm>) => setForm((f) => ({ ...f, ...changes }));
  return (
    <View style={styles.entryForm} testID="asset-damage-form">
      <Text style={[styles.caption, { color: colors.textMuted }]}>{t('asset.damage.hint')}</Text>
      <Field
        label={t('asset.damage.description')}
        value={form.description}
        onChangeText={(description) => set({ description })}
        maxLength={120}
        error={problem === 'description' ? t(assetMessageOf('description')) : null}
        testID="asset-damage-description"
      />
      <DateField
        hijri
        label={t('asset.row.date')}
        value={form.date}
        onChange={(date) => set({ date })}
        testID="asset-damage-date"
      />
      <Field
        label={t('asset.note')}
        value={form.note}
        onChangeText={(note) => set({ note })}
        maxLength={500}
        multiline
        testID="asset-damage-note"
      />
      {problem !== null && problem !== 'description' && (
        <AlertText style={{ color: colors.expense }}>{t(assetMessageOf(problem))}</AlertText>
      )}
      <View style={styles.actions}>
        <Button kind="secondary" label={t('common.cancel')} onPress={onDone} />
        <Button
          label={t('asset.damage.save')}
          disabled={busy}
          testID="asset-damage-save"
          onPress={() => {
            const first = assetDamageProblem(asset, today, form);
            if (first) {
              setProblem(first);
              return;
            }
            setBusy(true);
            setProblem(null);
            saveAssetDamage(deps, active, asset, id, event, form)
              .then(() => {
                toast.saved();
                onDone();
              })
              .catch((e: unknown) => setProblem(assetIssueOf(e)))
              .finally(() => setBusy(false));
          }}
        />
      </View>
    </View>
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
  const colors = useTheme();
  const toast = useToast();
  const { asset } = detail;
  const today = todayOf(active.profile.timeZone);
  const empty: AssetRowForm = { date: today, amount: '', note: '' };
  const [form, setForm] = useState<AssetRowForm>(empty);
  const [rowId, setRowId] = useState(() => deps.ids.newId());
  const [problem, setProblem] = useState<AssetIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (changes: Partial<AssetRowForm>) => setForm((f) => ({ ...f, ...changes }));
  const prefix = `asset-${kind}`;
  const amountProblem = kind === 'valuation' ? 'value' : 'ownership';
  return (
    <View style={styles.entryForm} testID={`${prefix}-form`}>
      <Text style={[styles.caption, { color: colors.textMuted }]}>
        {t(kind === 'valuation' ? 'asset.valuation.hint' : 'asset.ownership.hint')}
      </Text>
      <Field
        label={t(kind === 'valuation' ? 'asset.valuation.value' : 'asset.ownership.percent')}
        value={form.amount}
        onChangeText={(amount) => set({ amount })}
        keyboardType="decimal-pad"
        ltr
        error={problem === amountProblem ? t(assetMessageOf(amountProblem)) : null}
        testID={`${prefix}-amount`}
      />
      <DateField
        hijri
        label={t('asset.row.date')}
        value={form.date}
        onChange={(date) => set({ date })}
        testID={`${prefix}-date`}
      />
      <Field
        label={t('asset.note')}
        value={form.note}
        onChangeText={(note) => set({ note })}
        maxLength={200}
        testID={`${prefix}-note`}
      />
      {problem !== null && problem !== amountProblem && (
        <AlertText style={{ color: colors.expense }}>{t(assetMessageOf(problem))}</AlertText>
      )}
      <Button
        label={t(kind === 'valuation' ? 'asset.valuation.add' : 'asset.ownership.add')}
        disabled={busy}
        testID={`${prefix}-save`}
        onPress={() => {
          const first = assetRowProblem(asset, kind, today, form);
          if (first) {
            setProblem(first);
            return;
          }
          setBusy(true);
          setProblem(null);
          const work: Promise<unknown> =
            kind === 'valuation'
              ? addAssetValuation(deps, active, asset, rowId, form)
              : addAssetOwnership(deps, active, asset, rowId, form);
          work
            .then(() => {
              toast.saved();
              setForm(empty);
              setRowId(deps.ids.newId());
            })
            .catch((e: unknown) => setProblem(assetIssueOf(e)))
            .finally(() => setBusy(false));
        }}
      />
    </View>
  );
}

/** S33 asset form, above the tabs: no id adds, an id edits. */
export function AssetEditorScreen({ id }: { id: string | null }) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const instance = useFormInstance();
  const loaded = useQuery({
    queryKey: ['assets', 'editor', id ?? 'new', instance],
    queryFn: () => openAssetEditor(deps, active, id),
    staleTime: Infinity,
    gcTime: 0,
  });
  if (loaded.isPending) return <Screen title={t('common.loading')}>{null}</Screen>;
  if (loaded.isError) {
    return (
      <Screen title={t('asset.edit')} testID="screen-S33-edit">
        <ScreenError message={t('asset.error.notFound')} onRetry={() => void loaded.refetch()} />
      </Screen>
    );
  }
  return <AssetEditorForm editor={loaded.data} />;
}

function AssetEditorForm({ editor: loaded }: { editor: AssetEditor }) {
  const { deps, active } = useServices();
  // EP-109: a new asset keeps the ids the form opened with; an edit reads the newest version.
  const [ids] = useState(() => ({
    assetId: loaded.assetId,
    newMovementId: loaded.newMovementId,
    key: deps.ids.newId(),
  }));
  const editor: AssetEditor = { ...loaded, assetId: ids.assetId, newMovementId: ids.newMovementId };
  const toast = useToast();
  const { t, language } = useLanguage();
  const dates = useDates();
  const colors = useTheme();
  const router = useRouter();
  const [form, setForm] = useState<AssetForm>(loaded.form);
  const [problem, setProblem] = useState<AssetIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const editing = editor.asset !== null;
  const set = (changes: Partial<AssetForm>) => setForm((f) => ({ ...f, ...changes }));
  const err = (issue: AssetIssue) => (problem === issue ? t(assetMessageOf(issue)) : null);
  const wallets = assetWalletOptions(editor, form.currency);
  const paidMinor =
    form.acquisition === 'cash' && form.currency !== ''
      ? parsePositiveAmount(form.paid, form.currency)
      : null;
  return (
    <Screen
      title={editing ? t('asset.edit') : t('asset.add')}
      testID="screen-S33-edit"
      avoidKeyboard
      footerNote={
        problem !== null && !ASSET_FIELDS.includes(problem) ? (
          <AlertText style={{ color: colors.expense }}>{t(assetMessageOf(problem))}</AlertText>
        ) : null
      }
      footer={
        <>
          <View style={styles.grow}>
            <Button kind="secondary" label={t('common.cancel')} onPress={() => router.back()} />
          </View>
          <View style={styles.grow}>
            <Button
              label={t('common.save')}
              disabled={busy}
              testID="asset-save"
              onPress={() => {
                const first = assetFormProblem(editor, form);
                if (first) {
                  setProblem(first);
                  return;
                }
                setBusy(true);
                setProblem(null);
                saveAsset(deps, active, editor, form, ids.key)
                  .then((saved) => {
                    toast.saved();
                    router.replace(assetRoute(saved.id));
                  })
                  .catch((e: unknown) => setProblem(assetIssueOf(e)))
                  .finally(() => setBusy(false));
              }}
            />
          </View>
        </>
      }
    >
      <Field
        label={t('asset.name')}
        value={form.name}
        onChangeText={(name) => set({ name })}
        maxLength={80}
        error={err('name')}
        testID="asset-name"
      />
      <ChoiceList
        label={t('asset.kind')}
        choices={ASSET_KINDS.map((kind) => ({ value: kind, label: t(`asset.kind.${kind}`) }))}
        value={form.kind}
        onChange={(kind) => set({ kind: kind as AssetKind })}
        testID="asset-kind"
      />
      {editing ? (
        <>
          <Text style={{ color: colors.text }}>{`${t('asset.currency')}: ${form.currency}`}</Text>
          <Text style={[styles.caption, { color: colors.textMuted }]}>
            {t('asset.currency.fixed')}
          </Text>
        </>
      ) : (
        <ChoiceList
          label={t('asset.currency')}
          choices={editor.currencies.map((c) => ({ value: c, label: c }))}
          value={form.currency}
          onChange={(c) => set({ currency: c as AssetForm['currency'], walletId: '' })}
          error={err('currency')}
          testID="asset-currency"
        />
      )}
      <Field
        label={t('asset.value')}
        value={form.value}
        onChangeText={(value) => set({ value })}
        keyboardType="decimal-pad"
        ltr
        error={err('value')}
        testID="asset-value-input"
      />
      <Field
        label={t('asset.ownership.yours')}
        value={form.ownership}
        onChangeText={(ownership) => set({ ownership })}
        keyboardType="decimal-pad"
        ltr
        error={err('ownership')}
        testID="asset-ownership-input"
      />
      <Text style={[styles.caption, { color: colors.textMuted }]}>
        {t('asset.ownership.yoursHint')}
      </Text>
      {editor.cashLocked ? (
        <>
          <Text style={{ color: colors.text }}>
            {`${t('asset.date')}: ${formatLocalDate(form.date, language, dates)}`}
          </Text>
          <Text style={{ color: colors.text }}>
            {`${t('asset.acquisition')}: ${t(form.acquisition === 'cash' ? 'asset.acquisition.cash' : 'asset.acquisition.owned')}`}
          </Text>
          <Text style={[styles.caption, { color: colors.textMuted }]}>{t('asset.cashLocked')}</Text>
        </>
      ) : (
        <>
          <DateField
            hijri
            label={t('asset.date')}
            value={form.date}
            onChange={(date) => set({ date })}
            testID="asset-date"
          />
          {err('date') && <AlertText style={{ color: colors.expense }}>{err('date')}</AlertText>}
          <ChoiceList
            label={t('asset.acquisition')}
            choices={[
              { value: 'cash', label: t('asset.acquisition.cash') },
              { value: 'owned', label: t('asset.acquisition.owned') },
            ]}
            value={form.acquisition}
            onChange={(v) => set({ acquisition: v as AssetForm['acquisition'] })}
            testID="asset-acquisition"
          />
          <Text style={[styles.caption, { color: colors.textMuted }]}>
            {t(
              form.acquisition === 'cash'
                ? 'asset.acquisition.cashHint'
                : 'asset.acquisition.ownedHint',
            )}
          </Text>
          {form.acquisition === 'cash' && (
            <>
              {wallets.length === 0 ? (
                <Text style={{ color: colors.textMuted }}>
                  {t('asset.wallet.none', { currency: form.currency })}
                </Text>
              ) : (
                <ChoiceList
                  label={t('asset.wallet')}
                  choices={wallets.map((w) => ({ value: w.id, label: w.name }))}
                  value={form.walletId}
                  onChange={(walletId) => set({ walletId })}
                  error={err('wallet')}
                  testID="asset-wallet"
                />
              )}
              <Field
                label={t('asset.paid.input')}
                value={form.paid}
                onChangeText={(paid) => set({ paid })}
                keyboardType="decimal-pad"
                ltr
                error={err('paid')}
                testID="asset-paid-input"
              />
              {paidMinor !== null && form.currency !== '' && (
                <Text
                  style={[styles.caption, { color: colors.textMuted }]}
                  testID="asset-cash-effect"
                >
                  {t('asset.cashEffect', {
                    amount: formatAmount(
                      { currency: form.currency, amountMinor: paidMinor },
                      language,
                    ).text,
                  })}
                </Text>
              )}
            </>
          )}
        </>
      )}
      <Field
        label={t('asset.note')}
        value={form.note}
        onChangeText={(note) => set({ note })}
        maxLength={200}
        error={err('note')}
        testID="asset-note"
      />
      <Field
        label={t('asset.totalCost.input')}
        value={form.totalCost}
        onChangeText={(totalCost) => set({ totalCost })}
        keyboardType="decimal-pad"
        ltr
        error={err('totalCost')}
        testID="asset-total-cost-input"
      />
      <Text style={[styles.caption, { color: colors.textMuted }]}>{t('asset.totalCost.hint')}</Text>
      {form.acquisition === 'owned' && (
        <>
          <Field
            label={t('asset.historicalCost')}
            value={form.historicalCost}
            onChangeText={(historicalCost) => set({ historicalCost })}
            keyboardType="decimal-pad"
            ltr
            error={err('historicalCost')}
            testID="asset-historical-cost-input"
          />
          <Text style={[styles.caption, { color: colors.textMuted }]}>
            {t('asset.historicalCost.hint')}
          </Text>
        </>
      )}
      <View style={styles.switchRow}>
        <Text style={{ color: colors.text, flex: 1 }}>{t('asset.depreciation.on')}</Text>
        <Switch
          accessibilityLabel={t('asset.depreciation.on')}
          value={form.depreciate}
          onValueChange={(depreciate) =>
            set({ depreciate, depreciationStart: form.depreciationStart || form.date })
          }
          testID="asset-depreciate"
        />
      </View>
      {form.depreciate && (
        <>
          <DateField
            hijri
            label={t('asset.depreciation.start')}
            value={form.depreciationStart}
            onChange={(depreciationStart) => set({ depreciationStart })}
            testID="asset-depreciation-start"
          />
          {err('depreciationStart') && (
            <AlertText style={{ color: colors.expense }}>{err('depreciationStart')}</AlertText>
          )}
          <Field
            label={t('asset.depreciation.life')}
            value={form.lifeYears}
            onChangeText={(lifeYears) => set({ lifeYears })}
            keyboardType="decimal-pad"
            ltr
            error={err('lifeYears')}
            testID="asset-life-years"
          />
          <Field
            label={t('asset.depreciation.residual')}
            value={form.residual}
            onChangeText={(residual) => set({ residual })}
            keyboardType="decimal-pad"
            ltr
            error={err('residual')}
            testID="asset-residual"
          />
        </>
      )}
      <Text style={[styles.caption, { color: colors.textMuted }]}>
        {t('asset.depreciation.hint')}
      </Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  financed: { gap: SPACE.sm },
  caption: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
  bold: { fontWeight: '700' },
  title: { flexShrink: 1, fontSize: TYPE.label.size, fontWeight: '600' },
  head: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: SPACE.sm },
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
  entryForm: { gap: SPACE.sm, marginBottom: SPACE.md },
  grow: { flex: 1 },
  switchRow: { flexDirection: 'row', alignItems: 'center', marginTop: SPACE.lg, gap: SPACE.md },
});
