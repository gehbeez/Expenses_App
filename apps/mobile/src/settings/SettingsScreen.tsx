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
import { MIN_TOUCH_TARGET, SCREENS, SPACE, TYPE, formatDateTime } from '@expense-planner/ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Linking, Pressable, StyleSheet, Switch, View } from 'react-native';
import { Text } from '../components/Text.tsx';
import { useApp, useServices } from '../app-state/AppProvider.tsx';
import { AlertText } from '../components/AlertText.tsx';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { BackupCard, RestoreCard } from './BackupCard.tsx';
import { CheckList } from '../components/CheckList.tsx';
import { CurrencyPicker } from '../components/CurrencyPicker.tsx';
import { LanguageSwitch } from '../components/LanguageSwitch.tsx';
import { ListControlRow, ListGroup, ListLinkRow, Segments } from '../components/ListRows.tsx';
import { Screen } from '../components/Screen.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDates } from '../language/useDates.ts';
import { useAppLock } from '../lock/AppLock.tsx';
import { photoMegabytes, usePhotoStorage } from '../photos/Photos.tsx';
import { useTheme } from '../theme/useTheme.ts';
import { DataCard, useExportCsv } from './DataCard.tsx';
import { OpensWithRow } from './OpensWith.tsx';
import { SecurityCard } from './SecurityCard.tsx';
import { REMINDERS_ROUTE } from '../reminders/ReminderField.tsx';
import { useReminders } from '../reminders/RemindersProvider.tsx';

const THEMES: readonly ThemeChoice[] = ['system', 'light', 'dark'];

/**
 * S16 Settings (EP-024) on Android, as a grouped list (Batch 2, B2-2): one-tap choices in
 * place, flows on sub-pages. The web's storage and install items are web only.
 */
