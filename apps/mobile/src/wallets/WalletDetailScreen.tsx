import {
  adjustWalletBalance,
  archiveWallet,
  correctWalletOpening,
  deleteWallet,
  previewDifference,
  unarchiveWallet,
  updateWallet,
  walletDetailsFormOf,
  walletDetailsInputOf,
  walletDetailsOf,
  walletClassificationOf,
  walletClassificationOptions,
  walletBalanceView,
  walletDetail,
  type WalletDetail,
} from '@expense-planner/application';
import {
  RADIUS,
  SPACE,
  TYPE,
  formatLocalDate,
  translate,
  walletIconName,
  type IconName,
} from '@expense-planner/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Text } from '../components/Text.tsx';
import { useServices } from '../app-state/AppProvider.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import {
  BalanceLines,
  CurrencyAmountInput,
  PremiumBalanceCard,
  TransactionListItem,
} from '../components/premium.tsx';
import { Field } from '../components/Field.tsx';
import { Screen } from '../components/Screen.tsx';
import { debtRoute } from '../debts/parts.ts';
import { assetRoute } from '../assets/parts.ts';
import { InvestmentWalletSection } from '../investments/InvestmentWalletSection.tsx';
import { holdingRoute } from '../investments/parts.ts';
import { detailRoute, editorRoute } from '../transactions/parts.ts';
import { ConflictBanner } from '../sync/ConflictReview.tsx';
import { useToast } from '../components/Toast.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDates } from '../language/useDates.ts';
import { useTheme } from '../theme/useTheme.ts';
import { ErrorText, TypeChoice, problemOf, useProblemText, type Problem } from './parts.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { CheckList } from '../components/CheckList.tsx';
import {
  CreditPanelCard,
  DETAIL_PROBLEMS,
  WalletCardsSection,
  WalletDetailsFields,
} from './WalletCredit.tsx';
import { NewerVersionNotice } from '../sync/NewerVersionNotice.tsx';

const BALANCE_LABELS = {
  balance: 'wallet.balance',
  amountOwed: 'wallet.amountOwed',
  creditBalance: 'wallet.creditBalance',
} as const;

type Panel = 'edit' | 'adjust' | 'opening' | null;

/** S07 wallet detail (EP-009). Every change goes through a use case. */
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

export function WalletDetailScreen({ id }: { id: string }) {
  const { active } = useServices();
  const { t } = useLanguage();
  const problemText = useProblemText();
  const detail = useQuery({
    queryKey: ['wallets', 'detail', id],
    queryFn: () => walletDetail(active, id),
  });
  if (detail.isPending) return <Screen title={t('common.loading')}>{null}</Screen>;
  if (detail.isError) {
    return (
      <Screen title={t('screen.S07')} testID="screen-S07">
        <ScreenError
          message={problemText(problemOf(detail.error)) ?? t('error.generic')}
          onRetry={() => void detail.refetch()}
        />
      </Screen>
    );
  }
  return <WalletView detail={detail.data} refreshing={detail.isFetching} />;
}

