import { SCREENS, TYPE, type ScreenId } from '@expense-planner/ui';
import { StyleSheet } from 'react-native';
import { Text } from './Text.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useTheme } from '../theme/useTheme.ts';
import { Screen } from './Screen.tsx';

/** Stand-in for a screen delivered by a later backlog item; carries its screen ID. */
export function PlaceholderScreen({
  screen,
  children,
}: {
  screen: ScreenId;
  children?: React.ReactNode;
}) {
  const { t } = useLanguage();
  const colors = useTheme();
  const info = SCREENS[screen];
  return (
    <Screen title={t(info.titleKey)} testID={`screen-${screen}`}>
      {children}
      <Text style={[styles.body, { color: colors.textMuted }]}>{t('placeholder.body')}</Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { fontSize: TYPE.body.size, lineHeight: TYPE.body.lineHeight },
});
