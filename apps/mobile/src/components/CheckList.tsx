import { MIN_TOUCH_TARGET, RADIUS, SPACE, TYPE } from '@expense-planner/ui';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from './Text.tsx';
import { useTheme } from '../theme/useTheme.ts';

export interface CheckItem {
  value: string;
  label: string;
}

/** Labelled multiple-choice list (checkboxes); works with screen readers and in RTL. */
export function CheckList({
  label,
  items,
  selected,
  onToggle,
  testID,
}: {
  label: string;
  items: readonly CheckItem[];
  selected: readonly string[];
  onToggle: (value: string) => void;
  testID: string;
}) {
  const colors = useTheme();
  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: colors.text }]}>{label}</Text>
      <View
        accessibilityLabel={label}
        style={[styles.box, { borderColor: colors.border, backgroundColor: colors.surface }]}
      >
        {items.map((item, i) => {
          const checked = selected.includes(item.value);
          return (
            <Pressable
              key={item.value}
              testID={`${testID}-${item.value}`}
              accessibilityRole="checkbox"
              accessibilityState={{ checked }}
              accessibilityLabel={item.label}
              onPress={() => onToggle(item.value)}
              style={[
                styles.item,
                i > 0 && {
                  borderTopWidth: StyleSheet.hairlineWidth,
                  borderTopColor: colors.border,
                },
              ]}
            >
              <View
                style={[
                  styles.box2,
                  {
                    borderColor: checked ? colors.accent : colors.border,
                    backgroundColor: checked ? colors.accent : 'transparent',
                  },
                ]}
              >
                {checked && <Text style={[styles.tick, { color: colors.onAccent }]}>✓</Text>}
              </View>
              <Text style={[styles.text, { color: colors.text }]}>{item.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  field: { marginTop: SPACE.lg, gap: SPACE.xs },
  label: { fontSize: TYPE.label.size, lineHeight: TYPE.label.lineHeight, fontWeight: '600' },
  box: { borderWidth: 1, borderRadius: RADIUS.md, overflow: 'hidden' },
  item: {
    minHeight: MIN_TOUCH_TARGET,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    paddingHorizontal: SPACE.md,
  },
  box2: {
    width: 22,
    height: 22,
    borderWidth: 2,
    borderRadius: RADIUS.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tick: { fontSize: 14, fontWeight: '700', lineHeight: 16 },
  text: { flex: 1, fontSize: TYPE.body.size },
});
