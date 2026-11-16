import { SPACE, TYPE } from '@expense-planner/ui';
import { StyleSheet, View } from 'react-native';
import { Text } from './Text.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useTheme } from '../theme/useTheme.ts';
import { Button } from './Button.tsx';
import { useAnnounce } from './useAnnounce.ts';

/**
 * ScreenError contract (EP-071): a screen's data could not load. TalkBack announces the
 * message, and Retry reloads only that screen's data; nothing is written.
 */
export function ScreenError({ message, onRetry }: { message: string; onRetry: () => void }) {
  const colors = useTheme();
  const { t } = useLanguage();
  useAnnounce(message);
  return (
    <View style={styles.box} testID="screen-error">
      <Text accessibilityRole="alert" style={[styles.text, { color: colors.expense }]}>
        {message}
      </Text>
      <Button kind="secondary" label={t('common.retry')} onPress={onRetry} testID="screen-retry" />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: SPACE.md, alignItems: 'flex-start' },
  text: { fontSize: TYPE.body.size, lineHeight: TYPE.body.lineHeight },
});
