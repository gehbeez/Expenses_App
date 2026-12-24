'use client';

import { REMINDERS_HREF } from '../reminders/ReminderField.tsx';
import { useReminders } from '../reminders/RemindersProvider.tsx';
import {
  APPROACHING_PERCENTS,
  WEEK_STARTS,
  changeBaseCurrency,
  changeHijriDates,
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
import { useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useApp, useServices } from '../app-state/AppProvider.tsx';
import { Button } from '../components/Button.tsx';
import { BackLink, ListControlRow, ListGroup, ListLinkRow } from '../components/ListRows.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { SegmentedControl } from '../components/SegmentedControl.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDates } from '../language/useDates.ts';
import { useAppLock } from '../lock/AppLock.tsx';
import { installState, promptInstall, subscribePwa } from '../pwa/pwa.ts';
import { BackupCard, RestoreCard } from './BackupCard.tsx';
import { DataCard, useExportCsv } from './DataCard.tsx';
import { OpensWithRow } from './OpensWith.tsx';
import { SecurityCard } from './SecurityCard.tsx';
import { photoMegabytes, usePhotoStorage } from '../photos/Photos.tsx';

const THEMES: readonly ThemeChoice[] = ['system', 'light', 'dark'];

/** S16 Settings (EP-024) as a grouped list (Batch 2, B2-2): one-tap choices in place, flows on sub-pages. */
export function SettingsScreen() {
  const { deps, active } = useServices();
  const { theme, setTheme, profileChanged } = useApp();
  const reminders = useReminders();
  const { lock } = useAppLock();
  const { t, language, setLanguage } = useLanguage();
  const options = useMemo(() => currencyOptions(language), [language]);
  const [failed, setFailed] = useState(false);

  const view = useQuery({ queryKey: ['settings', 'view'], queryFn: () => settingsView(active) });
  const rates = useQuery({ queryKey: ['rates', 'view'], queryFn: () => ratesView(active) });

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
  // EP-096 (D3): Hijri dates beside Gregorian ones; display only.
  const [hijriPending, setHijriPending] = useState<boolean | null>(null);
  const hijriChange = useMutation({
    mutationFn: (on: boolean) => changeHijriDates(deps, active, on),
    onMutate: (on) => {
      setFailed(false);
      setHijriPending(on);
    },
    onError: () => {
      setFailed(true);
      setHijriPending(null);
    },
  });
  const hijri = hijriPending ?? shown?.hijri ?? false;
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
          <ListGroup title={t('settings.group.general')} testId="settings-general">
            <ListControlRow
              icon="language"
              label={
                <p className="label" id="language-label">
                  {t('language.title')}
                </p>
              }
            >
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
            </ListControlRow>
            <ListControlRow
              icon="calendar"
              label={
                <label className="check">
                  <input
                    type="checkbox"
                    checked={hijri}
                    aria-describedby="hijri-hint"
                    data-testid="settings-hijri"
                    onChange={(e) => hijriChange.mutate(e.target.checked)}
                  />
                  <span>{t('settings.hijri')}</span>
                </label>
              }
              hint={<span id="hijri-hint">{t('settings.hijri.hint')}</span>}
            />
            <ListControlRow
              icon="theme"
              label={
                <p className="label" id="theme-label">
                  {t('theme.title')}
                </p>
              }
            >
              <SegmentedControl
                labelledBy="theme-label"
                value={theme}
                onChange={setTheme}
                wrap
                options={THEMES.map((option) => ({ value: option, label: t(`theme.${option}`) }))}
              />
            </ListControlRow>
            <OpensWithRow onFailed={() => setFailed(true)} />
            <ListControlRow
              icon="money"
              label={
                <label className="label" htmlFor="base-currency">
                  {t('settings.currency')}
                </label>
              }
              hint={<span id="base-currency-hint">{t('settings.currency.hint')}</span>}
            >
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
            </ListControlRow>
            <ListLinkRow
              href="/more/settings/rates/"
              icon="transfer"
              label={t('settings.rates')}
              value={
                rates.data
                  ? t('settings.rates.count', { count: String(rates.data.rates.length) })
                  : undefined
              }
              testId="rates-link"
            />
            <ListLinkRow
              href={REMINDERS_HREF}
              icon="bell"
              label={t('settings.reminders')}
              value={t(reminders.on ? 'settings.reminders.on' : 'settings.reminders.off')}
              testId="settings-reminders"
            />
          </ListGroup>

          <ListGroup title={t('settings.group.financial')} testId="settings-financial">
            <ListControlRow
              icon="calendar"
              label={
                <label className="label" htmlFor="week-start">
                  {t('settings.weekStart')}
                </label>
              }
              hint={<span id="week-start-hint">{t('settings.weekStart.hint')}</span>}
            >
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
            </ListControlRow>
            <ListControlRow
              icon="percent"
              label={
                <label className="label" htmlFor="approaching">
                  {t('settings.approaching')}
                </label>
              }
              hint={<span id="approaching-hint">{t('settings.approaching.hint')}</span>}
            >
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
            </ListControlRow>
            <ListControlRow
              icon="reports"
              label={
                <label className="check">
                  <input
                    type="checkbox"
                    checked={shown.includeBalanceExcluded}
                    aria-describedby="include-excluded-hint"
                    onChange={(e) => change.mutate({ includeBalanceExcluded: e.target.checked })}
                  />
                  <span>{t('settings.includeExcluded')}</span>
                </label>
              }
              hint={<span id="include-excluded-hint">{t('settings.includeExcluded.hint')}</span>}
            />
          </ListGroup>

          <ListGroup title={t('settings.group.data')} testId="settings-data">
            <ListLinkRow
              href="/more/settings/lock/"
              icon="lock"
              label={t('security.title')}
              value={t(lock ? 'settings.value.on' : 'settings.value.off')}
              testId="settings-lock"
            />
            <ListLinkRow
              href="/more/sync/"
              icon="sync"
              label={t('screen.S17')}
              testId="settings-sync"
            />
            <ListLinkRow
              href="/more/settings/data/"
              icon="spreadsheet"
              label={t('export.title')}
              testId="settings-csv"
            />
            <ListLinkRow
              href="/more/settings/backup/"
              icon="backup"
              label={t('settings.backupRestore')}
              testId="settings-backup"
            />
            <ListLinkRow
              href="/more/settings/storage/"
              icon="storage"
              label={t('settings.storage')}
              testId="settings-storage"
            />
            <InstallRow />
            <ListLinkRow
              href="/more/settings/privacy/"
              icon="shield"
              label={t('settings.privacy')}
              testId="settings-privacy"
            />
            <ListLinkRow
              href="/more/settings/reset/"
              icon="trash"
              label={t('settings.reset')}
              testId="settings-reset"
            />
          </ListGroup>
        </>
      )}
    </section>
  );
}

