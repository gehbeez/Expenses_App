import { ELEVATION, RADIUS, SPACE, TYPE } from '@expense-planner/ui';
import { StyleSheet, View } from 'react-native';
import { Text } from './Text.tsx';
import { useTheme } from '../theme/useTheme.ts';

export function Card({ title, children }: { title?: string; children: React.ReactNode }) {
  const colors = useTheme();
  return (
    <View
      style={[
        styles.card,
        { backgroundColor: colors.surface, borderColor: colors.border, shadowColor: colors.shadow },
      ]}
    >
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
    // One subtle raised level (ADR-040); Android draws it from elevation.
    elevation: 1,
    shadowOpacity: ELEVATION.cardOpacity,
    shadowRadius: ELEVATION.cardBlur / 2,
    shadowOffset: { width: 0, height: ELEVATION.cardOffsetY },
  },
  title: {
    fontSize: TYPE.cardTitle.size,
    lineHeight: TYPE.cardTitle.lineHeight,
    fontWeight: '600',
  },
});
