import { MIN_TOUCH_TARGET, RADIUS, SPACE, TYPE, type IconName } from '@expense-planner/ui';
import { Children, Fragment, isValidElement, type ReactNode } from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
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
  // At large text the value goes under the label, so neither breaks inside a word.
  const large = useWindowDimensions().fontScale >= 1.3;
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={value === undefined ? label : `${label}, ${value}`}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.surfaceAlt }]}
    >
      <Badge icon={icon} />
      {large ? (
        <View style={styles.stack}>
          <Text style={[styles.bodyLabel, { color: colors.text }]}>{label}</Text>
          {value !== undefined && (
            <Text style={[styles.hint, { color: colors.textMuted }]}>{value}</Text>
          )}
        </View>
      ) : (
        <>
          <Text style={[styles.label, { color: colors.text }]}>{label}</Text>
          {value !== undefined && (
            <Text style={[styles.value, { color: colors.textMuted }]}>{value}</Text>
          )}
        </>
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
  stack: { flex: 1, minWidth: 0, gap: 2 },
  bodyLabel: { fontSize: TYPE.body.size, lineHeight: TYPE.body.lineHeight },
  hint: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
  record: {
    marginTop: SPACE.sm,
    padding: SPACE.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.lg,
    gap: SPACE.sm,
    elevation: 1,
  },
  recordHead: {
    minHeight: MIN_TOUCH_TARGET,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
  },
  recordText: { flex: 1, minWidth: 0, gap: 2 },
  recordTitle: {
    fontSize: TYPE.body.size,
    lineHeight: TYPE.body.lineHeight,
    fontWeight: '600',
  },
  recordAmount: { flexShrink: 0, maxWidth: '50%' },
  titleLine: { flexDirection: 'row', alignItems: 'center', gap: SPACE.xs },
  titleText: { flexShrink: 1 },
  recordActions: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm },
  segments: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm, marginTop: SPACE.xs },
  segmentsRow: { flexWrap: 'nowrap' },
  segmentsStack: { flexDirection: 'column' },
  segment: {
    maxWidth: '100%',
    minHeight: MIN_TOUCH_TARGET,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACE.xs,
    paddingHorizontal: SPACE.md,
    borderWidth: 1,
    borderRadius: RADIUS.md,
  },
  segmentEqual: { flex: 1, paddingHorizontal: SPACE.sm },
  segmentLabelFill: { flex: 1 },
  segmentLabel: {
    textAlign: 'center',
    fontSize: TYPE.label.size,
    lineHeight: TYPE.label.lineHeight,
  },
  bold: { fontWeight: '600' },
});

/**
 * A record on the remaining lists (Batch 2: S12, S14, S15, S20), as on web: an icon badge, the
 * title and its details, the amount at the end, then any actions below. At large text the
 * amount moves under the title.
 */
export function RecordRow({
  icon,
  title,
  amount,
  meta = [],
  onPress,
  testID,
  children,
  titleAccessory,
}: {
  icon: ReactNode;
  title: string;
  /** A control beside the title, such as the S12 favourite star (EP-065). */
  titleAccessory?: ReactNode;
  amount?: ReactNode;
  meta?: readonly (string | ReactNode)[];
  /** Opens the record: the title row becomes a link. */
  onPress?: () => void;
  testID?: string;
  children?: ReactNode;
}) {
  const colors = useTheme();
  const large = useWindowDimensions().fontScale >= 1.3;
  const head = (
    <View style={styles.recordHead}>
      {icon}
      <View style={styles.recordText}>
        {titleAccessory ? (
          <View style={styles.titleLine}>
            <Text style={[styles.recordTitle, styles.titleText, { color: colors.text }]}>
              {title}
            </Text>
            {titleAccessory}
          </View>
        ) : (
          <Text style={[styles.recordTitle, { color: colors.text }]}>{title}</Text>
        )}
        {meta.map((line, i) =>
          typeof line === 'string' ? (
            <Text key={i} style={[styles.hint, { color: colors.textMuted }]}>
              {line}
            </Text>
          ) : (
            <Fragment key={i}>{line}</Fragment>
          ),
        )}
        {large && amount}
      </View>
      {!large && amount !== undefined && <View style={styles.recordAmount}>{amount}</View>}
    </View>
  );
  return (
    <View
      testID={testID}
      style={[styles.record, { backgroundColor: colors.surface, borderColor: colors.border }]}
    >
      {onPress ? (
        <Pressable
          accessibilityRole="link"
          onPress={onPress}
          style={({ pressed }) => pressed && { opacity: 0.7 }}
        >
          {head}
        </Pressable>
      ) : (
        head
      )}
      {children}
    </View>
  );
}

/** The compact actions under a record (Batch 2). */
export function RecordActions({ children }: { children: ReactNode }) {
  return <View style={styles.recordActions}>{children}</View>;
}

/**
 * One-tap choices as chips that wrap, inside a list row (S16, Batch 2): the selected one in
 * the accent colour with a check. A radio group for TalkBack; each chip's test id is
 * `${testID}-${value}`, as ChoiceList's rows.
 */
export function Segments({
  label,
  choices,
  value,
  onChange,
  testID,
}: {
  label: string;
  choices: readonly { value: string; label: string }[];
  value: string;
  onChange: (value: string) => void;
  testID: string;
}) {
  const colors = useTheme();
  // Up to three choices share one row in equal parts, each label taking its chip's width
  // (sized to its own text, Android dropped the last word of some Readex Pro Arabic labels);
  // at large text they stack. Longer lists (the warning levels) wrap, sized to short labels.
  const large = useWindowDimensions().fontScale >= 1.3;
  const layout = choices.length > 3 ? 'wrap' : large ? 'stack' : 'row';
  return (
    <View
      style={[
        styles.segments,
        layout === 'stack' && styles.segmentsStack,
        layout === 'row' && styles.segmentsRow,
      ]}
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
    >
      {choices.map((choice) => {
        const selected = choice.value === value;
        return (
          <Pressable
            key={choice.value}
            testID={`${testID}-${choice.value}`}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected }}
            onPress={() => onChange(choice.value)}
            style={[
              styles.segment,
              layout === 'row' && styles.segmentEqual,
              {
                backgroundColor: selected ? colors.accent : colors.surfaceAlt,
                borderColor: selected ? colors.accent : colors.border,
              },
            ]}
          >
            {selected && <Icon name="check" size={16} color={colors.onAccent} />}
            <Text
              style={[
                styles.segmentLabel,
                layout !== 'wrap' && styles.segmentLabelFill,
                { color: selected ? colors.onAccent : colors.text },
                selected && styles.bold,
              ]}
            >
              {choice.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
