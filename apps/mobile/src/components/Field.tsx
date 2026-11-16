import { MIN_TOUCH_TARGET, RADIUS, SPACE, TYPE } from '@expense-planner/ui';
import { StyleSheet, View, type TextInputProps } from 'react-native';
import { Text, TextInput } from './Text.tsx';
import { useTheme } from '../theme/useTheme.ts';
import { useAnnounce } from './useAnnounce.ts';

const LRM = '\u200E';

/** Labelled text field; the label is also the accessibility label of the input. */
export function Field({
  label,
  hint,
  error,
  testID,
  ...input
}: {
  label: string;
  hint?: string;
  error?: string | null;
  testID?: string;
} & Pick<
  TextInputProps,
  | 'value'
  | 'onChangeText'
  | 'keyboardType'
  | 'placeholder'
  | 'autoComplete'
  | 'multiline'
  | 'secureTextEntry'
  | 'autoCapitalize'
  | 'maxLength'
> & {
    ltr?: boolean;
  }) {
  const colors = useTheme();
  const { ltr, value, onChangeText, maxLength, ...rest } = input;
  useAnnounce(error);
  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: colors.text }]}>{label}</Text>
      <TextInput
        {...rest}
        // Android ignores writingDirection on TextInput, so an LTR field in an RTL layout
        // starts with a left-to-right mark (stripped again on input); otherwise "-87.25"
        // shows as "87.25-" (EP-008).
        value={ltr && value !== undefined ? `${LRM}${value}` : value}
        onChangeText={(text) => onChangeText?.(ltr ? text.replaceAll(LRM, '') : text)}
        // The mark is not the user's text: without the extra place, a 6-digit sign-in code
        // could only take 5 digits (EP-020).
        maxLength={ltr && maxLength !== undefined ? maxLength + 1 : maxLength}
        testID={testID}
        accessibilityLabel={label}
        accessibilityHint={hint}
        placeholderTextColor={colors.textMuted}
        style={[
          styles.input,
          {
            color: colors.text,
            backgroundColor: colors.surface,
            borderColor: error ? colors.expense : colors.border,
          },
          // Amounts are typed left to right in either language (EP-003a).
          ltr && { writingDirection: 'ltr', textAlign: 'left' },
        ]}
      />
      {hint && <Text style={[styles.hint, { color: colors.textMuted }]}>{hint}</Text>}
      {error && (
        <Text accessibilityRole="alert" style={[styles.hint, { color: colors.expense }]}>
          {error}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { marginTop: SPACE.lg, gap: SPACE.xs },
  label: { fontSize: TYPE.label.size, lineHeight: TYPE.label.lineHeight, fontWeight: '600' },
  input: {
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: SPACE.md,
    borderWidth: 1,
    borderRadius: RADIUS.md,
    fontSize: TYPE.body.size,
  },
  hint: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
});
