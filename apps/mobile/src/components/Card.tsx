import { ELEVATION, RADIUS, SPACE, TYPE, type IconName } from '@expense-planner/ui';
import { StyleSheet, View } from 'react-native';
import { Text } from './Text.tsx';
import { useTheme } from '../theme/useTheme.ts';
import { CategoryIcon } from './premium.tsx';

/** A card; `icon` puts an icon badge beside its title (Batch 2). */
export function Card({
  title,
  icon,
  children,
}: {
  title?: string;
  icon?: IconName;
  children: React.ReactNode;
}) {
  const colors = useTheme();
  return (
    <View
      style={[
        styles.card,
        { backgroundColor: colors.surface, borderColor: colors.border, shadowColor: colors.shadow },
      ]}
    >
      {title && icon ? (
        <View style={styles.head}>
          <CategoryIcon icon={icon} size={40} />
          <Text style={[styles.title, styles.flex, { color: colors.text }]}>{title}</Text>
        </View>
      ) : (
        title && <Text style={[styles.title, { color: colors.text }]}>{title}</Text>
      )}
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
  head: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md },
  flex: { flex: 1 },
  title: {
    fontSize: TYPE.cardTitle.size,
    lineHeight: TYPE.cardTitle.lineHeight,
    fontWeight: '600',
  },
});
