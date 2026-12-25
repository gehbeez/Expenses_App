import { homePreferences, saveHomePreferences } from '@expense-planner/application';
import { PREFERRED_DASHBOARDS, SCREENS, preferredDashboardPath } from '@expense-planner/ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useServices } from '../app-state/AppProvider.tsx';
import { AlertText } from '../components/AlertText.tsx';
import { ChoiceList } from '../components/ChoiceList.tsx';
import { ListLinkRow } from '../components/ListRows.tsx';
import { Screen } from '../components/Screen.tsx';
import { Text } from '../components/Text.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useTheme } from '../theme/useTheme.ts';

export const OPENS_WITH_ROUTE = '/more/settings-opens-with';

/** The stored choice as shown: a screen this app does not offer opens Home (ADR-018). */
function shownChoice(stored: string | null): string {
  return stored && preferredDashboardPath(stored) ? stored : '';
}

/**
 * S16 General, "Opens with" (F-15.16; owner, 2026-12-24, D1 to D4). Android is a phone (D2), so
 * it reads and saves the phone record of the Home preferences, which syncs; display only.
 */
export function OpensWithRow() {
  const { active } = useServices();
  const { t } = useLanguage();
  const router = useRouter();
  const prefs = useQuery({
    queryKey: ['settings', 'opensWith', 'phone'],
    queryFn: () => homePreferences(active, 'phone'),
  });
  const choice = shownChoice(prefs.data?.preferredDashboard ?? null);
  return (
    <ListLinkRow
      icon="home"
      label={t('settings.opensWith')}
      value={
        prefs.data
          ? t(choice ? SCREENS[choice as keyof typeof SCREENS].titleKey : 'screen.S02')
          : undefined
      }
      onPress={() => router.push(OPENS_WITH_ROUTE)}
      testID="settings-opens-with"
    />
  );
}

/** The sub-page: Home or one of the dashboards; choosing one saves it and goes back. */
export function OpensWithSettings() {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const [failed, setFailed] = useState(false);
  const prefs = useQuery({
    queryKey: ['settings', 'opensWith', 'phone'],
    queryFn: () => homePreferences(active, 'phone'),
  });
  const change = useMutation({
    mutationFn: async (screen: string | null) => {
      // Read again, so a change made meanwhile (a sync) is not a conflict here.
      const current = await homePreferences(active, 'phone');
      return saveHomePreferences(deps, active, current, { preferredDashboard: screen });
    },
    onMutate: () => setFailed(false),
    onSuccess: () => router.back(),
    onError: () => setFailed(true),
  });
  return (
    <Screen title={t('settings.opensWith')} testID="screen-S16-opens-with">
      {failed && <AlertText style={{ color: colors.expense }}>{t('error.generic')}</AlertText>}
      <Text style={{ color: colors.textMuted }}>{t('settings.opensWith.hint')}</Text>
      {prefs.data && (
        <ChoiceList
          label={t('settings.opensWith')}
          choices={[
            { value: '', label: t('screen.S02') },
            ...PREFERRED_DASHBOARDS.map((d) => ({
              value: d.screen,
              label: t(SCREENS[d.screen].titleKey),
            })),
          ]}
          value={
            change.isPending ? (change.variables ?? '') : shownChoice(prefs.data.preferredDashboard)
          }
          onChange={(v) => {
            if (!change.isPending) change.mutate(v === '' ? null : v);
          }}
          testID="opens-with"
        />
      )}
    </Screen>
  );
}
