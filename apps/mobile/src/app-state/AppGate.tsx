import { SPACE, TYPE } from '@expense-planner/ui';
import { StyleSheet, Text, View } from 'react-native';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { Onboarding } from '../onboarding/Onboarding.tsx';
import { CatchUpProvider } from '../recurring/CatchUp.tsx';
import { useTheme } from '../theme/useTheme.ts';
import { useApp } from './AppProvider.tsx';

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
          <Text accessibilityRole="alert" style={[styles.message, { color: colors.text }]}>
            {t('startup.cannotOpen')}
          </Text>
        </View>
      );
    case 'upgradeRequired':
      return (
        <View style={[styles.fill, styles.center, { backgroundColor: colors.background }]}>
          <Text accessibilityRole="alert" style={[styles.message, { color: colors.text }]}>
            {t('startup.updateRequired')}
          </Text>
        </View>
      );
    case 'onboarding':
      return <Onboarding />;
    case 'ready':
      return <CatchUpProvider>{children}</CatchUpProvider>;
  }
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { justifyContent: 'center', padding: SPACE.xl },
  message: { fontSize: TYPE.body.size, lineHeight: TYPE.body.lineHeight },
});
