import { SCREENS, TYPE, type ScreenId } from '@expense-planner/ui';
import { StyleSheet, Text } from 'react-native';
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
      <Text style={[styles.caption, { color: colors.textMuted }]}>{screen}</Text>
      {children}
      <Text style={[styles.body, { color: colors.textMuted }]}>
        {t('placeholder.body', { item: info.backlogItem })}
      </Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  caption: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
  body: { fontSize: TYPE.body.size, lineHeight: TYPE.body.lineHeight },
});
