import { MIN_TOUCH_TARGET, RADIUS, SPACE, TYPE } from '@expense-planner/ui';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from './Text.tsx';
import { useTheme } from '../theme/useTheme.ts';
import { AlertText } from './AlertText.tsx';

export interface Choice {
  value: string;
  label: string;
  detail?: string;
}

/** Labelled single-choice list (radio group); works with screen readers and in RTL. */
export function ChoiceList({
  label,
  choices,
  value,
  onChange,
  error,
  testID,
  inline = false,
}: {
  label: string;
  choices: readonly Choice[];
  value: string;
  onChange: (value: string) => void;
  error?: string | null;
  testID: string;
  /** Inside a list row that already shows the label (S16, Batch 2): the label is spoken only. */
  inline?: boolean;
}) {
  const colors = useTheme();
  return (
    <View style={[styles.field, inline && styles.inline]}>
      {!inline && <Text style={[styles.label, { color: colors.text }]}>{label}</Text>}
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={label}
        style={[
          styles.box,
          { borderColor: error ? colors.expense : colors.border, backgroundColor: colors.surface },
        ]}
      >
        {choices.map((choice, i) => {
          const selected = choice.value === value;
          return (
            <Pressable
              key={choice.value}
              testID={`${testID}-${choice.value}`}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              accessibilityLabel={
                choice.detail ? `${choice.label}, ${choice.detail}` : choice.label
              }
              onPress={() => onChange(choice.value)}
              style={[
                styles.choice,
                i > 0 && {
                  borderTopWidth: StyleSheet.hairlineWidth,
                  borderTopColor: colors.border,
                },
                selected && { backgroundColor: colors.surfaceAlt },
              ]}
            >
              <Text style={[styles.text, { color: colors.text }, selected && styles.bold]}>
                {choice.label}
              </Text>
              {choice.detail && (
                <Text style={[styles.detail, { color: colors.textMuted }]}>{choice.detail}</Text>
              )}
            </Pressable>
          );
        })}
      </View>
      {error && <AlertText style={[styles.detail, { color: colors.expense }]}>{error}</AlertText>}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { marginTop: SPACE.lg, gap: SPACE.xs },
  inline: { marginTop: SPACE.xs },
  label: { fontSize: TYPE.label.size, lineHeight: TYPE.label.lineHeight, fontWeight: '600' },
  box: { borderWidth: 1, borderRadius: RADIUS.md, overflow: 'hidden' },
  choice: {
    minHeight: MIN_TOUCH_TARGET,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    paddingHorizontal: SPACE.md,
  },
  text: { flex: 1, fontSize: TYPE.body.size },
  detail: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
  bold: { fontWeight: '600' },
});