function WalletView({ detail, refreshing }: { detail: WalletDetail; refreshing: boolean }) {
  const toast = useToast();
  const { deps, active } = useServices();
  const { language, t } = useLanguage();
  const dates = useDates();
  const colors = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();
  const problemText = useProblemText();
  const { wallet, balanceMinor, openingMinor, history, inUse } = detail;
  const large = useWindowDimensions().fontScale >= 1.3;
  const money = (amountMinor: number) => ({ currency: wallet.currency, amountMinor });
  const [panel, setPanel] = useState<Panel>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState(wallet.name);
  const [type, setType] = useState<string>(wallet.type);
  const [classification, setClassification] = useState(() => walletClassificationOf(wallet));
  const offered = walletClassificationOptions(type);
  // EP-041: bank details and credit terms, in their own record (option A).
  const storedDetails = useQuery({
    queryKey: ['wallets', 'details', wallet.id],
    queryFn: () => walletDetailsOf(active, wallet.id),
  });
  const [detailsForm, setDetailsForm] = useState(() => walletDetailsFormOf(null, wallet));
  const [amount, setAmount] = useState('');
  // New key each time a posting panel opens: one confirmation posts at most once.
  const [key, setKey] = useState(() => deps.ids.newId());
  const archived = wallet.archivedAt !== null;
  const view = walletBalanceView(wallet.type, balanceMinor);
  const muted = { color: colors.textMuted };
  // Cached details can be out of date until a refresh ends, and their version with them.
  const locked = busy || refreshing;
  // A form saves against the version it was opened with, so a later change is a conflict.
  const [opened, setOpened] = useState(wallet);

  const open = (next: Panel) => {
    setPanel(next);
    setOpened(wallet);
    setProblem(null);
    setAmount('');
    setName(wallet.name);
    setType(wallet.type);
    setClassification(walletClassificationOf(wallet));
    setDetailsForm(walletDetailsFormOf(storedDetails.data ?? null, wallet));
    setKey(deps.ids.newId());
  };

  const run = (work: () => Promise<unknown>, after?: () => void) => {
    setBusy(true);
    setProblem(null);
    work()
      .then(() => {
        setPanel(null);
        after?.();
      })
      .catch((error: unknown) => setProblem(problemOf(error)))
      .finally(() => setBusy(false));
  };

  const confirmDelete = () =>
    Alert.alert(
      translate(language, 'wallet.delete'),
      translate(language, 'wallet.deleteConfirm', { name: wallet.name }),
      [
        { text: translate(language, 'common.cancel'), style: 'cancel' },
        {
          text: translate(language, 'wallet.delete'),
          style: 'destructive',
          onPress: () =>
            run(
              () => deleteWallet(deps, active, wallet),
              () => router.back(),
            ),
        },
      ],
    );

  const base = panel === 'opening' ? openingMinor : balanceMinor;
  const difference = previewDifference(amount, wallet, base);

  return (
    <Screen title={wallet.name} testID="screen-S07">
      <NewerVersionNotice id={wallet.id} />
      <Text style={[styles.caption, muted]}>
        {t(`walletType.${wallet.type}`)} · {wallet.currency}
      </Text>
      {archived && <Text style={[styles.body, muted]}>{t('wallet.archivedNote')}</Text>}
      <ConflictBanner />

      <PremiumBalanceCard
        label={t(BALANCE_LABELS[view.label])}
        labelTestID="balance-label"
        money={money(view.amountMinor)}
        icon={walletIconName(wallet.type)}
        amountTestID="balance"
        compact={large}
      >
        <BalanceLines
          lines={[{ label: t('wallet.opening'), money: money(openingMinor), testID: 'opening' }]}
        />
        {view.warnNegative && (
          <Text
            style={[
              styles.warning,
              styles.heroWarning,
              { color: colors.onHero, borderColor: colors.warning },
            ]}
          >
            {t('wallet.negativeWarning')}
          </Text>
        )}
      </PremiumBalanceCard>

      {problem === 'conflict' && (
        <Card>
          <ErrorText text={t('wallet.error.conflict')} />
          <Button
            kind="secondary"
            label={t('startup.reloadAction')}
            onPress={() => {
              setProblem(null);
              setPanel(null);
              void queryClient.invalidateQueries({ queryKey: ['wallets'] });
            }}
          />
        </Card>
      )}

      {!archived && (
        <View style={styles.actions}>
          <Button
            size="compact"
            label={t('wallet.addTransaction')}
            testID="wallet-add-entry"
            onPress={() => router.push(editorRoute({ action: 'create', walletId: wallet.id }))}
          />
          <Button
            size="compact"
            kind="secondary"
            label={t('wallet.transfer')}
            testID="wallet-transfer"
            onPress={() =>
              router.push(editorRoute({ action: 'create', type: 'transfer', walletId: wallet.id }))
            }
          />
        </View>
      )}

      <View style={styles.actions}>
        <Button
          size="compact"
          kind="secondary"
          label={t('wallet.edit')}
          disabled={locked}
          onPress={() => open('edit')}
        />
        {!archived && (
          <>
            <Button
              size="compact"
              kind="secondary"
              label={t('wallet.adjust')}
              disabled={locked}
              onPress={() => open('adjust')}
            />
            <Button
              size="compact"
              kind="secondary"
              label={t('wallet.correctOpening')}
              disabled={locked}
              onPress={() => open('opening')}
            />
          </>
        )}
        <Button
          size="compact"
          kind="secondary"
          label={t(archived ? 'wallet.unarchive' : 'wallet.archive')}
          disabled={locked}
          onPress={() =>
            run(() =>
              archived
                ? unarchiveWallet(deps, active, wallet)
                : archiveWallet(deps, active, wallet),
            )
          }
        />
        {!inUse && (
          <Button
            size="compact"
            kind="secondary"
            label={t('wallet.delete')}
            disabled={locked}
            onPress={confirmDelete}
          />
        )}
      </View>
      {inUse && <Text style={[styles.body, muted]}>{t('wallet.inUse')}</Text>}

      {panel === 'edit' && (
        <Card>
          <Field
            label={t('wallet.name')}
            value={name}
            onChangeText={setName}
            testID="edit-name"
            error={problem === 'name' ? problemText('name') : null}
          />
          <TypeChoice value={type} onChange={setType} />
          {(offered.includeInAvailableCash || offered.isRestricted) && (
            <>
              <CheckList
                label={t('wallet.availability')}
                items={(['includeInAvailableCash', 'isRestricted'] as const)
                  .filter((key) => offered[key])
                  .map((key) => ({
                    value: key,
                    label: t(key === 'isRestricted' ? 'wallet.restricted' : 'wallet.availableCash'),
                  }))}
                selected={(['includeInAvailableCash', 'isRestricted'] as const).filter(
                  (key) => offered[key] && classification[key],
                )}
                onToggle={(value) => {
                  const key = value as keyof typeof classification;
                  setClassification((c) => ({ ...c, [key]: !c[key] }));
                }}
                testID="edit-availability"
              />
              {offered.includeInAvailableCash && (
                <Text style={[styles.body, muted]}>{t('wallet.availableCash.hint')}</Text>
              )}
              <Text style={[styles.body, muted]}>{t('wallet.restricted.hint')}</Text>
            </>
          )}
          <WalletDetailsFields
            type={type}
            currency={wallet.currency}
            value={detailsForm}
            onChange={setDetailsForm}
            problem={problem}
          />
          <View style={styles.actions}>
            <Button kind="secondary" label={t('common.cancel')} onPress={() => setPanel(null)} />
            <Button
              label={t('common.save')}
              disabled={locked}
              testID="wallet-edit-save"
              onPress={() =>
                run(
                  () =>
                    updateWallet(deps, active, opened, {
                      name,
                      type,
                      ...classification,
                      details: walletDetailsInputOf(detailsForm, type, opened.currency),
                    }),
                  toast.saved,
                )
              }
            />
          </View>
        </Card>
      )}

      {(panel === 'adjust' || panel === 'opening') && (
        <Card>
          <Text style={[styles.body, muted]}>
            {t(panel === 'adjust' ? 'wallet.adjust.body' : 'wallet.correctOpening.body')}
          </Text>
          <CurrencyAmountInput
            compact
            currency={wallet.currency}
            label={t(panel === 'adjust' ? 'wallet.adjust.actual' : 'wallet.correctOpening.new')}
            {...(wallet.type === 'credit' ? { hint: t('wallet.creditEntryHint') } : {})}
            value={amount}
            onChange={setAmount}
            keyboardType="numbers-and-punctuation"
            testID="wallet-amount"
            error={problem === 'amount' ? problemText('amount', wallet.currency) : null}
          />
          {difference !== null &&
            (difference === 0 ? (
              <Text style={[styles.body, muted]}>{t('wallet.noChange')}</Text>
            ) : (
              <View style={styles.inline} testID="difference">
                <Text style={[styles.body, muted]}>{t('wallet.difference')}</Text>
                <AmountText money={money(difference)} />
              </View>
            ))}
          <View style={styles.actions}>
            <Button kind="secondary" label={t('common.cancel')} onPress={() => setPanel(null)} />
            <Button
              label={t('common.confirm')}
              disabled={locked}
              onPress={() =>
                run(
                  () =>
                    panel === 'adjust'
                      ? adjustWalletBalance(deps, active, wallet, amount, key)
                      : correctWalletOpening(deps, active, wallet, amount, key),
                  toast.saved,
                )
              }
            />
          </View>
        </Card>
      )}
      {problem !== null &&
        !['conflict', 'name', 'amount', ...DETAIL_PROBLEMS].includes(problem) && (
          <ErrorText text={problemText(problem)} />
        )}

      {/* EP-041: the credit panel, a bank's details, and the wallet's cards. */}
      {wallet.type === 'credit' && (
        <CreditPanelCard walletId={wallet.id} active={!archived && wallet.deletedAt === null} />
      )}
      {storedDetails.data && (storedDetails.data.bankName || storedDetails.data.accountLast4) && (
        <Text style={[styles.body, muted]} testID="bank-meta">
          {[
            storedDetails.data.bankName,
            storedDetails.data.accountLast4 ? `··${storedDetails.data.accountLast4}` : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </Text>
      )}
      <WalletCardsSection wallet={wallet} />
      <InvestmentWalletSection wallet={wallet} />

      <Text accessibilityRole="header" style={[styles.section, { color: colors.text }]}>
        {t('wallet.history')}
      </Text>
      {/* D4: the shared row, keeping the movement labels and "Balance after". */}
      <View
        style={[
          styles.historyCard,
          { backgroundColor: colors.surface, borderColor: colors.border },
        ]}
      >
        {history.map(({ entry, kind, link, runningMinor, debtId, assetId, holdingId }, index) => {
          const opens = link !== null || debtId !== null || assetId !== null || holdingId !== null;
          return (
            <View
              key={entry.id}
              style={index === 0 ? undefined : [styles.divider, { borderColor: colors.border }]}
            >
              <TransactionListItem
                icon={historyIcon(kind, entry.deltaMinor)}
                title={link?.type === 'transfer' ? t('history.transfer') : t(`history.${kind}`)}
                meta={formatLocalDate(entry.occurredLocalDate, language, dates)}
                money={money(entry.deltaMinor)}
                testID={`history-${kind}`}
                role="link"
                {...(opens
                  ? {
                      onPress: () => {
                        if (link) router.push(detailRoute(link));
                        else if (debtId !== null) router.push(debtRoute(debtId));
                        else if (assetId !== null) router.push(assetRoute(assetId));
                        else if (holdingId !== null) router.push(holdingRoute(holdingId));
                      },
                    }
                  : {})}
              >
                <View style={styles.after}>
                  <Text style={[styles.caption, muted]}>{t('wallet.balanceAfter')}</Text>
                  <AmountText money={money(runningMinor)} size="label" />
                </View>
              </TransactionListItem>
            </View>
          );
        })}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  caption: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
  body: { fontSize: TYPE.body.size, lineHeight: TYPE.body.lineHeight },
  label: { fontSize: TYPE.label.size, fontWeight: '600' },
  warning: { fontSize: TYPE.label.size, fontWeight: '600' },
  inline: {
    flexDirection: 'row',
    // At large text an amount moves below its label instead of running off screen (EP-025).
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: SPACE.sm,
  },
  end: { alignItems: 'flex-end' },
  heroWarning: { borderStartWidth: 3, paddingStart: SPACE.xs, alignSelf: 'flex-start' },
  historyCard: {
    marginTop: SPACE.sm,
    paddingHorizontal: SPACE.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.lg,
  },
  divider: { borderTopWidth: StyleSheet.hairlineWidth },
  after: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: SPACE.xs },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm, marginTop: SPACE.lg },
  section: { fontSize: TYPE.title.size, fontWeight: '700', marginTop: SPACE.xl },
  item: {
    marginTop: SPACE.sm,
    padding: SPACE.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.md,
    gap: 2,
  },
});
