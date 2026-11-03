import { RADIUS, SPACE, TYPE } from '@expense-planner/ui';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/useTheme.ts';

export function Card({ title, children }: { title?: string; children: React.ReactNode }) {
  const colors = useTheme();
  return (
    <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      {title && <Text style={[styles.title, { color: colors.text }]}>{title}</Text>}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginTop: SPACE.lg,
    padding: SPACE.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.lg,
    gap: SPACE.sm,
  },
  title: { fontSize: TYPE.label.size, lineHeight: TYPE.label.lineHeight, fontWeight: '600' },
});
