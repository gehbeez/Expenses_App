import { SCREENS, TYPE, type ScreenId } from '@expense-planner/ui';
import { StyleSheet, Text } from 'react-native';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useTheme } from '../theme/useTheme.ts';
import { AmountText } from './AmountText.tsx';
import { Card } from './Card.tsx';
import { Screen } from './Screen.tsx';

/** Stand-in for a screen delivered by a later backlog item; carries its screen ID. */
export function PlaceholderScreen({
  screen,
  sampleAmounts = false,
}: {
  screen: ScreenId;
  sampleAmounts?: boolean;
}) {
  const { t } = useLanguage();
  const colors = useTheme();
  const info = SCREENS[screen];
  return (
    <Screen title={t(info.titleKey)} testID={`screen-${screen}`}>
      <Text style={[styles.caption, { color: colors.textMuted }]}>{screen}</Text>
      <Text style={[styles.body, { color: colors.textMuted }]}>
        {t('placeholder.body', { item: info.backlogItem })}
      </Text>
      {sampleAmounts && (
        // Illustrative display values only; nothing is stored or posted.
        <Card title={t('placeholder.sampleAmounts')}>
          <AmountText money={{ currency: 'SAR', amountMinor: 1234550 }} kind="income" />
          <AmountText money={{ currency: 'SAR', amountMinor: -8725 }} kind="expense" />
          <AmountText money={{ currency: 'KWD', amountMinor: -12345 }} kind="expense" />
        </Card>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  caption: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
  body: { fontSize: TYPE.body.size, lineHeight: TYPE.body.lineHeight },
});
