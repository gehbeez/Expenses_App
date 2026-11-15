'use client';

import {
  APPROACHING_PERCENTS,
  WEEK_STARTS,
  changeBaseCurrency,
  changeReportSetting,
  ratesView,
  settingsView,
  type ReportSettingChange,
  type SettingsView,
} from '@expense-planner/application';
import type { CurrencyCode, ThemeChoice } from '@expense-planner/contracts';
import { storageStatus } from '@expense-planner/data-access/indexeddb';
import { LANGUAGES, currencyOptions, formatDateTime } from '@expense-planner/ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useMemo, useState, useSyncExternalStore } from 'react';
import { useApp, useServices } from '../app-state/AppProvider.tsx';
import { Button } from '../components/Button.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { SegmentedControl } from '../components/SegmentedControl.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { installState, promptInstall, subscribePwa } from '../pwa/pwa.ts';
import { BackupCard, RestoreCard } from './BackupCard.tsx';
import { DataCard, useExportCsv } from './DataCard.tsx';
import { SecurityCard } from './SecurityCard.tsx';

const THEMES: readonly ThemeChoice[] = ['system', 'light', 'dark'];

/** S16 Settings (EP-024): language, theme, currency, rates, reports, storage, privacy, reset. */
export function SettingsScreen() {
  const { deps, active } = useServices();
  const { theme, setTheme, profileChanged } = useApp();
  const { t, language, setLanguage } = useLanguage();
  const options = useMemo(() => currencyOptions(language), [language]);
  const [failed, setFailed] = useState(false);

  const view = useQuery({ queryKey: ['settings', 'view'], queryFn: () => settingsView(active) });
  const rates = useQuery({ queryKey: ['rates', 'view'], queryFn: () => ratesView(active) });
  const storage = useQuery({ queryKey: ['settings', 'storage'], queryFn: () => storageStatus() });

  // The choice shows at once; the saved value takes over when the screen refreshes.
  const [pending, setPending] = useState<Partial<SettingsView>>({});
  const change = useMutation({
    mutationFn: (c: ReportSettingChange) => changeReportSetting(deps, active, c),
    onMutate: (c) => {
      setFailed(false);
      setPending((p) => ({ ...p, ...c }));
    },
    onError: () => {
      setFailed(true);
      setPending({});
    },
  });
  const shown = view.data ? { ...view.data, ...pending } : undefined;
  const currency = useMutation({
    mutationFn: (code: CurrencyCode) => changeBaseCurrency(deps, active, code),
    onMutate: () => setFailed(false),
    onSuccess: profileChanged,
    onError: () => setFailed(true),
  });

  return (
    <section className="screen" data-screen-id="S16" aria-labelledby="screen-title">
      <h1 id="screen-title" className="screen-title">
        {t('screen.S16')}
      </h1>
      {failed && (
        <p className="field-error" role="alert">
          {t('error.generic')}
        </p>
      )}
      {view.isPending && <p role="status">{t('common.loading')}</p>}
      {view.isError && (
        <ScreenError message={t('error.generic')} onRetry={() => void view.refetch()} />
      )}
      {view.data && shown && (
        <>
          <div className="card">
            <h2 className="card-title">{t('settings.appearance')}</h2>
            <p className="label" id="language-label">
              {t('language.title')}
            </p>
            <SegmentedControl
              labelledBy="language-label"
              value={language}
              onChange={setLanguage}
              options={LANGUAGES.map((option) => ({
                value: option,
                label: t(`language.${option}`),
                lang: option,
              }))}
            />
            <p className="label" id="theme-label">
              {t('theme.title')}
            </p>
            <SegmentedControl
              labelledBy="theme-label"
              value={theme}
              onChange={setTheme}
              wrap
              options={THEMES.map((option) => ({ value: option, label: t(`theme.${option}`) }))}
            />
          </div>

          <div className="card">
            <div className="field">
              <label className="label" htmlFor="base-currency">
                {t('settings.currency')}
              </label>
              <select
                id="base-currency"
                className="input"
                value={view.data.baseCurrency}
                aria-describedby="base-currency-hint"
                disabled={currency.isPending}
                onChange={(e) => currency.mutate(e.target.value as CurrencyCode)}
              >
                {options.map((o) => (
                  <option key={o.code} value={o.code}>
                    {o.name} ({o.code})
                  </option>
                ))}
              </select>
              <p className="hint" id="base-currency-hint">
                {t('settings.currency.hint')}
              </p>
            </div>
            <ul className="menu">
              <li>
                <Link className="menu-link" href="/more/settings/rates/">
                  <span>{t('settings.rates')}</span>
                  {rates.data && (
                    <span className="hint" data-testid="rates-count">
                      {t('settings.rates.count', { count: String(rates.data.rates.length) })}
                    </span>
                  )}
                </Link>
              </li>
            </ul>
          </div>

          <div className="card">
            <h2 className="card-title">{t('settings.reports')}</h2>
            <div className="field">
              <label className="check">
                <input
                  type="checkbox"
                  checked={shown.includeBalanceExcluded}
                  aria-describedby="include-excluded-hint"
                  onChange={(e) => change.mutate({ includeBalanceExcluded: e.target.checked })}
                />
                <span>{t('settings.includeExcluded')}</span>
              </label>
              <p className="hint" id="include-excluded-hint">
                {t('settings.includeExcluded.hint')}
              </p>
            </div>
            <div className="field">
              <label className="label" htmlFor="approaching">
                {t('settings.approaching')}
              </label>
              <select
                id="approaching"
                className="input"
                value={shown.approachingPercent}
                aria-describedby="approaching-hint"
                onChange={(e) => change.mutate({ approachingPercent: Number(e.target.value) })}
              >
                {APPROACHING_PERCENTS.map((p) => (
                  <option key={p} value={p}>
                    {t('settings.percent', { value: String(p) })}
                  </option>
                ))}
              </select>
              <p className="hint" id="approaching-hint">
                {t('settings.approaching.hint')}
              </p>
            </div>
            <div className="field">
              <label className="label" htmlFor="week-start">
                {t('settings.weekStart')}
              </label>
              <select
                id="week-start"
                className="input"
                value={shown.weekStart}
                aria-describedby="week-start-hint"
                onChange={(e) =>
                  change.mutate({
                    weekStart: Number(e.target.value) as (typeof WEEK_STARTS)[number],
                  })
                }
              >
                {WEEK_STARTS.map((day) => (
                  <option key={day} value={day}>
                    {t(`weekday.${day}`)}
                  </option>
                ))}
              </select>
              <p className="hint" id="week-start-hint">
                {t('settings.weekStart.hint')}
              </p>
            </div>
          </div>

          <div className="card" data-testid="storage">
            <h2 className="card-title">{t('settings.storage')}</h2>
            <p>{t('onboarding.webStorage.body')}</p>
            {storage.data && (
              <p className="hint" data-testid="storage-status">
                {t(
                  storage.data.persisted
                    ? 'onboarding.persist.granted'
                    : 'onboarding.persist.notGranted',
                )}
              </p>
            )}
            <p>
              {t('settings.lastExport')}:{' '}
              <span data-testid="last-export">
                {shown.lastExportAt === null
                  ? t('settings.lastExport.never')
                  : formatDateTime(shown.lastExportAt, active.profile.timeZone, language)}
              </span>
            </p>
          </div>

          <DataCard />

          <BackupCard />

          <RestoreCard />

          <InstallCard />

          <SecurityCard />

          <div className="card">
            <h2 className="card-title">{t('settings.privacy')}</h2>
            <p>{t('settings.privacy.body')}</p>
            <ul className="menu">
              <li>
                <Link className="menu-link" href="/more/sync/">
                  <span>{t('screen.S17')}</span>
                </Link>
              </li>
            </ul>
          </div>

          <ResetCard />
        </>
      )}
    </section>
  );
}

