import { TYPE } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import { StyleSheet, Text } from 'react-native';
import { useActiveProfile } from '../app-state/AppProvider.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useTheme } from '../theme/useTheme.ts';
import { PlaceholderScreen } from './PlaceholderScreen.tsx';

/** S02 until EP-012: an honest empty dashboard for the new local profile. */
export function HomeScreen() {
  const { t } = useLanguage();
  const colors = useTheme();
  const { session } = useActiveProfile();
  const profile = useQuery({ queryKey: ['profile'], queryFn: () => session.profiles.get() });
  const name = profile.data?.name;
  return (
    <PlaceholderScreen screen="S02">
      {name && (
        <Text style={[styles.greeting, { color: colors.text }]}>
          {t('home.greeting', { name })}
        </Text>
      )}
      <Text style={[styles.empty, { color: colors.textMuted }]}>{t('home.empty')}</Text>
    </PlaceholderScreen>
  );
}

const styles = StyleSheet.create({
  greeting: { fontSize: TYPE.title.size, lineHeight: TYPE.title.lineHeight },
  empty: { fontSize: TYPE.body.size, lineHeight: TYPE.body.lineHeight },
});
