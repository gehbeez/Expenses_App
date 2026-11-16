import { MIN_TOUCH_TARGET, RADIUS, SPACE, TYPE } from '@expense-planner/ui';
import { Pressable, StyleSheet } from 'react-native';
import { Text } from './Text.tsx';
import { useTheme } from '../theme/useTheme.ts';

export function Button({
  label,
  onPress,
  kind = 'primary',
  size = 'regular',
  disabled = false,
  testID,
  accessibilityLabel,
}: {
  label: string;
  onPress: () => void;
  kind?: 'primary' | 'secondary';
  /** `compact`: 40 dp on screen, still a 48 dp touch target (ADR-040, point 4; P2-7). */
  size?: 'regular' | 'compact';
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
      hitSlop={size === 'compact' ? { top: 4, bottom: 4 } : undefined}
      style={[
        styles.button,
        size === 'compact' && styles.compact,
        {
          // Disabled uses the disabled token, not opacity, so it keeps 3:1 (EP-070).
          // Primary actions are gold with navy text (ADR-040, spec 3.2).
          backgroundColor: primary && !disabled ? colors.accent : colors.surface,
          borderColor: disabled ? colors.disabled : primary ? colors.accent : colors.border,
        },
      ]}
    >
      <Text
        style={[
          styles.label,
          { color: disabled ? colors.disabled : primary ? colors.onAccent : colors.text },
        ]}
      >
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
  compact: { minHeight: 40, paddingHorizontal: SPACE.lg },
  // Readex Pro SemiBold is a real font file (Text.tsx), so no faked weight clips words.
  label: { fontSize: TYPE.label.size, lineHeight: TYPE.label.lineHeight, fontWeight: '600' },
});
