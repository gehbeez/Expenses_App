// EP-041 (ADR-032 as amended; Batch 11 D10, D12, O2) on Android: S07's bank and credit fields,
// the credit panel and the wallet's cards, as on web. Cards are labels only: nothing posts.
import {
  archiveCard,
  CardError,
  cardFormOf,
  creditPanel,
  historyFilterToParams,
  restoreCard,
  saveCardForm,
  walletCardKind,
  walletCards,
  type CardForm,
  type CardProblem,
  type WalletDetailsForm,
  type WalletProblem,
} from '@expense-planner/application';
import {
  CardNetworkSchema,
  type HistoryFilter,
  type PaymentCard,
  type Wallet,
} from '@expense-planner/contracts';
import {
  cardLabel,
  formatAmount,
  formatLocalDate,
  toIsolatedText,
  type MessageKey,
} from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useServices } from '../app-state/AppProvider.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { ChoiceList } from '../components/ChoiceList.tsx';
import { Field } from '../components/Field.tsx';
import { Text } from '../components/Text.tsx';
import { useToast } from '../components/Toast.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDates } from '../language/useDates.ts';
import { ReminderField } from '../reminders/ReminderField.tsx';
import { useTheme } from '../theme/useTheme.ts';
import { ErrorText } from './parts.tsx';

const DETAIL_ERRORS: Partial<Record<WalletProblem, MessageKey>> = {
  bankName: 'card.error.fullNumber',
  accountLast4: 'card.error.last4',
  creditLimit: 'credit.error.limit',
  statementDay: 'credit.error.statementDay',
  paymentDueDay: 'credit.error.day',
  details: 'card.error.fullNumber',
};

/** Problems these fields show themselves; the screen leaves them to them. */
export const DETAIL_PROBLEMS: readonly string[] = [
  ...Object.keys(DETAIL_ERRORS),
  'cardsOfOtherKind',
];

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
  const colors = useTheme();
  if (type !== 'bank' && type !== 'credit') return null;
  const set = (patch: Partial<WalletDetailsForm>) => onChange({ ...value, ...patch });
  const error = (field: WalletProblem) => {
    const key = problem === field ? DETAIL_ERRORS[field] : undefined;
    return key ? t(key) : null;
  };
  const muted = { color: colors.textMuted };
  return (
    <View style={styles.block} testID="wallet-details-fields">
      <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
        {t('wallet.details.title')}
      </Text>
      <Text style={muted}>{t('card.neverFull')}</Text>
      <Field
        label={t('wallet.details.bankName')}
        value={value.bankName}
        onChangeText={(bankName) => set({ bankName })}
        error={error('bankName') ?? error('details')}
        testID="wallet-bankName"
      />
      <Field
        label={t('wallet.details.accountLast4')}
        hint={t('card.last4.hint')}
        value={value.accountLast4}
        onChangeText={(accountLast4) => set({ accountLast4 })}
        keyboardType="number-pad"
        ltr
        error={error('accountLast4')}
        testID="wallet-accountLast4"
      />
      {type === 'credit' && (
        <>
          <Field
            label={t('credit.limit')}
            hint={t('credit.limit.hint', { currency })}
            value={value.creditLimit}
            onChangeText={(creditLimit) => set({ creditLimit })}
            keyboardType="numbers-and-punctuation"
            ltr
            error={error('creditLimit')}
            testID="wallet-creditLimit"
          />
          <Field
            label={t('credit.statementDay')}
            hint={t('credit.day.hint')}
            value={value.statementDay}
            onChangeText={(statementDay) => set({ statementDay })}
            keyboardType="number-pad"
            ltr
            error={error('statementDay')}
            testID="wallet-statementDay"
          />
          <Field
            label={t('credit.dueDay')}
            value={value.paymentDueDay}
            onChangeText={(paymentDueDay) => set({ paymentDueDay })}
            keyboardType="number-pad"
            ltr
            error={error('paymentDueDay')}
            testID="wallet-paymentDueDay"
          />
          {value.statementDay.trim() !== '' && (
            <ReminderField
              value={value.dueReminderDaysBefore}
              onChange={(days) => set({ dueReminderDaysBefore: days })}
              testID="wallet-due-reminder"
            />
          )}
        </>
      )}
      {problem === 'cardsOfOtherKind' && <ErrorText text={t('card.error.typeChange')} />}
    </View>
  );
}

