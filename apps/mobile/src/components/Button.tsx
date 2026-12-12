import { MIN_TOUCH_TARGET, RADIUS, SPACE, TYPE } from '@expense-planner/ui';
import { useRef } from 'react';
import { Animated, Pressable, StyleSheet, useWindowDimensions } from 'react-native';
import { MOTION, useReducedMotion } from './motion.ts';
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
  expanded,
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
  /** For a button that shows or hides a section. */
  expanded?: boolean;
}) {
  const colors = useTheme();
  const primary = kind === 'primary';
  // Android drew a label that fitted its measured width on two lines and showed only the
  // first, so a button sized to its text lost its last word ("Write off" drew as "Write"),
  // most often as the first button of a wrapped row. One line at normal text size draws it
  // whole; the longest built-in label fits a 360 dp phone. Large text and long names (a
  // purchase title, say) still wrap, so nothing is cut short.
  const fontScale = useWindowDimensions().fontScale;
  const oneLine = fontScale < 1.3 && label.length <= 32;
  // EP-099: a short press-in, off under reduced motion; the tap itself is never delayed.
  const reduced = useReducedMotion();
  const scale = useRef(new Animated.Value(1)).current;
  const press = (to: number) => {
    if (reduced) return;
    Animated.timing(scale, { toValue: to, duration: MOTION.fast, useNativeDriver: true }).start();
  };
  return (
    <AnimatedPressable
      onPressIn={() => press(0.97)}
      onPressOut={() => press(1)}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={expanded === undefined ? { disabled } : { disabled, expanded }}
      disabled={disabled}
      onPress={onPress}
      testID={testID}
      hitSlop={size === 'compact' ? { top: 4, bottom: 4 } : undefined}
      style={[
        styles.button,
        { transform: [{ scale }] },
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
        numberOfLines={oneLine ? 1 : undefined}
        style={[
          styles.label,
          { color: disabled ? colors.disabled : primary ? colors.onAccent : colors.text },
        ]}
      >
        {label}
      </Text>
    </AnimatedPressable>
  );
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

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
