'use client';

import {
  OnboardingError,
  currencyDecimals,
  previewOpeningBalance,
  profileFormError,
  type OnboardingField,
} from '@expense-planner/application';
import { LANGUAGES, currencyOptions, pickerCurrencies } from '@expense-planner/ui';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp, type PersistenceResult } from '../app-state/AppProvider.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { Icon } from '../components/Icon.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { RestoreForm } from '../settings/BackupCard.tsx';
import { OnboardingSignIn } from '../sync/CloudScreen.tsx';

type Step = 'language' | 'profile' | 'privacy' | 'wallet';
const STEPS: readonly Step[] = ['language', 'profile', 'privacy', 'wallet'];

/** S01 onboarding and local profile (EP-008). Works offline; nothing is uploaded. */
export function Onboarding() {
  const { app, requestPersistence, createProfile, createWallet, finishOnboarding } = useApp();
  const { language, setLanguage, t } = useLanguage();
  const router = useRouter();
  const pathname = usePathname();
  const active = app.status === 'onboarding' ? app.active : null;
  const [step, setStep] = useState<Step>(active ? 'wallet' : 'language');
  const [currency, setCurrency] = useState('SAR');
  const [query, setQuery] = useState('');
  const [name, setName] = useState('');
  const [fieldError, setFieldError] = useState<OnboardingField | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [persistence, setPersistence] = useState<PersistenceResult | null>(null);
  const [walletName, setWalletName] = useState<string | null>(null);
  const [opening, setOpening] = useState('');
  const [restoring, setRestoring] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  // Move focus to the new step's heading so screen readers announce it.
  useEffect(() => heading.current?.focus(), [step]);

  const options = useMemo(() => currencyOptions(language), [language]);
  const shown = pickerCurrencies(options, query);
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

  const finish = () => {
    finishOnboarding();
    // Already on Home: no navigation, so nothing is fetched (works offline before EP-031).
    if (pathname !== '/') router.replace('/');
  };

  const finishRestore = () => {
    if (pathname !== '/') router.replace('/');
  };

  const index = STEPS.indexOf(step) + 1;
  const errorId = fieldError ? `error-${fieldError}` : undefined;

  return (
    <main id="main" className="onboarding" data-screen-id="S01">
      {/* Batch 2: the app's mark in the accent colour, and the step in a card. */}
      <span className="brand-mark">
        <Icon name="wallets" size={28} />
      </span>
      <p className="meta-line">
        {t('onboarding.step', { current: String(index), total: String(STEPS.length) })}
      </p>

      {step === 'language' && (
        <section aria-labelledby="step-title">
          <h1 id="step-title" ref={heading} tabIndex={-1} className="screen-title">
            {t('onboarding.language.title')}
          </h1>
          <p className="screen-body">{t('onboarding.language.body')}</p>
          <div className="segmented" role="radiogroup" aria-labelledby="step-title">
            {LANGUAGES.map((option) => (
              <button
                key={option}
                type="button"
                role="radio"
                lang={option}
                className="segment"
                aria-checked={language === option}
                onClick={() => setLanguage(option)}
              >
                {t(`language.${option}`)}
              </button>
            ))}
          </div>
          <div className="actions">
            <button type="button" className="button-primary" onClick={() => go('profile')}>
              {t('common.continue')}
            </button>
          </div>
          {/* EP-028: a fresh install can start from a backup instead (D6). */}
          {!restoring ? (
            <div className="actions">
              <button type="button" className="button-secondary" onClick={() => setRestoring(true)}>
                {t('restore.start')}
              </button>
            </div>
          ) : (
            <section aria-labelledby="restore-title" className="card">
              <h2 id="restore-title" className="card-title">
                {t('restore.title')}
              </h2>
              <RestoreForm replacing={false} onDone={finishRestore} />
            </section>
          )}
          {/* EP-020: optional sign-in; local use never needs it (AT-10). */}
          <OnboardingSignIn onDone={finishRestore} />
        </section>
      )}

      {step === 'profile' && (
        <form
          aria-labelledby="step-title"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            const problem = profileFormError({ name, baseCurrency: currency });
            if (problem) setFieldError(problem);
            else go('privacy');
          }}
        >
          <h1 id="step-title" ref={heading} tabIndex={-1} className="screen-title">
            {t('onboarding.profile.title')}
          </h1>
          <fieldset className="field">
            <legend className="label">{t('onboarding.currency')}</legend>
            <p className="hint" id="currency-hint">
              {t('onboarding.currency.hint')}
            </p>
            <input
              type="search"
              className="input"
              aria-label={t('onboarding.currency.search')}
              placeholder={t('onboarding.currency.search')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <div className="choices" role="radiogroup" aria-describedby="currency-hint">
              {shown.length === 0 && <p className="hint">{t('onboarding.currency.none')}</p>}
              {shown.map((option) => (
                <label key={option.code} className="choice">
                  <input
                    type="radio"
                    name="currency"
                    value={option.code}
                    checked={currency === option.code}
                    onChange={() => setCurrency(option.code)}
                  />
                  <span className="choice-name">{option.name}</span>
                  <span className="choice-code" dir="ltr">
                    {option.code}
                  </span>
                </label>
              ))}
            </div>
            {fieldError === 'currency' && (
              <p className="field-error" id="error-currency" role="alert">
                {t('onboarding.error.currency')}
              </p>
            )}
          </fieldset>
          <div className="field">
            <label className="label" htmlFor="profile-name">
              {t('onboarding.name')}
            </label>
            <input
              id="profile-name"
              className="input"
              value={name}
              maxLength={200}
              autoComplete="nickname"
              aria-invalid={fieldError === 'name'}
              aria-describedby={fieldError === 'name' ? errorId : undefined}
              onChange={(e) => setName(e.target.value)}
            />
            {fieldError === 'name' && (
              <p className="field-error" id="error-name" role="alert">
                {t('onboarding.error.name')}
              </p>
            )}
          </div>
          <div className="actions">
            <button type="button" className="button-secondary" onClick={() => go('language')}>
              {t('common.back')}
            </button>
            <button type="submit" className="button-primary">
              {t('common.continue')}
            </button>
          </div>
        </form>
      )}

      {step === 'privacy' && (
        <section aria-labelledby="step-title">
          <h1 id="step-title" ref={heading} tabIndex={-1} className="screen-title">
            {t('onboarding.privacy.title')}
          </h1>
          <p className="screen-body">{t('onboarding.privacy.body')}</p>
          <p className="screen-body">{t('onboarding.privacy.sync')}</p>
          <div className="card notice" data-testid="web-storage-notice">
            <h2 className="card-title">{t('onboarding.webStorage.title')}</h2>
            <p>{t('onboarding.webStorage.body')}</p>
          </div>
          {failed && (
            <p className="field-error" role="alert">
              {t('error.generic')}
            </p>
          )}
          <div className="actions">
            <button type="button" className="button-secondary" onClick={() => go('profile')}>
              {t('common.back')}
            </button>
            <button
              type="button"
              className="button-primary"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  // Asked once, here (DECISIONS.md); the answer is shown on the next step.
                  void requestPersistence().then(setPersistence, () =>
                    setPersistence('notGranted'),
                  );
                  await createProfile({ name, locale: language, baseCurrency: currency });
                  go('wallet');
                })
              }
            >
              {t('onboarding.continueOffline')}
            </button>
          </div>
        </section>
      )}

      {step === 'wallet' && (
        <form
          aria-labelledby="step-title"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void run(async () => {
              await createWallet({
                name: walletName ?? t('onboarding.wallet.defaultName'),
                openingBalance: opening,
              });
              finish();
            });
          }}
        >
          {persistence && (
            <p className="hint" role="status" data-testid="persistence">
              {t(
                persistence === 'granted'
                  ? 'onboarding.persist.granted'
                  : 'onboarding.persist.notGranted',
              )}
            </p>
          )}
          <h1 id="step-title" ref={heading} tabIndex={-1} className="screen-title">
            {t('onboarding.wallet.title')}
          </h1>
          <p className="screen-body">{t('onboarding.wallet.body')}</p>
          <div className="field">
            <label className="label" htmlFor="wallet-name">
              {t('onboarding.wallet.name')}
            </label>
            <input
              id="wallet-name"
              className="input"
              value={walletName ?? t('onboarding.wallet.defaultName')}
              aria-invalid={fieldError === 'walletName'}
              aria-describedby={fieldError === 'walletName' ? errorId : undefined}
              onChange={(e) => setWalletName(e.target.value)}
            />
            {fieldError === 'walletName' && (
              <p className="field-error" id="error-walletName" role="alert">
                {t('onboarding.error.walletName')}
              </p>
            )}
          </div>
          <div className="field">
            <label className="label" htmlFor="wallet-opening">
              {t('onboarding.wallet.opening')}
            </label>
            <input
              id="wallet-opening"
              className="input"
              dir="ltr"
              inputMode="decimal"
              value={opening}
              aria-invalid={fieldError === 'openingBalance'}
              aria-describedby={
                fieldError === 'openingBalance' ? `opening-hint ${errorId}` : 'opening-hint'
              }
              onChange={(e) => setOpening(e.target.value)}
            />
            <p className="hint" id="opening-hint">
              {t('onboarding.wallet.openingHint')}
            </p>
            {preview !== null && (
              <p className="preview" data-testid="opening-preview">
                <AmountText money={{ currency: baseCurrency, amountMinor: preview }} />
              </p>
            )}
            {fieldError === 'openingBalance' && (
              <p className="field-error" id="error-openingBalance" role="alert">
                {t('onboarding.error.openingBalance', {
                  digits: String(currencyDecimals(baseCurrency)),
                })}
              </p>
            )}
          </div>
          {failed && (
            <p className="field-error" role="alert">
              {t('error.generic')}
            </p>
          )}
          <div className="actions">
            <button type="button" className="button-secondary" onClick={finish} disabled={busy}>
              {t('onboarding.skip')}
            </button>
            <button type="submit" className="button-primary" disabled={busy}>
              {t('onboarding.wallet.create')}
            </button>
          </div>
        </form>
      )}
    </main>
  );
}
