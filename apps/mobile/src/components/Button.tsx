import { MIN_TOUCH_TARGET, RADIUS, SPACE, TYPE } from '@expense-planner/ui';
import { Pressable, StyleSheet, Text } from 'react-native';
import { useTheme } from '../theme/useTheme.ts';

export function Button({
  label,
  onPress,
  kind = 'primary',
  disabled = false,
  testID,
  accessibilityLabel,
}: {
  label: string;
  onPress: () => void;
  kind?: 'primary' | 'secondary';
  disabled?: boolean;
  testID?: string;
  /** Spoken name when the visible label is a symbol (e.g. "‹"). */
  accessibilityLabel?: string;
}) {
  const colors = useTheme();
  const primary = kind === 'primary';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      testID={testID}
      style={[
        styles.button,
        {
          backgroundColor: primary ? colors.primary : colors.surface,
          borderColor: primary ? colors.primary : colors.border,
          opacity: disabled ? 0.6 : 1,
        },
      ]}
    >
      <Text style={[styles.label, { color: primary ? colors.onPrimary : colors.text }]}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: SPACE.xl,
    borderWidth: 1,
    borderRadius: RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Bold (700), not 600: Android fakes semi-bold and under-measures it, clipping words.
  label: { fontSize: TYPE.label.size, lineHeight: TYPE.label.lineHeight, fontWeight: '700' },
});
