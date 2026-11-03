import type { Money } from '@expense-planner/contracts';
import { formatAmount, toIsolatedText, TYPE } from '@expense-planner/ui';
import { StyleSheet, Text, View } from 'react-native';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useTheme } from '../theme/useTheme.ts';

/**
 * The only way the mobile app shows an amount (EP-003a spike 4): Unicode isolates keep the
 * number LTR and the currency intact in either direction. Income and expense carry a text
 * label as well as a colour (ADR-012).
 */
export function AmountText({ money, kind }: { money: Money; kind?: 'income' | 'expense' }) {
  const { language, t } = useLanguage();
  const colors = useTheme();
  const amount = formatAmount(money, language);
  const label = kind ? t(`amount.${kind}`) : undefined;
  return (
    <View
      style={styles.row}
      accessible
      accessibilityLabel={label ? `${label}, ${amount.text}` : amount.text}
      testID="amount"
    >
      {label && <Text style={[styles.kind, { color: colors.textMuted }]}>{label}</Text>}
      <Text
        style={[styles.value, { color: kind ? colors[kind] : colors.text }]}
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
  value: {
    fontSize: TYPE.amount.size,
    lineHeight: TYPE.amount.lineHeight,
    fontVariant: ['tabular-nums'],
  },
});