/** S07's credit panel (D12, O2): five figures under their own labels, worked out from entries. */
export function CreditPanelCard({ walletId, active: open }: { walletId: string; active: boolean }) {
  const { deps, active } = useServices();
  const { language, t } = useLanguage();
  const dates = useDates();
  const colors = useTheme();
  const router = useRouter();
  const panel = useQuery({
    queryKey: ['wallets', 'credit', walletId],
    queryFn: () => creditPanel(deps, active, walletId),
  });
  if (!panel.data) return null;
  const { figures, cycle, current, wallet } = panel.data;
  const money = (amountMinor: number) => ({ currency: wallet.currency, amountMinor });
  const date = (d: string) => formatLocalDate(d, language, dates);
  const muted = { color: colors.textMuted };
  const line = (label: string, value: React.ReactNode, testID: string) => (
    <View style={styles.fact} testID={testID}>
      <Text style={muted}>{label}</Text>
      {typeof value === 'string' ? <Text style={{ color: colors.text }}>{value}</Text> : value}
    </View>
  );
  const cycleRoute = (filter: HistoryFilter) => ({
    pathname: '/transactions' as const,
    params: historyFilterToParams(filter),
  });
  return (
    <Card>
      <View style={styles.block} testID="credit-panel">
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          {t('credit.title')}
        </Text>
        {figures.limitMinor !== null &&
          line(t('credit.limit'), <AmountText money={money(figures.limitMinor)} />, 'credit-limit')}
        {line(
          t('credit.outstanding'),
          <AmountText money={money(figures.outstandingMinor)} />,
          'credit-outstanding',
        )}
        {figures.availableMinor !== null &&
          line(
            t('credit.available'),
            <AmountText money={money(figures.availableMinor)} />,
            'credit-available',
          )}
        {figures.overLimitMinor !== null &&
          line(
            t('credit.overLimit'),
            <AmountText money={money(figures.overLimitMinor)} />,
            'credit-over-limit',
          )}
        {cycle && (
          <>
            {line(
              t('credit.statementBalance', { date: date(cycle.lastStatement) }),
              figures.statementInCredit ? (
                t('credit.inCredit')
              ) : (
                <AmountText money={money(figures.statementBalanceMinor)} />
              ),
              'credit-statement',
            )}
            {line(
              t('credit.leftToPay'),
              figures.leftToPayMinor === 0 ? (
                t('credit.paid')
              ) : (
                <View>
                  <AmountText money={money(figures.leftToPayMinor)} />
                  <Text style={muted}>{t('credit.due', { date: date(cycle.dueDate) })}</Text>
                </View>
              ),
              'credit-left-to-pay',
            )}
            <Text style={muted}>{t('credit.workedOut')}</Text>
          </>
        )}
        {!cycle && <Text style={muted}>{t('credit.noCycle')}</Text>}
        {open && (
          // F-05.06: paying the card is a transfer into it (no expense); S04 opens prefilled and
          // nothing is saved until the user saves.
          <Button
            kind="secondary"
            size="compact"
            label={t('credit.pay')}
            testID="credit-pay"
            onPress={() =>
              router.push({
                pathname: '/add',
                params: {
                  type: 'transfer',
                  to: walletId,
                  ...(cycle && figures.leftToPayMinor > 0
                    ? { amount: String(figures.leftToPayMinor) }
                    : {}),
                },
              })
            }
          />
        )}
        {current && cycle && (
          <View style={styles.block} testID="credit-cycle">
            <Text style={[styles.bold, { color: colors.text }]}>
              {t('credit.thisCycle', { from: date(current.from), next: date(cycle.nextStatement) })}
            </Text>
            {(
              [
                ['credit.cycle.spent', current.totals.spent],
                ['credit.cycle.payments', current.totals.payments],
                ['credit.cycle.refunds', current.totals.refunds],
              ] as const
            ).map(([key, { amountMinor, filter }]) => (
              <Button
                key={key}
                kind="secondary"
                size="compact"
                label={`${t(key)}: ${toIsolatedText(formatAmount(money(amountMinor), language))}`}
                onPress={() => router.push(cycleRoute(filter))}
                testID={`credit-${key.slice('credit.cycle.'.length)}`}
              />
            ))}
            <Text style={muted}>{t('credit.cycle.hint')}</Text>
          </View>
        )}
      </View>
    </Card>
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

/** S07's cards (D10): several per wallet, archived ones kept and marked. */
export function WalletCardsSection({ wallet }: { wallet: Wallet }) {
  const { deps, active } = useServices();
  const { t, language } = useLanguage();
  const colors = useTheme();
  const toast = useToast();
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
  if (walletCardKind(wallet) === null) return null;
  const muted = { color: colors.textMuted };
  const openForm = (card: PaymentCard | 'new') => {
    setEditing(card);
    if (card === 'new') setNewId(deps.ids.newId());
    setForm(cardFormOf(card === 'new' ? null : card));
    setProblem(null);
  };
  const run = (work: () => Promise<unknown>, after?: () => void) => {
    setBusy(true);
    setProblem(null);
    work()
      .then(() => after?.())
      .catch((error: unknown) => setProblem(error instanceof CardError ? error.problem : 'generic'))
      .finally(() => setBusy(false));
  };
  const list = cards.data ?? [];
  return (
    <Card>
      <View style={styles.block} testID="wallet-cards">
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          {t('card.title')}
        </Text>
        {list.length === 0 && <Text style={muted}>{t('card.none')}</Text>}
        {list.map(({ card, expired }) => (
          <View key={card.id} style={styles.block} testID="card-row">
            <Text style={{ color: colors.text }}>{cardLabel(card, language)}</Text>
            {card.expiryMonth !== null && card.expiryYear !== null && (
              <Text style={muted}>
                {t(expired ? 'card.expiredOn' : 'card.expires', {
                  date: `${String(card.expiryMonth).padStart(2, '0')}/${String(card.expiryYear)}`,
                })}
              </Text>
            )}
            {card.archivedAt !== null && <Text style={muted}>{t('card.archived')}</Text>}
            <View style={styles.actions}>
              {card.archivedAt === null ? (
                <>
                  <Button
                    kind="secondary"
                    size="compact"
                    label={t('card.edit')}
                    accessibilityLabel={`${t('card.edit')}: ${card.nickname}`}
                    disabled={busy}
                    onPress={() => openForm(card)}
                    testID="card-edit"
                  />
                  <Button
                    kind="secondary"
                    size="compact"
                    label={t('card.archive')}
                    accessibilityLabel={`${t('card.archive')}: ${card.nickname}`}
                    disabled={busy}
                    onPress={() => run(() => archiveCard(deps, active, card))}
                    testID="card-archive"
                  />
                </>
              ) : (
                <Button
                  kind="secondary"
                  size="compact"
                  label={t('card.restore')}
                  accessibilityLabel={`${t('card.restore')}: ${card.nickname}`}
                  disabled={busy}
                  onPress={() => run(() => restoreCard(deps, active, card))}
                  testID="card-restore"
                />
              )}
            </View>
          </View>
        ))}
        {editing === null && wallet.archivedAt === null && (
          <Button
            kind="secondary"
            size="compact"
            label={t('card.add')}
            onPress={() => openForm('new')}
            testID="card-add"
          />
        )}
        {editing !== null && (
          <View style={styles.block} testID="card-form">
            <Text style={muted}>{t('card.neverFull')}</Text>
            <Field
              label={t('card.nickname')}
              value={form.nickname}
              onChangeText={(nickname) => setForm({ ...form, nickname })}
              error={problem === 'nickname' ? t('card.error.nickname') : null}
              testID="card-nickname"
            />
            <ChoiceList
              label={t('card.network')}
              choices={CardNetworkSchema.options.map((n) => ({
                value: n,
                label: t(`card.network.${n}` as MessageKey),
              }))}
              value={form.network}
              onChange={(n) => setForm({ ...form, network: CardNetworkSchema.parse(n) })}
              testID="card-network"
            />
            <Field
              label={t('card.last4')}
              hint={t('card.last4.hint')}
              value={form.last4}
              onChangeText={(last4) => setForm({ ...form, last4 })}
              keyboardType="number-pad"
              ltr
              error={problem === 'last4' ? t('card.error.last4') : null}
              testID="card-last4"
            />
            <Field
              label={t('card.expiry.month')}
              value={form.expiryMonth}
              onChangeText={(expiryMonth) => setForm({ ...form, expiryMonth })}
              keyboardType="number-pad"
              ltr
              testID="card-month"
            />
            <Field
              label={t('card.expiry.year')}
              value={form.expiryYear}
              onChangeText={(expiryYear) => setForm({ ...form, expiryYear })}
              keyboardType="number-pad"
              ltr
              error={problem === 'expiry' ? t('card.error.expiry') : null}
              testID="card-year"
            />
            {problem !== null && !['nickname', 'last4', 'expiry'].includes(problem) && (
              <ErrorText text={t(CARD_ERRORS[problem] ?? 'error.generic')} />
            )}
            <View style={styles.actions}>
              <Button
                kind="secondary"
                label={t('common.cancel')}
                onPress={() => setEditing(null)}
                testID="card-cancel"
              />
              <Button
                label={t('common.save')}
                disabled={busy}
                onPress={() => {
                  const existing = editing === 'new' ? null : editing;
                  run(
                    () => saveCardForm(deps, active, existing?.id ?? newId, existing, wallet, form),
                    () => {
                      setEditing(null);
                      toast.saved();
                    },
                  );
                }}
                testID="card-save"
              />
            </View>
          </View>
        )}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  block: { gap: 8 },
  title: { fontSize: 16, fontWeight: '600' },
  bold: { fontWeight: '600' },
  fact: { gap: 2 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
