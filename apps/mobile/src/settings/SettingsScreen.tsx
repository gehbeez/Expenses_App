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
import { MIN_TOUCH_TARGET, SCREENS, SPACE, TYPE, formatDateTime } from '@expense-planner/ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Switch, View } from 'react-native';
import { Text } from '../components/Text.tsx';
import { useApp, useServices } from '../app-state/AppProvider.tsx';
import { AlertText } from '../components/AlertText.tsx';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { BackupCard, RestoreCard } from './BackupCard.tsx';
import { CheckList } from '../components/CheckList.tsx';
import { ChoiceList } from '../components/ChoiceList.tsx';
import { CurrencyPicker } from '../components/CurrencyPicker.tsx';
import { LanguageSwitch } from '../components/LanguageSwitch.tsx';
import { Screen } from '../components/Screen.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useTheme } from '../theme/useTheme.ts';
import { DataCard, useExportCsv } from './DataCard.tsx';
import { SecurityCard } from './SecurityCard.tsx';

const THEMES: readonly ThemeChoice[] = ['system', 'light', 'dark'];

/** S16 Settings (EP-024) on Android: the web's storage and install items are web only. */
export function SettingsScreen() {
  const { deps, active } = useServices();
  const { theme, setTheme, profileChanged } = useApp();
  const { t, language } = useLanguage();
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
  const currency = useMutation({
    mutationFn: (code: CurrencyCode) => changeBaseCurrency(deps, active, code),
    onMutate: () => setFailed(false),
    onSuccess: profileChanged,
    onError: () => setFailed(true),
  });
  const shown = view.data ? { ...view.data, ...pending } : null;

  const link = (label: string, detail: string | null, onPress: () => void, testID: string) => (
    <Pressable accessibilityRole="link" onPress={onPress} style={styles.link} testID={testID}>
      <Text style={[styles.body, { color: colors.text, flex: 1 }]}>{label}</Text>
      {detail !== null && (
        <Text style={[styles.caption, { color: colors.textMuted }]}>{detail}</Text>
      )}
    </Pressable>
  );

  return (
    <Screen title={t('screen.S16')} testID="screen-S16">
      {failed && <AlertText style={{ color: colors.expense }}>{t('error.generic')}</AlertText>}
      {view.isError && (
        <ScreenError message={t('error.generic')} onRetry={() => void view.refetch()} />
      )}
      {shown && (
        <>
          <LanguageSwitch />
          <Card title={t('settings.appearance')}>
            <ChoiceList
              label={t('theme.title')}
              choices={THEMES.map((option) => ({ value: option, label: t(`theme.${option}`) }))}
              value={theme}
              onChange={(v) => setTheme(v as ThemeChoice)}
              testID="theme"
            />
          </Card>
          <Card>
            <CurrencyPicker
              label={t('settings.currency')}
              hint={t('settings.currency.hint')}
              value={shown.baseCurrency}
              onChange={(code) => currency.mutate(code)}
            />
            {link(
              t('settings.rates'),
              rates.data
                ? t('settings.rates.count', { count: String(rates.data.rates.length) })
                : null,
              () => router.push('/more/rates'),
              'settings-rates',
            )}
          </Card>
          <Card title={t('settings.reports')}>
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
            <Text style={[styles.caption, { color: colors.textMuted }]}>
              {t('settings.includeExcluded.hint')}
            </Text>
            <ChoiceList
              label={t('settings.approaching')}
              choices={APPROACHING_PERCENTS.map((p) => ({
                value: String(p),
                label: t('settings.percent', { value: String(p) }),
              }))}
              value={String(shown.approachingPercent)}
              onChange={(v) => change.mutate({ approachingPercent: Number(v) })}
              testID="approaching"
            />
            <Text style={[styles.caption, { color: colors.textMuted }]}>
              {t('settings.approaching.hint')}
            </Text>
            <ChoiceList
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
            <Text style={[styles.caption, { color: colors.textMuted }]}>
              {t('settings.weekStart.hint')}
            </Text>
          </Card>
          <DataCard />

          <BackupCard />

          <RestoreCard />
          <Text style={[styles.caption, { color: colors.textMuted }]} testID="last-export">
            {t('settings.lastExport')}:{' '}
            {shown.lastExportAt === null
              ? t('settings.lastExport.never')
              : formatDateTime(shown.lastExportAt, active.profile.timeZone, language)}
          </Text>
          <SecurityCard />
          <Card title={t('settings.privacy')}>
            <Text style={[styles.body, { color: colors.text }]}>{t('settings.privacy.body')}</Text>
            {link(t(SCREENS.S17.titleKey), null, () => router.push('/more/sync'), 'settings-sync')}
          </Card>
          <ResetCard />
        </>
      )}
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
