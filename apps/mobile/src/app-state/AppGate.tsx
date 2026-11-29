import { SPACE, TYPE } from '@expense-planner/ui';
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
                {children}
              </LockGate>
            </RemindersProvider>
          </SyncProvider>
        </CatchUpProvider>
      );
  }
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { justifyContent: 'center', padding: SPACE.xl },
  message: { fontSize: TYPE.body.size, lineHeight: TYPE.body.lineHeight },
});
