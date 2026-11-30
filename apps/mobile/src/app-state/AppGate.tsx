import { SPACE, TYPE } from '@expense-planner/ui';
import { useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { LockGate } from '../lock/AppLock.tsx';
import { Onboarding } from '../onboarding/Onboarding.tsx';
import { CatchUpProvider } from '../recurring/CatchUp.tsx';
import { SyncProvider } from '../sync/SyncProvider.tsx';
import { ReminderOpener, RemindersProvider } from '../reminders/RemindersProvider.tsx';
import { useTheme } from '../theme/useTheme.ts';
import { useApp } from './AppProvider.tsx';
import { AlertText } from '../components/AlertText.tsx';

/** Shows onboarding until a profile exists (S01), then the app. */
export function AppGate({ children }: { children: React.ReactNode }) {
  const { app } = useApp();
  const { t } = useLanguage();
  const colors = useTheme();
  // EP-097 (D5): a link that started the app before a profile existed (a widget button, an app
  // shortcut) is not followed after onboarding; the app opens on Home.
  const onboarded = useRef(false);
  if (app.status === 'onboarding') onboarded.current = true;
  switch (app.status) {
    case 'loading':
      return <View style={[styles.fill, { backgroundColor: colors.background }]} />;
    case 'error':
      return (
        <View style={[styles.fill, styles.center, { backgroundColor: colors.background }]}>
          <AlertText style={[styles.message, { color: colors.text }]}>
            {t('startup.cannotOpen')}
          </AlertText>
        </View>
      );
    case 'upgradeRequired':
      return (
        <View style={[styles.fill, styles.center, { backgroundColor: colors.background }]}>
          <AlertText style={[styles.message, { color: colors.text }]}>
            {t('startup.updateRequired')}
          </AlertText>
        </View>
      );
    case 'onboarding':
      return <Onboarding />;
    case 'ready':
      return (
        <CatchUpProvider>
          <SyncProvider>
            {/* EP-033: reminders name no amount, so they are scheduled while locked too. */}
            <RemindersProvider>
              {/* EP-029: sync keeps running while the lock covers the app. */}
              <LockGate>
                <ReminderOpener />
                {onboarded.current ? <HomeAfterOnboarding /> : null}
                {children}
              </LockGate>
            </RemindersProvider>
          </SyncProvider>
        </CatchUpProvider>
      );
  }
}

/** Opens Home once, right after onboarding (EP-097, D5). */
function HomeAfterOnboarding() {
  const router = useRouter();
  useEffect(() => {
    router.replace('/');
  }, [router]);
  return null;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { justifyContent: 'center', padding: SPACE.xl },
  message: { fontSize: TYPE.body.size, lineHeight: TYPE.body.lineHeight },
});