/** A Settings sub-page (S16): a link back to the list, its title, then its content. */
function SettingsSubPage({ title, children }: { title: string; children: ReactNode }) {
  const { t } = useLanguage();
  return (
    <section className="screen" data-screen-id="S16" aria-labelledby="screen-title">
      <BackLink href="/more/settings/" label={t('screen.S16')} />
      <h1 id="screen-title" className="screen-title">
        {title}
      </h1>
      {children}
    </section>
  );
}

export function LockSettings() {
  const { t } = useLanguage();
  return (
    <SettingsSubPage title={t('security.title')}>
      <SecurityCard />
    </SettingsSubPage>
  );
}

export function CsvSettings() {
  const { t } = useLanguage();
  return (
    <SettingsSubPage title={t('export.title')}>
      <DataCard />
      <LastExport />
    </SettingsSubPage>
  );
}

/** When this profile was last exported (EP-027), on the CSV and storage pages. */
function LastExport() {
  const { active } = useServices();
  const { t, language } = useLanguage();
  const dates = useDates();
  const view = useQuery({ queryKey: ['settings', 'view'], queryFn: () => settingsView(active) });
  if (!view.data) return null;
  return (
    <p className="hint">
      {t('settings.lastExport')}:{' '}
      <span data-testid="last-export">
        {view.data.lastExportAt === null
          ? t('settings.lastExport.never')
          : formatDateTime(view.data.lastExportAt, active.profile.timeZone, language, dates)}
      </span>
    </p>
  );
}

