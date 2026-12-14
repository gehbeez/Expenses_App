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
  onHero = false,
}: {
  currency: CurrencyCode;
  grossMinor: number;
  refundsMinor: number;
  /** On Home's navy balance card, where the default text colours fail contrast. */
  onHero?: boolean;
}) {
  const { t } = useLanguage();
  const colors = useTheme();
  if (refundsMinor === 0) return null;
  const caption = {
    color: onHero ? colors.onHeroMuted : colors.textMuted,
    fontSize: TYPE.caption.size,
  };
  const color = onHero ? colors.onHero : undefined;
  return (
    <View testID="refund-lines">
      <Text style={caption}>{t('report.gross')}</Text>
      <AmountText money={{ currency, amountMinor: grossMinor }} color={color} />
      <Text style={caption}>{t('report.refunds')}</Text>
      <AmountText money={{ currency, amountMinor: refundsMinor }} color={color} />
    </View>
  );
}

/** ADR-049 (EP-113, P5): gross income and returned under net income, only when returns exist. */
export function IncomeReturnLines({
  currency,
  grossMinor,
  returnedMinor,
  onHero = false,
}: {
  currency: CurrencyCode;
  grossMinor: number;
  returnedMinor: number;
  onHero?: boolean;
}) {
  const { t } = useLanguage();
  const colors = useTheme();
  if (returnedMinor === 0) return null;
  const caption = {
    color: onHero ? colors.onHeroMuted : colors.textMuted,
    fontSize: TYPE.caption.size,
  };
  const color = onHero ? colors.onHero : undefined;
  return (
    <View testID="income-return-lines">
      <Text style={caption}>{t('report.grossIncome')}</Text>
      <AmountText money={{ currency, amountMinor: grossMinor }} color={color} />
      <Text style={caption}>{t('report.incomeReturned')}</Text>
      <AmountText money={{ currency, amountMinor: returnedMinor }} color={color} />
    </View>
  );
}