export function SettingsScreen() {
  const { deps, active } = useServices();
  const { theme, setTheme } = useApp();
  const { lock } = useAppLock();
  const reminders = useReminders();
  const { t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState<Partial<SettingsView>>({});

  const view = useQuery({ queryKey: ['settings', 'view'], queryFn: () => settingsView(active) });
  const rates = useQuery({ queryKey: ['rates', 'view'], queryFn: () => ratesView(active) });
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
  const shown = view.data ? { ...view.data, ...pending } : null;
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

  return (
    <Screen title={t('screen.S16')} testID="screen-S16">
      {failed && <AlertText style={{ color: colors.expense }}>{t('error.generic')}</AlertText>}
      {view.isError && (
        <ScreenError message={t('error.generic')} onRetry={() => void view.refetch()} />
      )}
      {shown && (
        <>
          <ListGroup title={t('settings.group.general')} testID="settings-general">
            <ListControlRow icon="language" label={t('language.title')}>
              <LanguageSwitch />
            </ListControlRow>
            <ListControlRow icon="theme" label={t('theme.title')}>
              <Segments
                label={t('theme.title')}
                choices={THEMES.map((option) => ({ value: option, label: t(`theme.${option}`) }))}
                value={theme}
                onChange={(v) => setTheme(v as ThemeChoice)}
                testID="theme"
              />
            </ListControlRow>
            <ListControlRow icon="calendar" hint={t('settings.hijri.hint')}>
              <View style={styles.switchRow}>
                <Text style={[styles.body, { color: colors.text, flex: 1 }]}>
                  {t('settings.hijri')}
                </Text>
                <Switch
                  testID="settings-hijri"
                  accessibilityLabel={t('settings.hijri')}
                  accessibilityHint={t('settings.hijri.hint')}
                  value={hijri}
                  onValueChange={(on) => hijriChange.mutate(on)}
                />
              </View>
            </ListControlRow>
            <OpensWithRow />
            <ListLinkRow
              icon="money"
              label={t('settings.currency')}
              value={shown.baseCurrency}
              onPress={() => router.push('/more/settings-currency')}
              testID="settings-currency"
            />
            <ListLinkRow
              icon="transfer"
              label={t('settings.rates')}
              value={
                rates.data
                  ? t('settings.rates.count', { count: String(rates.data.rates.length) })
                  : undefined
              }
              onPress={() => router.push('/more/rates')}
              testID="settings-rates"
            />
            <ListLinkRow
              icon="bell"
              label={t('settings.reminders')}
              value={t(reminders.on ? 'settings.reminders.on' : 'settings.reminders.off')}
              onPress={() => router.push(REMINDERS_ROUTE)}
              testID="settings-reminders"
            />
          </ListGroup>

          <ListGroup title={t('settings.group.financial')} testID="settings-financial">
            <ListControlRow
              icon="calendar"
              label={t('settings.weekStart')}
              hint={t('settings.weekStart.hint')}
            >
              <Segments
                label={t('settings.weekStart')}
                choices={WEEK_STARTS.map((day) => ({
                  value: String(day),
                  label: t(`weekday.${day}`),
                }))}
                value={String(shown.weekStart)}
                onChange={(v) =>
                  change.mutate({ weekStart: Number(v) as (typeof WEEK_STARTS)[number] })
                }
                testID="week-start"
              />
            </ListControlRow>
            <ListControlRow
              icon="percent"
              label={t('settings.approaching')}
              hint={t('settings.approaching.hint')}
            >
              <Segments
                label={t('settings.approaching')}
                choices={APPROACHING_PERCENTS.map((p) => ({
                  value: String(p),
                  label: t('settings.percent', { value: String(p) }),
                }))}
                value={String(shown.approachingPercent)}
                onChange={(v) => change.mutate({ approachingPercent: Number(v) })}
                testID="approaching"
              />
            </ListControlRow>
            <ListControlRow icon="reports" hint={t('settings.includeExcluded.hint')}>
              <View style={styles.switchRow}>
                <Text style={[styles.body, { color: colors.text, flex: 1 }]}>
                  {t('settings.includeExcluded')}
                </Text>
                <Switch
                  testID="include-excluded"
                  accessibilityLabel={t('settings.includeExcluded')}
                  accessibilityHint={t('settings.includeExcluded.hint')}
                  value={shown.includeBalanceExcluded}
                  onValueChange={(includeBalanceExcluded) =>
                    change.mutate({ includeBalanceExcluded })
                  }
                />
              </View>
            </ListControlRow>
          </ListGroup>

          <ListGroup title={t('settings.group.data')} testID="settings-data">
            <ListLinkRow
              icon="lock"
              label={t('security.title')}
              value={t(lock ? 'settings.value.on' : 'settings.value.off')}
              onPress={() => router.push('/more/settings-lock')}
              testID="settings-lock"
            />
            <ListLinkRow
              icon="sync"
              label={t(SCREENS.S17.titleKey)}
              onPress={() => router.push('/more/sync')}
              testID="settings-sync"
            />
            <ListLinkRow
              icon="spreadsheet"
              label={t('export.title')}
              onPress={() => router.push('/more/settings-data')}
              testID="settings-csv"
            />
            <ListLinkRow
              icon="backup"
              label={t('settings.backupRestore')}
              onPress={() => router.push('/more/settings-backup')}
              testID="settings-backup"
            />
            <ListLinkRow
              icon="shield"
              label={t('settings.privacy')}
              onPress={() => router.push('/more/settings-privacy')}
              testID="settings-privacy"
            />
            <ListLinkRow
              icon="trash"
              label={t('settings.reset')}
              onPress={() => router.push('/more/settings-reset')}
              testID="settings-reset-link"
            />
          </ListGroup>
        </>
      )}
    </Screen>
  );
}

/** Base currency (EP-024): a searchable list, so it has its own page on a phone. */
export function CurrencySettings() {
  const { deps, active } = useServices();
  const { profileChanged } = useApp();
  const { t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const [failed, setFailed] = useState(false);
  const view = useQuery({ queryKey: ['settings', 'view'], queryFn: () => settingsView(active) });
  const currency = useMutation({
    mutationFn: (code: CurrencyCode) => changeBaseCurrency(deps, active, code),
    onMutate: () => setFailed(false),
    onSuccess: (profile) => {
      profileChanged(profile);
      router.back();
    },
    onError: () => setFailed(true),
  });
  return (
    <Screen title={t('settings.currency')} testID="screen-S16-currency">
      {failed && <AlertText style={{ color: colors.expense }}>{t('error.generic')}</AlertText>}
      {view.data && (
        <CurrencyPicker
          label={t('settings.currency')}
          hint={t('settings.currency.hint')}
          value={view.data.baseCurrency}
          onChange={(code) => currency.mutate(code)}
        />
      )}
    </Screen>
  );
}

/** EP-033 (ADR-043): whether this device shows reminders, and the notification permission. */
export function ReminderSettings() {
  const { t } = useLanguage();
  const colors = useTheme();
  const { on, permission, setOn, allow, refreshPermission } = useReminders();
  return (
    <Screen title={t('settings.reminders')} testID="screen-S16-reminders">
      <Card>
        <Text style={[styles.body, { color: colors.text }]}>{t('settings.reminders.intro')}</Text>
        <View style={styles.switchRow}>
          <Text style={[styles.body, { color: colors.text, flex: 1 }]}>
            {t('settings.reminders.switch')}
          </Text>
          <Switch
            testID="reminders-switch"
            accessibilityLabel={t('settings.reminders.switch')}
            value={on}
            onValueChange={(next) => void setOn(next)}
          />
        </View>
        <Text style={[styles.body, { color: colors.text }]} testID="reminders-permission">
          {t('settings.reminders.permission', {
            state: t(`settings.reminders.permission.${permission}`),
          })}
        </Text>
        {on && permission === 'default' && (
          <Button
            kind="secondary"
            label={t('settings.reminders.allow')}
            testID="reminders-allow"
            onPress={() => void allow()}
          />
        )}
        {permission === 'denied' && (
          <Button
            kind="secondary"
            label={t('settings.reminders.systemSettings')}
            testID="reminders-system-settings"
            onPress={() => {
              void Linking.openSettings().then(refreshPermission);
            }}
          />
        )}
        <Text style={[styles.caption, { color: colors.textMuted }]}>
          {t('settings.reminders.android')}
        </Text>
      </Card>
    </Screen>
  );
}

export function LockSettings() {
  const { t } = useLanguage();
  return (
    <Screen title={t('security.title')} testID="screen-S16-lock">
      <SecurityCard />
    </Screen>
  );
}

export function CsvSettings() {
  const { active } = useServices();
  const { t, language } = useLanguage();
  const dates = useDates();
  const colors = useTheme();
  const view = useQuery({ queryKey: ['settings', 'view'], queryFn: () => settingsView(active) });
  return (
    <Screen title={t('export.title')} testID="screen-S16-data">
      <DataCard />
      {view.data && (
        <Text style={[styles.caption, { color: colors.textMuted }]} testID="last-export">
          {t('settings.lastExport')}:{' '}
          {view.data.lastExportAt === null
            ? t('settings.lastExport.never')
            : formatDateTime(view.data.lastExportAt, active.profile.timeZone, language, dates)}
        </Text>
      )}
    </Screen>
  );
}

export function BackupSettings() {
  const { t } = useLanguage();
  return (
    <Screen title={t('settings.backupRestore')} testID="screen-S16-backup">
      <BackupCard />
      <RestoreCard />
    </Screen>
  );
}

export function PrivacySettings() {
  const { t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  return (
    <Screen title={t('settings.privacy')} testID="screen-S16-privacy">
      <Card>
        <Text style={[styles.body, { color: colors.text }]}>{t('settings.privacy.body')}</Text>
        <PhotoPrivacy />
        <Pressable
          accessibilityRole="link"
          onPress={() => router.push('/more/sync')}
          style={styles.link}
          testID="settings-privacy-sync"
        >
          <Text style={[styles.body, { color: colors.link }]}>{t(SCREENS.S17.titleKey)}</Text>
        </Pressable>
      </Card>
    </Screen>
  );
}

export function ResetSettings() {
  const { t } = useLanguage();
  return (
    <Screen title={t('settings.reset')} testID="screen-S16-reset">
      <ResetCard />
    </Screen>
  );
}

/** Reset data (F-17.12, D7): a checkbox, then a separate Erase. Never one tap. */
function ResetCard() {
  const { t } = useLanguage();
  const colors = useTheme();
  const { resetApp } = useApp();
  // EP-027: a last CSV before erasing.
  const exportNow = useExportCsv();
  const [confirming, setConfirming] = useState(false);
  const [understood, setUnderstood] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  return (
    <Card title={t('settings.data')}>
      <Text style={[styles.caption, { color: colors.textMuted }]}>{t('settings.reset.hint')}</Text>
      {!confirming ? (
        <Button
          label={t('settings.reset')}
          onPress={() => setConfirming(true)}
          testID="settings-reset"
        />
      ) : (
        <View style={styles.danger}>
          <Text style={[styles.body, { color: colors.text }]}>
            {t('settings.reset.confirmBody')}
          </Text>
          <Button
            label={t('settings.reset.exportFirst')}
            onPress={() => void exportNow()}
            testID="reset-export-first"
          />
          <CheckList
            label={t('settings.reset.confirmTitle')}
            items={[{ value: 'understood', label: t('settings.reset.understand') }]}
            selected={understood ? ['understood'] : []}
            onToggle={() => setUnderstood((u) => !u)}
            testID="reset-understand"
          />
          {failed && <AlertText style={{ color: colors.expense }}>{t('error.generic')}</AlertText>}
          <Button
            label={t('common.cancel')}
            onPress={() => {
              setConfirming(false);
              setUnderstood(false);
            }}
            testID="reset-cancel"
          />
          <Button
            kind="primary"
            label={t('settings.reset.erase')}
            disabled={!understood || busy}
            onPress={() => {
              setBusy(true);
              setFailed(false);
              resetApp().catch(() => {
                setFailed(true);
                setBusy(false);
              });
            }}
            testID="reset-erase"
          />
        </View>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  link: {
    minHeight: MIN_TOUCH_TARGET,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    marginTop: SPACE.md,
  },
  switchRow: { flexDirection: 'row', alignItems: 'center', marginTop: SPACE.sm, gap: SPACE.md },
  body: { fontSize: TYPE.body.size, lineHeight: TYPE.body.lineHeight },
  caption: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
  danger: { gap: SPACE.sm, marginTop: SPACE.sm },
});

/** EP-094: photos are encrypted here and never synced, and how much space they take. */
function PhotoPrivacy() {
  const { t } = useLanguage();
  const colors = useTheme();
  const photos = usePhotoStorage();
  return (
    <>
      <Text style={[styles.body, { color: colors.text }]} testID="privacy-photos">
        {t('photo.privacy.android')}
      </Text>
      {photos && photos.count > 0 && (
        <Text style={[styles.body, { color: colors.textMuted }]} testID="storage-photos">
          {t('photo.storage', {
            count: String(photos.count),
            size: t('unit.megabytes', { n: photoMegabytes(photos.bytes) }),
          })}
        </Text>
      )}
    </>
  );
}
