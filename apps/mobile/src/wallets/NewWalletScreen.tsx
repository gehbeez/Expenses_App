import { CurrencyAmountInput } from '../components/premium.tsx';
import { createWallet, previewOpeningBalance } from '@expense-planner/application';
import type { CurrencyCode } from '@expense-planner/contracts';
import { SPACE } from '@expense-planner/ui';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useServices } from '../app-state/AppProvider.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { CurrencyPicker } from '../components/CurrencyPicker.tsx';
import { Field } from '../components/Field.tsx';
import { Screen } from '../components/Screen.tsx';
import { useToast } from '../components/Toast.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { ErrorText, TypeChoice, problemOf, useProblemText, type Problem } from './parts.tsx';

/** S07 create mode (EP-009): the wallet and its OPENING entry in one commit. */
export function NewWalletScreen() {
  const toast = useToast();
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const router = useRouter();
  const problemText = useProblemText();
  const [name, setName] = useState('');
  const [type, setType] = useState('cash');
  const [currency, setCurrency] = useState<CurrencyCode>(active.profile.baseCurrency);
  const [opening, setOpening] = useState('');
  const [problem, setProblem] = useState<Problem | null>(null);
  const [busy, setBusy] = useState(false);
  // One key per form: a repeated tap returns the same wallet.
  const [key] = useState(() => deps.ids.newId());
  const preview = opening.trim() === '' ? null : previewOpeningBalance(opening, currency);

  return (
    <Screen title={t('wallet.newTitle')} testID="screen-S07">
      <Field
        label={t('wallet.name')}
        value={name}
        onChangeText={setName}
        testID="wallet-name"
        error={problem === 'name' ? problemText('name') : null}
      />
      <TypeChoice value={type} onChange={setType} />
      <CurrencyPicker
        label={t('wallet.currency')}
        hint={t('wallet.currencyFixed')}
        value={currency}
        onChange={setCurrency}
      />
      <CurrencyAmountInput
        compact
        currency={currency}
        label={t('wallet.opening')}
        hint={t(type === 'credit' ? 'wallet.creditEntryHint' : 'onboarding.wallet.openingHint')}
        value={opening}
        onChange={setOpening}
        keyboardType="numbers-and-punctuation"
        testID="wallet-opening"
        error={problem === 'amount' ? problemText('amount', currency) : null}
      />
      {preview !== null && (
        <Card>
          <AmountText money={{ currency, amountMinor: preview }} />
        </Card>
      )}
      {problem !== 'name' && problem !== 'amount' && <ErrorText text={problemText(problem)} />}
      <View style={styles.actions}>
        <Button kind="secondary" label={t('common.cancel')} onPress={() => router.back()} />
        <Button
          label={t('onboarding.wallet.create')}
          disabled={busy}
          onPress={() => {
            setBusy(true);
            setProblem(null);
            createWallet(deps, active, { name, type, currency, openingBalance: opening }, key)
              .then((wallet) => {
                toast.saved();
                router.replace(`/wallets/${wallet.id}`);
              })
              .catch((error: unknown) => setProblem(problemOf(error)))
              .finally(() => setBusy(false));
          }}
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: SPACE.sm,
    marginTop: SPACE.xl,
  },
});
