import {
  RateError,
  deleteExchangeRate,
  ratesView,
  saveExchangeRate,
  type RateProblem,
} from '@expense-planner/application';
import type { ExchangeRate } from '@expense-planner/contracts';
import { SPACE, TYPE, formatLocalDate, type MessageKey } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { Text } from '../components/Text.tsx';
import { useServices } from '../app-state/AppProvider.tsx';
import { AlertText } from '../components/AlertText.tsx';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { CurrencyPicker } from '../components/CurrencyPicker.tsx';
import { Field } from '../components/Field.tsx';
import { Screen } from '../components/Screen.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDates } from '../language/useDates.ts';
import { useTheme } from '../theme/useTheme.ts';

type Problem = RateProblem | 'generic';

const MESSAGES: Record<Problem, MessageKey> = {
  currency: 'rates.error.currency',
  rate: 'rates.error.rate',
  conflict: 'rates.error.conflict',
  notFound: 'rates.error.notFound',
  upgradeRequired: 'rates.error.upgradeRequired',
  generic: 'error.generic',
};

const problemOf = (error: unknown): Problem =>
  error instanceof RateError ? error.problem : 'generic';

/** EP-030 manual exchange rates, reached from S16. */
export function RatesScreen() {
  const { deps, active } = useServices();
  const { t, language } = useLanguage();
  const dates = useDates();
  const colors = useTheme();
  const view = useQuery({ queryKey: ['rates', 'view'], queryFn: () => ratesView(active) });
  const [editing, setEditing] = useState<ExchangeRate | null>(null);
  const [currency, setCurrency] = useState('');
  const [rate, setRate] = useState('');
  const [problem, setProblem] = useState<Problem | null>(null);
  const [busy, setBusy] = useState(false);
  const base = view.data?.baseCurrency ?? active.profile.baseCurrency;

  const reset = () => {
    setEditing(null);
    setCurrency('');
    setRate('');
    setProblem(null);
  };
  const remove = (r: ExchangeRate) =>
    Alert.alert(t('rates.deleteTitle', { currency: r.currency }), t('rates.deleteBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('rates.delete'),
        style: 'destructive',
        onPress: () => {
          setProblem(null);
          deleteExchangeRate(deps, active, r.id, r.version)
            .then(() => {
              if (editing?.id === r.id) reset();
            })
            .catch((error: unknown) => setProblem(problemOf(error)));
        },
      },
    ]);
  const row = (r: ExchangeRate, usable: boolean) => (
    <View key={r.id} style={styles.row} testID={`rate-${r.currency}`}>
      <Text style={[styles.body, { color: colors.text, writingDirection: 'ltr' }]}>
        {t('rates.row', { currency: r.currency, rate: r.rate, base: r.quoteCurrency })}
      </Text>
      <Text style={[styles.caption, { color: colors.textMuted }]}>
        {t('rates.setOn', { date: formatLocalDate(r.setOn, language, dates) })}
      </Text>
      {usable && (
        <Button
          label={t('rates.edit')}
          onPress={() => {
            setEditing(r);
            setCurrency(r.currency);
            setRate(r.rate);
            setProblem(null);
          }}
          testID={`rate-edit-${r.currency}`}
        />
      )}
      <Button
        label={t('rates.delete')}
        onPress={() => remove(r)}
        testID={`rate-delete-${r.currency}`}
      />
    </View>
  );

  return (
    <Screen title={t('settings.rates')} testID="screen-rates" avoidKeyboard>
      <Text style={[styles.caption, { color: colors.textMuted }]}>{t('rates.intro')}</Text>
      {view.isError && (
        <ScreenError message={t('error.generic')} onRetry={() => void view.refetch()} />
      )}
      {view.data && (
        <>
          <Card>
            {view.data.rates.length === 0 ? (
              <Text style={[styles.body, { color: colors.textMuted }]}>{t('rates.empty')}</Text>
            ) : (
              view.data.rates.map((r) => row(r, true))
            )}
            {view.data.missing.length > 0 && (
              <Text style={[styles.caption, { color: colors.textMuted }]} testID="rates-missing">
                {t('rates.missing', { currencies: view.data.missing.join(', ') })}
              </Text>
            )}
          </Card>
          <Card title={editing ? t('rates.edit') : t('rates.add')}>
            {editing ? (
              <Text style={[styles.body, { color: colors.text }]}>{editing.currency}</Text>
            ) : (
              <CurrencyPicker
                label={t('rates.currency')}
                hint=""
                value={currency}
                onChange={setCurrency}
                error={problem === 'currency' ? t('rates.error.currency', { base }) : null}
              />
            )}
            <Field
              label={t('rates.rate', { currency: currency || '…', base })}
              value={rate}
              onChangeText={setRate}
              keyboardType="decimal-pad"
              ltr
              error={problem === 'rate' ? t('rates.error.rate') : null}
              testID="rate-value"
            />
            {problem !== null && problem !== 'currency' && problem !== 'rate' && (
              <AlertText style={{ color: colors.expense }}>{t(MESSAGES[problem])}</AlertText>
            )}
            {editing && <Button label={t('common.cancel')} onPress={reset} />}
            <Button
              kind="primary"
              label={t('rates.save')}
              disabled={busy}
              testID="rate-save"
              onPress={() => {
                setBusy(true);
                setProblem(null);
                saveExchangeRate(
                  deps,
                  active,
                  { currency, rate },
                  editing?.version ??
                    view.data.rates.find((r) => r.currency === currency)?.version ??
                    null,
                )
                  .then(reset)
                  .catch((error: unknown) => setProblem(problemOf(error)))
                  .finally(() => setBusy(false));
              }}
            />
          </Card>
          {view.data.otherRates.length > 0 && (
            <Card title={t('rates.other')}>
              <Text style={[styles.caption, { color: colors.textMuted }]}>
                {t('rates.other.hint', { base })}
              </Text>
              {view.data.otherRates.map((r) => row(r, false))}
            </Card>
          )}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { gap: SPACE.xs, marginTop: SPACE.md },
  body: { fontSize: TYPE.body.size, lineHeight: TYPE.body.lineHeight },
  caption: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
});