export function BackupSettings() {
  const { t } = useLanguage();
  return (
    <SettingsSubPage title={t('settings.backupRestore')}>
      <BackupCard />
      <RestoreCard />
    </SettingsSubPage>
  );
}

export function StorageSettings() {
  const { t } = useLanguage();
  const storage = useQuery({ queryKey: ['settings', 'storage'], queryFn: () => storageStatus() });
  return (
    <SettingsSubPage title={t('settings.storage')}>
      <div className="card" data-testid="storage">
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
        <PhotoStorageLine />
        <LastExport />
      </div>
    </SettingsSubPage>
  );
}

/** EP-094: how much this browser holds in photos. */
function PhotoStorageLine() {
  const { t } = useLanguage();
  const photos = usePhotoStorage();
  if (!photos || photos.count === 0) return null;
  return (
    <p className="hint" data-testid="storage-photos">
      {t('photo.storage', {
        count: String(photos.count),
        size: t('unit.megabytes', { n: photoMegabytes(photos.bytes) }),
      })}
    </p>
  );
}

export function PrivacySettings() {
  const { t } = useLanguage();
  return (
    <SettingsSubPage title={t('settings.privacy')}>
      <div className="card">
        <p>{t('settings.privacy.body')}</p>
        <p data-testid="privacy-photos">{t('photo.privacy.web')}</p>
        <ul className="menu">
          <li>
            <Link className="menu-link" href="/more/sync/">
              <span>{t('screen.S17')}</span>
            </Link>
          </li>
        </ul>
      </div>
    </SettingsSubPage>
  );
}

export function ResetSettings() {
  const { t } = useLanguage();
  return (
    <SettingsSubPage title={t('settings.reset')}>
      <ResetCard />
    </SettingsSubPage>
  );
}

/** Install the app (EP-031, web): one button, so it stays in the list. */
function InstallRow() {
  const { t } = useLanguage();
  const state = useSyncExternalStore(subscribePwa, installState, () => 'unavailable' as const);
  if (state === 'unavailable') return null;
  return (
    <ListControlRow
      icon="install"
      label={<p className="label">{t('settings.install')}</p>}
      hint={state === 'installed' ? undefined : t('settings.install.hint')}
      testId="install"
    >
      {state === 'installed' ? (
        <p>{t('settings.install.done')}</p>
      ) : state === 'ios' ? (
        <p>{t('settings.install.ios')}</p>
      ) : (
        <Button kind="primary" size="compact" onClick={() => void promptInstall()}>
          {t('settings.install.button')}
        </Button>
      )}
    </ListControlRow>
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

/** EP-033 (ADR-043): whether this device shows reminders, and the notification permission. */
export function ReminderSettings() {
  const { t } = useLanguage();
  const { on, permission, setOn, allow } = useReminders();
  return (
    <SettingsSubPage title={t('settings.reminders')}>
      <div className="card" data-testid="reminder-settings">
        <p>{t('settings.reminders.intro')}</p>
        <label className="check">
          <input
            type="checkbox"
            checked={on}
            data-testid="reminders-switch"
            onChange={(e) => void setOn(e.target.checked)}
          />
          <span>{t('settings.reminders.switch')}</span>
        </label>
        <p data-testid="reminders-permission">
          {t('settings.reminders.permission', {
            state: t(`settings.reminders.permission.${permission}`),
          })}
        </p>
        {on && permission === 'default' && (
          <button type="button" className="button-secondary" onClick={() => void allow()}>
            {t('settings.reminders.allow')}
          </button>
        )}
        <p className="hint">{t('settings.reminders.web')}</p>
      </div>
    </SettingsSubPage>
  );
}
