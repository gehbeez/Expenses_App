import { SPACE, TYPE } from '@expense-planner/ui';
import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Text } from './Text.tsx';
import { useTheme } from '../theme/useTheme.ts';

/**
 * One "label and value" line (EP-074, G1): the label muted, the value beside it (wrapping under
 * it when both do not fit). `style` replaces the default line layout, so a screen keeps its own
 * spacing; `shrinkLabel` lets a long label shrink beside its value instead.
 */
export function Fact({
  label,
  children,
  testID,
  style,
  shrinkLabel = false,
}: {
  label: string;
  children: ReactNode;
  testID?: string | undefined;
  style?: StyleProp<ViewStyle>;
  shrinkLabel?: boolean;
}) {
  const colors = useTheme();
  return (
    <View style={style ?? styles.inline} {...(testID !== undefined ? { testID } : {})}>
      <Text
        style={[styles.caption, { color: colors.textMuted }, shrinkLabel ? styles.shrink : null]}
      >
        {label}
      </Text>
      {typeof children === 'string' ? (
        <Text style={{ color: colors.text }}>{children}</Text>
      ) : (
        children
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  inline: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: SPACE.sm,
  },
  caption: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
  shrink: { flexShrink: 1 },
});
