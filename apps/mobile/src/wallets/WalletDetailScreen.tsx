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
  walletBalanceView,
  walletDetail,
  type WalletDetail,
} from '@expense-planner/application';
import { RADIUS, SPACE, TYPE, formatLocalDate, translate } from '@expense-planner/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../components/Text.tsx';
import { useServices } from '../app-state/AppProvider.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { Field } from '../components/Field.tsx';
import { Screen } from '../components/Screen.tsx';
import { debtRoute } from '../debts/parts.ts';
import { detailRoute, editorRoute } from '../transactions/parts.ts';
import { ConflictBanner } from '../sync/ConflictReview.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useTheme } from '../theme/useTheme.ts';
import { ErrorText, TypeChoice, problemOf, useProblemText, type Problem } from './parts.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { CheckList } from '../components/CheckList.tsx';

const BALANCE_LABELS = {
  balance: 'wallet.balance',
  amountOwed: 'wallet.amountOwed',
  creditBalance: 'wallet.creditBalance',
} as const;

type Panel = 'edit' | 'adjust' | 'opening' | null;

/** S07 wallet detail (EP-009). Every change goes through a use case. */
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
  const { deps, active } = useServices();
  const { language, t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();
  const problemText = useProblemText();
  const { wallet, balanceMinor, openingMinor, history, inUse } = detail;
  const money = (amountMinor: number) => ({ currency: wallet.currency, amountMinor });
  const [panel, setPanel] = useState<Panel>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState(wallet.name);
  const [type, setType] = useState<string>(wallet.type);
  const [classification, setClassification] = useState(() => walletClassificationOf(wallet));
  const offered = walletClassificationOptions(type);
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
      <Text style={[styles.caption, muted]}>
        {t(`walletType.${wallet.type}`)} · {wallet.currency}
      </Text>
      {archived && <Text style={[styles.body, muted]}>{t('wallet.archivedNote')}</Text>}
      <ConflictBanner />

      <Card>
        <Text style={[styles.label, { color: colors.text }]} testID="balance-label">
          {t(BALANCE_LABELS[view.label])}
        </Text>
        <View testID="balance">
          <AmountText money={money(view.amountMinor)} />
        </View>
        {view.warnNegative && (
          <Text style={[styles.warning, { color: colors.warning }]}>
            {t('wallet.negativeWarning')}
          </Text>
        )}
        <View style={styles.inline}>
          <Text style={[styles.body, muted]}>{t('wallet.opening')}</Text>
          <View testID="opening">
            <AmountText money={money(openingMinor)} />
          </View>
        </View>
      </Card>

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
            label={t('wallet.addTransaction')}
            testID="wallet-add-entry"
            onPress={() => router.push(editorRoute({ action: 'create', walletId: wallet.id }))}
          />
          <Button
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
          kind="secondary"
          label={t('wallet.edit')}
          disabled={locked}
          onPress={() => open('edit')}
        />
        {!archived && (
          <>
            <Button
              kind="secondary"
              label={t('wallet.adjust')}
              disabled={locked}
              onPress={() => open('adjust')}
            />
            <Button
              kind="secondary"
              label={t('wallet.correctOpening')}
              disabled={locked}
              onPress={() => open('opening')}
            />
          </>
        )}
        <Button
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
          <View style={styles.actions}>
            <Button kind="secondary" label={t('common.cancel')} onPress={() => setPanel(null)} />
            <Button
              label={t('common.save')}
              disabled={locked}
              onPress={() =>
                run(() => updateWallet(deps, active, opened, { name, type, ...classification }))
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
          <Field
            label={t(panel === 'adjust' ? 'wallet.adjust.actual' : 'wallet.correctOpening.new')}
            {...(wallet.type === 'credit' ? { hint: t('wallet.creditEntryHint') } : {})}
            value={amount}
            onChangeText={setAmount}
            keyboardType="numbers-and-punctuation"
            ltr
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
                run(() =>
                  panel === 'adjust'
                    ? adjustWalletBalance(deps, active, wallet, amount, key)
                    : correctWalletOpening(deps, active, wallet, amount, key),
                )
              }
            />
          </View>
        </Card>
      )}
      {problem !== null && !['conflict', 'name', 'amount'].includes(problem) && (
        <ErrorText text={problemText(problem)} />
      )}

      <Text accessibilityRole="header" style={[styles.section, { color: colors.text }]}>
        {t('wallet.history')}
      </Text>
      {history.map(({ entry, kind, link, runningMinor, debtId }) => (
        <Pressable
          key={entry.id}
          testID={`history-${kind}`}
          accessibilityRole={link === null && debtId === null ? undefined : 'link'}
          disabled={link === null && debtId === null}
          onPress={() => {
            if (link) router.push(detailRoute(link));
            else if (debtId !== null) router.push(debtRoute(debtId));
          }}
          style={[styles.item, { backgroundColor: colors.surface, borderColor: colors.border }]}
        >
          <View style={styles.inline}>
            <Text style={[styles.label, { color: colors.text }]}>
              {link?.type === 'transfer' ? t('history.transfer') : t(`history.${kind}`)}
            </Text>
            <AmountText money={money(entry.deltaMinor)} />
          </View>
          <View style={styles.inline}>
            <Text style={[styles.caption, muted]}>
              {formatLocalDate(entry.occurredLocalDate, language)}
            </Text>
            <Text style={[styles.caption, muted]}>{t('wallet.balanceAfter')}</Text>
          </View>
          <View style={styles.end}>
            <AmountText money={money(runningMinor)} />
          </View>
        </Pressable>
      ))}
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
