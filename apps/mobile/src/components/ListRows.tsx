import { MIN_TOUCH_TARGET, RADIUS, SPACE, TYPE, type IconName } from '@expense-planner/ui';
import { Children, Fragment, isValidElement, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useTheme } from '../theme/useTheme.ts';
import { Icon } from './Icon.tsx';
import { Text } from './Text.tsx';

/**
 * A titled group of rows in one card (Batch 2: S16 Settings and the More hub), as on web. Each
 * row has an icon badge, a label and either a chevron to a sub-page or a control below.
 */
export function ListGroup({
  title,
  children,
  testID,
}: {
  title?: string;
  children: ReactNode;
  testID?: string;
}) {
  const colors = useTheme();
  // `false` and `null` children (a row shown only sometimes) leave no divider behind.
  const rows = Children.toArray(children).filter(isValidElement);
  return (
    <View style={styles.group} testID={testID}>
      {title !== undefined && (
        <Text accessibilityRole="header" style={[styles.groupTitle, { color: colors.textMuted }]}>
          {title}
        </Text>
      )}
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        {rows.map((row, index) => (
          <Fragment key={index}>
            {index > 0 && <View style={[styles.divider, { backgroundColor: colors.border }]} />}
            {row}
          </Fragment>
        ))}
      </View>
    </View>
  );
}

function Badge({ icon }: { icon: IconName }) {
  const colors = useTheme();
  return (
    <View style={[styles.badge, { backgroundColor: colors.accentSoft }]}>
      <Icon name={icon} size={20} color={colors.text} />
    </View>
  );
}

/** A row that opens a sub-page: icon, label, the current value, a chevron. */
export function ListLinkRow({
  icon,
  label,
  value,
  onPress,
  testID,
}: {
  icon: IconName;
  label: string;
  value?: string | undefined;
  onPress: () => void;
  testID?: string;
}) {
  const colors = useTheme();
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={value === undefined ? label : `${label}, ${value}`}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.surfaceAlt }]}
    >
      <Badge icon={icon} />
      <Text style={[styles.label, { color: colors.text }]}>{label}</Text>
      {value !== undefined && (
        <Text style={[styles.value, { color: colors.textMuted }]}>{value}</Text>
      )}
      <Icon name="forward" size={18} color={colors.textMuted} />
    </Pressable>
  );
}

/** A row holding its own control (a choice list, a switch, a picker) below its label. */
export function ListControlRow({
  icon,
  label,
  hint,
  children,
  testID,
}: {
  icon: IconName;
  label?: string;
  hint?: string | undefined;
  children?: ReactNode;
  testID?: string;
}) {
  const colors = useTheme();
  return (
    <View style={[styles.row, styles.controlRow]} testID={testID}>
      <Badge icon={icon} />
      <View style={styles.body}>
        {label !== undefined && (
          <Text style={[styles.bodyLabel, { color: colors.text }]}>{label}</Text>
        )}
        {hint !== undefined && (
          <Text style={[styles.hint, { color: colors.textMuted }]}>{hint}</Text>
        )}
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  group: { marginTop: SPACE.xl, gap: SPACE.sm },
  groupTitle: {
    fontSize: TYPE.caption.size,
    lineHeight: TYPE.caption.lineHeight,
    fontWeight: '600',
    paddingHorizontal: SPACE.xs,
  },
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.lg,
    overflow: 'hidden',
    elevation: 1,
  },
  divider: { height: StyleSheet.hairlineWidth },
  row: {
    minHeight: MIN_TOUCH_TARGET,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    paddingVertical: SPACE.md,
    paddingHorizontal: SPACE.lg,
  },
  controlRow: { alignItems: 'flex-start' },
  badge: {
    width: 40,
    height: 40,
    borderRadius: RADIUS.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: { flex: 1, minWidth: 0, gap: SPACE.xs, paddingTop: SPACE.sm },
  label: { flex: 1, fontSize: TYPE.body.size, lineHeight: TYPE.body.lineHeight },
  value: {
    flexShrink: 1,
    fontSize: TYPE.caption.size,
    lineHeight: TYPE.caption.lineHeight,
  },
  bodyLabel: { fontSize: TYPE.body.size, lineHeight: TYPE.body.lineHeight },
  hint: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
});
