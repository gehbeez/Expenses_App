// EP-042 part 1 (ADR-019, ADR-023): S33 Assets on Android. An asset's cash moves only through
// its own commands (a purchase or a sale, never income or expense); its value, share, valuations
// and ownership changes are estimates that post nothing.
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
import type { AssetKind } from '@expense-planner/contracts';
import { formatBasisPoints } from '@expense-planner/domain';
import { RADIUS, SPACE, TYPE, formatAmount, formatLocalDate } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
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
import { CategoryIcon, EmptyState, TransactionListItem } from '../components/premium.tsx';
import { todayOf } from '../goals/parts.ts';
import { detailRoute } from '../transactions/parts.ts';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDates } from '../language/useDates.ts';
import { useTheme } from '../theme/useTheme.ts';
import {
  ASSET_FIELDS,
  ASSET_KIND_ICONS,
  assetEditRoute,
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
export function AssetDetailScreen({ id }: { id: string }) {
  const { active } = useServices();
  const { t } = useLanguage();
  const detail = useQuery({
    queryKey: ['assets', 'detail', id],
    queryFn: () => assetDetail(active, id, todayOf(active.profile.timeZone)),
  });
  if (detail.isPending) return <Screen title={t('common.loading')}>{null}</Screen>;
  if (detail.isError || detail.data === null) {
    return (
      <Screen title={t('screen.S33')} testID="screen-S33-detail">
        <ScreenError message={t('asset.error.notFound')} onRetry={() => void detail.refetch()} />
      </Screen>
    );
  }
  return <AssetDetailView detail={detail.data} />;
}

function AssetDetailView({ detail }: { detail: AssetDetail }) {
  const { deps, active } = useServices();
  const { t, language } = useLanguage();
  const dates = useDates();
  const colors = useTheme();
  const router = useRouter();
  const [problem, setProblem] = useState<AssetIssue | null>(null);
  const [selling, setSelling] = useState(false);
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
        {fact(t('asset.estimate'), text(figures.valueMinor), 'asset-value')}
        {fact(
          t('asset.yourShare', { percent: formatBasisPoints(figures.basisPoints) }),
          text(figures.shareMinor),
          'asset-share',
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
        {figures.gainMinor !== null &&
          fact(
            t(figures.gainMinor < 0 ? 'asset.loss' : 'asset.gain'),
            text(Math.abs(figures.gainMinor)),
            'asset-gain',
          )}
        {asset.note ? fact(t('asset.note'), asset.note) : null}
        <Text style={[styles.caption, { color: colors.textMuted }]}>{t('asset.estimateHint')}</Text>
        {figures.gainMinor !== null && (
          <Text style={[styles.caption, { color: colors.textMuted }]}>{t('asset.gainHint')}</Text>
        )}
      </Card>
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

/** Sold (cash into a wallet, never income) or closed (lost or written off, no cash). */
function AssetDisposalFormView({ detail, onDone }: { detail: AssetDetail; onDone: () => void }) {
  const { deps, active } = useServices();
  const { t, language } = useLanguage();
  const colors = useTheme();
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
  const set = (changes: Partial<AssetDisposalForm>) => setForm((f) => ({ ...f, ...changes }));
  const options = wallets.data ?? [];
  return (
    <Card title={t('asset.sell')}>
      <View style={styles.entryForm} testID="asset-sell-form">
        <ChoiceList
          label={t('asset.sell.kind')}
          choices={[
            { value: 'sold', label: t('asset.sell.sold') },
            { value: 'closed', label: t('asset.sell.closed') },
          ]}
          value={form.kind}
          onChange={(kind) => set({ kind: kind as AssetDisposalForm['kind'] })}
          testID="asset-sell-kind"
        />
        <Text style={[styles.caption, { color: colors.textMuted }]}>
          {t(form.kind === 'sold' ? 'asset.sell.soldHint' : 'asset.sell.closedHint')}
        </Text>
        {form.kind === 'sold' && (
          <>
            {options.length === 0 && wallets.isSuccess ? (
              <Text style={{ color: colors.textMuted }}>
                {t('asset.wallet.none', { currency: asset.currency })}
              </Text>
            ) : (
              <ChoiceList
                label={t('asset.sell.wallet')}
                choices={options.map((w) => ({ value: w.id, label: w.name }))}
                value={form.walletId}
                onChange={(walletId) => set({ walletId })}
                error={problem === 'wallet' ? t('asset.error.wallet') : null}
                testID="asset-sale-wallet"
              />
            )}
            <Field
              label={t('asset.proceeds')}
              value={form.proceeds}
              onChangeText={(proceeds) => set({ proceeds })}
              keyboardType="decimal-pad"
              ltr
              error={problem === 'proceeds' ? t('asset.error.proceeds') : null}
              testID="asset-proceeds-input"
            />
            {detail.figures.paidMinor !== null && (
              <Text style={[styles.caption, { color: colors.textMuted }]}>
                {t('asset.sell.paidWas', {
                  amount: formatAmount(
                    { currency: asset.currency, amountMinor: detail.figures.paidMinor },
                    language,
                  ).text,
                })}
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
        {problem !== null && problem !== 'wallet' && problem !== 'proceeds' && (
          <AlertText style={{ color: colors.expense }}>{t(assetMessageOf(problem))}</AlertText>
        )}
        <View style={styles.actions}>
          <Button kind="secondary" label={t('common.cancel')} onPress={onDone} />
          <Button
            label={t(form.kind === 'sold' ? 'asset.sell.confirmSold' : 'asset.sell.confirmClosed')}
            disabled={busy}
            testID="asset-sell-confirm"
            onPress={() => {
              const first = assetDisposalProblem(asset, options, today, form);
              if (first) {
                setProblem(first);
                return;
              }
              setBusy(true);
              setProblem(null);
              disposeAsset(deps, active, asset, options, ids.movementId, form, ids.key)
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
    </Card>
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
    </Screen>
  );
}

const styles = StyleSheet.create({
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
});