function InstallCard() {
  const { t } = useLanguage();
  const state = useSyncExternalStore(subscribePwa, installState, () => 'unavailable' as const);
  if (state === 'unavailable') return null;
  return (
    <div className="card" data-testid="install">
      <h2 className="card-title">{t('settings.install')}</h2>
      {state === 'installed' ? (
        <p>{t('settings.install.done')}</p>
      ) : (
        <>
          <p className="hint">{t('settings.install.hint')}</p>
          {state === 'ios' ? (
            <p>{t('settings.install.ios')}</p>
          ) : (
            <Button kind="primary" onClick={() => void promptInstall()}>
              {t('settings.install.button')}
            </Button>
          )}
        </>
      )}
    </div>
  );
}

/** Reset data (F-17.12, D7): a checkbox and a separate Erase, never one tap. */
function ResetCard() {
  const { t } = useLanguage();
  // EP-027: a last CSV before erasing.
  const exportNow = useExportCsv();
  const { resetApp } = useApp();
  const [confirming, setConfirming] = useState(false);
  const [understood, setUnderstood] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  return (
    <div className="card" data-testid="reset">
      <h2 className="card-title">{t('settings.data')}</h2>
      <p className="hint">{t('settings.reset.hint')}</p>
      {!confirming ? (
        <Button onClick={() => setConfirming(true)}>{t('settings.reset')}</Button>
      ) : (
        <div role="group" aria-labelledby="reset-title" className="danger-zone">
          <p id="reset-title" className="card-title">
            {t('settings.reset.confirmTitle')}
          </p>
          <p>{t('settings.reset.confirmBody')}</p>
          <div className="actions">
            <Button onClick={() => void exportNow()}>{t('settings.reset.exportFirst')}</Button>
          </div>
          <label className="check">
            <input
              type="checkbox"
              checked={understood}
              onChange={(e) => setUnderstood(e.target.checked)}
            />
            <span>{t('settings.reset.understand')}</span>
          </label>
          {failed && (
            <p className="field-error" role="alert">
              {t('error.generic')}
            </p>
          )}
          <div className="actions">
            <Button
              onClick={() => {
                setConfirming(false);
                setUnderstood(false);
              }}
            >
              {t('common.cancel')}
            </Button>
            <Button
              kind="primary"
              busy={busy}
              disabled={!understood}
              onClick={() => {
                setBusy(true);
                setFailed(false);
                resetApp().catch(() => {
                  setFailed(true);
                  setBusy(false);
                });
              }}
            >
              {t('settings.reset.erase')}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
