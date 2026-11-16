import type { CurrencyCode } from '@expense-planner/contracts';
import { TYPE } from '@expense-planner/ui';
import { View } from 'react-native';
import { Text } from '../components/Text.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useTheme } from '../theme/useTheme.ts';

/** Gross and refunds under a net expense figure, shown only when refunds exist (ADR-025). */
export function RefundLines({
  currency,
  grossMinor,
  refundsMinor,
}: {
  currency: CurrencyCode;
  grossMinor: number;
  refundsMinor: number;
}) {
  const { t } = useLanguage();
  const colors = useTheme();
  if (refundsMinor === 0) return null;
  const caption = { color: colors.textMuted, fontSize: TYPE.caption.size };
  return (
    <View testID="refund-lines">
      <Text style={caption}>{t('report.gross')}</Text>
      <AmountText money={{ currency, amountMinor: grossMinor }} />
      <Text style={caption}>{t('report.refunds')}</Text>
      <AmountText money={{ currency, amountMinor: refundsMinor }} />
    </View>
  );
}
