import type { Money } from '@expense-planner/contracts';
import { formatAmount, toIsolatedText, TYPE } from '@expense-planner/ui';
import { StyleSheet, View } from 'react-native';
import { Text } from './Text.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useTheme } from '../theme/useTheme.ts';

/**
 * The only way the mobile app shows an amount (EP-003a spike 4): Unicode isolates keep the
 * number LTR and the currency intact in either direction. Income and expense carry a text
 * label as well as a colour (ADR-012).
 */
export function AmountText({
  money,
  kind,
  size = 'amount',
  color,
  showKind = true,
  fill = false,
}: {
  money: Money;
  kind?: 'income' | 'expense' | undefined;
  /** Type token for the number (EP-088): the hero card, rows and facts use smaller sizes. */
  size?: 'hero' | 'amount' | 'cardTitle' | 'body' | 'label';
  /** Overrides the colour, e.g. on the navy hero card. */
  color?: string | undefined;
  /** When false the kind is spoken but not shown; the sign and colour show it (rows). */
  showKind?: boolean;
  /**
   * The value takes the width of its own row. Use it only where the amount stands alone on a
   * line: sized to its text, Android measured some Arabic amounts short and put the
   * currency's final dot on a second line (Phase 2C). Beside other items it would take their
   * space.
   */
  fill?: boolean;
}) {
  const { language, t } = useLanguage();
  const colors = useTheme();
  const amount = formatAmount(money, language);
  const label = kind ? t(`amount.${kind}`) : undefined;
  const type = TYPE[size];
  return (
    <View
      style={styles.row}
      accessible
      accessibilityLabel={label ? `${label}, ${amount.text}` : amount.text}
      testID="amount"
    >
      {label && showKind && <Text style={[styles.kind, { color: colors.textMuted }]}>{label}</Text>}
      <Text
        style={[
          styles.value,
          fill && styles.fill,
          size !== 'amount' && { fontSize: type.size, lineHeight: type.lineHeight },
          size === 'hero' && { fontWeight: '600' },
          { color: color ?? (kind ? colors[kind] : colors.text) },
        ]}
        testID="amount-value"
      >
        {toIsolatedText(amount)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  // flexDirection 'row' follows the layout direction: start is right in Arabic.
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 },
  kind: { fontSize: TYPE.label.size, lineHeight: TYPE.label.lineHeight },
  fill: { flexGrow: 1, flexShrink: 1 },
  value: {
    fontSize: TYPE.amount.size,
    lineHeight: TYPE.amount.lineHeight,
    fontVariant: ['tabular-nums'],
  },
});
