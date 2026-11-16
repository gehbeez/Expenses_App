import { SPACE, TYPE } from '@expense-planner/ui';
import { StyleSheet, View } from 'react-native';
import { Text } from './Text.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useTheme } from '../theme/useTheme.ts';
import { useAnnounce } from './useAnnounce.ts';

/**
 * Shown while a report leaves out records a newer app wrote (ADR-022, ADR-024, INV-D17), so
 * a partial figure never looks complete. Not dismissible (EP-049, D3).
 */
export function IncompleteNotice({ count }: { count: number | undefined }) {
  const colors = useTheme();
  const { t } = useLanguage();
  const text = count ? t('report.incomplete') : null;
  useAnnounce(text);
  if (!text) return null;
  return (
    <View
      testID="report-incomplete"
      style={[
        styles.box,
        {
          backgroundColor: colors.surface,
          borderColor: colors.border,
          borderStartColor: colors.warning,
        },
      ]}
    >
      <Text style={[styles.text, { color: colors.text }]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    marginTop: SPACE.md,
    padding: SPACE.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderStartWidth: 4,
    borderRadius: SPACE.sm,
  },
  text: { fontSize: TYPE.body.size, lineHeight: TYPE.body.lineHeight },
});
