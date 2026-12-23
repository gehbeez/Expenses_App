import {
  OnboardingError,
  currencyDecimals,
  previewOpeningBalance,
  profileFormError,
  type OnboardingField,
} from '@expense-planner/application';
import { LANGUAGES, MIN_TOUCH_TARGET, RADIUS, SPACE, TYPE } from '@expense-planner/ui';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '../components/Text.tsx';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useApp } from '../app-state/AppProvider.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { CurrencyPicker } from '../components/CurrencyPicker.tsx';
import { Field } from '../components/Field.tsx';
import { BrandMark, CurrencyAmountInput } from '../components/premium.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useTheme } from '../theme/useTheme.ts';
import { AlertText } from '../components/AlertText.tsx';
import { RestoreForm } from '../settings/BackupCard.tsx';
import { OnboardingSignIn } from '../sync/CloudScreen.tsx';

type Step = 'language' | 'profile' | 'privacy' | 'wallet';
const STEPS: readonly Step[] = ['language', 'profile', 'privacy', 'wallet'];

/** S01 onboarding and local profile (EP-008). Works offline; nothing is uploaded. */
export function Onboarding() {
  const { app, createProfile, createWallet, finishOnboarding } = useApp();
  const { language, setLanguage, t } = useLanguage();
  const colors = useTheme();
  const active = app.status === 'onboarding' ? app.active : null;
  const [step, setStep] = useState<Step>(active ? 'wallet' : 'language');
  const [currency, setCurrency] = useState('SAR');
  const [name, setName] = useState('');
  const [fieldError, setFieldError] = useState<OnboardingField | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [walletName, setWalletName] = useState<string | null>(null);
  const [opening, setOpening] = useState('');
  const [restoring, setRestoring] = useState(false);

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
        <BrandMark icon="wallets" />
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
                        backgroundColor: selected ? colors.accent : colors.surfaceAlt,
                        borderColor: selected ? colors.accent : colors.border,
                      },
                    ]}
                  >
                    <Text style={{ color: selected ? colors.onAccent : colors.text }}>
                      {t(`language.${option}`)}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <View style={styles.actions}>
              <Button label={t('common.continue')} onPress={() => go('profile')} />
            </View>
            {/* EP-028: a fresh install can start from a backup instead (D6). */}
            {!restoring ? (
              <View style={styles.actions}>
                <Button
                  kind="secondary"
                  label={t('restore.start')}
                  testID="restore-start"
                  onPress={() => setRestoring(true)}
                />
              </View>
            ) : (
              <Card title={t('restore.title')}>
                <RestoreForm replacing={false} />
              </Card>
            )}
            {/* EP-020: optional sign-in; local use never needs it (AT-10). */}
            <View style={styles.actions}>
              <OnboardingSignIn />
            </View>
          </>
        )}

        {step === 'profile' && (
          <>
            <Text accessibilityRole="header" style={[styles.title, text]}>
              {t('onboarding.profile.title')}
            </Text>
            <Field
              label={t('onboarding.name')}
              value={name}
              onChangeText={setName}
              autoComplete="name"
              testID="profile-name"
              error={fieldError === 'name' ? t('onboarding.error.name') : null}
            />
            <CurrencyPicker
              label={t('onboarding.currency')}
              hint={t('onboarding.currency.hint')}
              value={currency}
              onChange={setCurrency}
              error={fieldError === 'currency' ? t('onboarding.error.currency') : null}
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
              <AlertText style={[styles.body, { color: colors.expense }]}>
                {t('error.generic')}
              </AlertText>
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
            <CurrencyAmountInput
              compact
              currency={baseCurrency}
              label={t('onboarding.wallet.opening')}
              hint={t('onboarding.wallet.openingHint')}
              value={opening}
              onChange={setOpening}
              keyboardType="numbers-and-punctuation"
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
              <AlertText style={[styles.body, { color: colors.expense }]}>
                {t('error.generic')}
              </AlertText>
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
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: SPACE.sm,
    marginTop: SPACE.xl,
  },
});
