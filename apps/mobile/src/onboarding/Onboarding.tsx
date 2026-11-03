import {
  OnboardingError,
  currencyDecimals,
  previewOpeningBalance,
  profileFormError,
  type OnboardingField,
} from '@expense-planner/application';
import {
  LANGUAGES,
  MIN_TOUCH_TARGET,
  RADIUS,
  SPACE,
  TYPE,
  currencyOptions,
  filterCurrencies,
} from '@expense-planner/ui';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useApp } from '../app-state/AppProvider.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { Field } from '../components/Field.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useTheme } from '../theme/useTheme.ts';

type Step = 'language' | 'profile' | 'privacy' | 'wallet';
const STEPS: readonly Step[] = ['language', 'profile', 'privacy', 'wallet'];
const SHOWN_CURRENCIES = 40;

/** S01 onboarding and local profile (EP-008). Works offline; nothing is uploaded. */
export function Onboarding() {
  const { app, createProfile, createWallet, finishOnboarding } = useApp();
  const { language, setLanguage, t } = useLanguage();
  const colors = useTheme();
  const active = app.status === 'onboarding' ? app.active : null;
  const [step, setStep] = useState<Step>(active ? 'wallet' : 'language');
  const [currency, setCurrency] = useState('SAR');
  const [query, setQuery] = useState('');
  const [name, setName] = useState('');
  const [fieldError, setFieldError] = useState<OnboardingField | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [walletName, setWalletName] = useState<string | null>(null);
  const [opening, setOpening] = useState('');

  const options = useMemo(() => currencyOptions(language), [language]);
  const shown = filterCurrencies(options, query).slice(0, SHOWN_CURRENCIES);
  const baseCurrency = active?.profile.baseCurrency ?? 'SAR';
  const preview = opening.trim() === '' ? null : previewOpeningBalance(opening, baseCurrency);

  const go = (next: Step) => {
    setFieldError(null);
    setFailed(false);
    setStep(next);
  };

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setFailed(false);
    try {
      await work();
    } catch (error) {
      if (error instanceof OnboardingError) setFieldError(error.field);
      else setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  const index = STEPS.indexOf(step) + 1;
  const text = { color: colors.text };
  const muted = { color: colors.textMuted };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        testID="screen-S01"
      >
        <Text style={[styles.caption, muted]}>
          {t('onboarding.step', { current: String(index), total: String(STEPS.length) })}
        </Text>

        {step === 'language' && (
          <>
            <Text accessibilityRole="header" style={[styles.title, text]}>
              {t('onboarding.language.title')}
            </Text>
            <Text style={[styles.body, muted]}>{t('onboarding.language.body')}</Text>
            <View style={styles.row} accessibilityRole="radiogroup">
              {LANGUAGES.map((option) => {
                const selected = language === option;
                return (
                  <Pressable
                    key={option}
                    testID={`onboarding-language-${option}`}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected }}
                    accessibilityLanguage={option}
                    onPress={() => setLanguage(option)}
                    style={[
                      styles.segment,
                      {
                        backgroundColor: selected ? colors.primary : colors.surfaceAlt,
                        borderColor: selected ? colors.primary : colors.border,
                      },
                    ]}
                  >
                    <Text style={{ color: selected ? colors.onPrimary : colors.text }}>
                      {t(`language.${option}`)}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <View style={styles.actions}>
              <Button label={t('common.continue')} onPress={() => go('profile')} />
            </View>
          </>
        )}

        {step === 'profile' && (
          <>
            <Text accessibilityRole="header" style={[styles.title, text]}>
              {t('onboarding.profile.title')}
            </Text>
            <Field
              label={t('onboarding.currency')}
              hint={t('onboarding.currency.hint')}
              placeholder={t('onboarding.currency.search')}
              value={query}
              onChangeText={setQuery}
              testID="currency-search"
              error={fieldError === 'currency' ? t('onboarding.error.currency') : null}
            />
            <View
              accessibilityRole="radiogroup"
              style={[
                styles.choices,
                { borderColor: colors.border, backgroundColor: colors.surface },
              ]}
            >
              {shown.length === 0 && (
                <Text style={[styles.choice, muted]}>{t('onboarding.currency.none')}</Text>
              )}
              {shown.map((option, i) => {
                const selected = currency === option.code;
                return (
                  <Pressable
                    key={option.code}
                    testID={`currency-${option.code}`}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected }}
                    accessibilityLabel={`${option.name}, ${option.code}`}
                    onPress={() => setCurrency(option.code)}
                    style={[
                      styles.choice,
                      i > 0 && {
                        borderTopWidth: StyleSheet.hairlineWidth,
                        borderTopColor: colors.border,
                      },
                      selected && { backgroundColor: colors.surfaceAlt },
                    ]}
                  >
                    <Text style={[styles.choiceName, text, selected && styles.bold]}>
                      {option.name}
                    </Text>
                    <Text style={[styles.caption, muted]}>{option.code}</Text>
                  </Pressable>
                );
              })}
            </View>
            <Field
              label={t('onboarding.name')}
              value={name}
              onChangeText={setName}
              autoComplete="name"
              testID="profile-name"
              error={fieldError === 'name' ? t('onboarding.error.name') : null}
            />
            <View style={styles.actions}>
              <Button kind="secondary" label={t('common.back')} onPress={() => go('language')} />
              <Button
                label={t('common.continue')}
                onPress={() => {
                  const problem = profileFormError({ name, baseCurrency: currency });
                  if (problem) setFieldError(problem);
                  else go('privacy');
                }}
              />
            </View>
          </>
        )}

        {step === 'privacy' && (
          <>
            <Text accessibilityRole="header" style={[styles.title, text]}>
              {t('onboarding.privacy.title')}
            </Text>
            <Text style={[styles.body, muted]}>{t('onboarding.privacy.body')}</Text>
            <Text style={[styles.body, muted]}>{t('onboarding.privacy.sync')}</Text>
            {failed && (
              <Text accessibilityRole="alert" style={[styles.body, { color: colors.expense }]}>
                {t('error.generic')}
              </Text>
            )}
            <View style={styles.actions}>
              <Button kind="secondary" label={t('common.back')} onPress={() => go('profile')} />
              <Button
                label={t('onboarding.continueOffline')}
                disabled={busy}
                onPress={() =>
                  void run(async () => {
                    await createProfile({ name, locale: language, baseCurrency: currency });
                    go('wallet');
                  })
                }
              />
            </View>
          </>
        )}

        {step === 'wallet' && (
          <>
            <Text accessibilityRole="header" style={[styles.title, text]}>
              {t('onboarding.wallet.title')}
            </Text>
            <Text style={[styles.body, muted]}>{t('onboarding.wallet.body')}</Text>
            <Field
              label={t('onboarding.wallet.name')}
              value={walletName ?? t('onboarding.wallet.defaultName')}
              onChangeText={setWalletName}
              testID="wallet-name"
              error={fieldError === 'walletName' ? t('onboarding.error.walletName') : null}
            />
            <Field
              label={t('onboarding.wallet.opening')}
              hint={t('onboarding.wallet.openingHint')}
              value={opening}
              onChangeText={setOpening}
              keyboardType="numbers-and-punctuation"
              ltr
              testID="wallet-opening"
              error={
                fieldError === 'openingBalance'
                  ? t('onboarding.error.openingBalance', {
                      digits: String(currencyDecimals(baseCurrency)),
                    })
                  : null
              }
            />
            {preview !== null && (
              <Card>
                <AmountText money={{ currency: baseCurrency, amountMinor: preview }} />
              </Card>
            )}
            {failed && (
              <Text accessibilityRole="alert" style={[styles.body, { color: colors.expense }]}>
                {t('error.generic')}
              </Text>
            )}
            <View style={styles.actions}>
              <Button
                kind="secondary"
                label={t('onboarding.skip')}
                disabled={busy}
                onPress={finishOnboarding}
              />
              <Button
                label={t('onboarding.wallet.create')}
                disabled={busy}
                onPress={() =>
                  void run(async () => {
                    await createWallet({
                      name: walletName ?? t('onboarding.wallet.defaultName'),
                      openingBalance: opening,
                    });
                    finishOnboarding();
                  })
                }
              />
            </View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  content: { padding: SPACE.lg, paddingBottom: SPACE.xxl, gap: SPACE.sm },
  caption: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
  title: { fontSize: TYPE.title.size, lineHeight: TYPE.title.lineHeight, fontWeight: '700' },
  body: { fontSize: TYPE.body.size, lineHeight: TYPE.body.lineHeight },
  row: { flexDirection: 'row', gap: SPACE.sm, marginTop: SPACE.lg },
  segment: {
    minHeight: MIN_TOUCH_TARGET,
    minWidth: 120,
    paddingHorizontal: SPACE.lg,
    borderWidth: 1,
    borderRadius: RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  choices: {
    marginTop: SPACE.sm,
    borderWidth: 1,
    borderRadius: RADIUS.md,
    overflow: 'hidden',
  },
  choice: {
    minHeight: MIN_TOUCH_TARGET,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    paddingHorizontal: SPACE.md,
  },
  choiceName: { flex: 1, fontSize: TYPE.body.size },
  bold: { fontWeight: '600' },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: SPACE.sm,
    marginTop: SPACE.xl,
  },
});
