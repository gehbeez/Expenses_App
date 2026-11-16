import { WalletError, currencyDecimals, type WalletProblem } from '@expense-planner/application';
import type { CurrencyCode } from '@expense-planner/contracts';
import { MIN_TOUCH_TARGET, RADIUS, SPACE, TYPE, type MessageKey } from '@expense-planner/ui';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../components/Text.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useTheme } from '../theme/useTheme.ts';
import { useAnnounce } from '../components/useAnnounce.ts';

export const WALLET_TYPES = ['cash', 'bank', 'credit', 'other'] as const;

export type Problem = WalletProblem | 'generic';

export function problemOf(error: unknown): Problem {
  return error instanceof WalletError ? error.problem : 'generic';
}

const MESSAGES: Partial<Record<Problem, MessageKey>> = {
  name: 'onboarding.error.walletName',
  currency: 'onboarding.error.currency',
  conflict: 'wallet.error.conflict',
  notFound: 'wallet.error.notFound',
  inUse: 'wallet.inUse',
  upgradeRequired: 'error.upgradeRequired',
  generic: 'error.generic',
};

/** Message for a problem; amounts mention the currency's decimal places. */
export function useProblemText(): (
  problem: Problem | null,
  currency?: CurrencyCode,
) => string | null {
  const { t } = useLanguage();
  return (problem, currency) => {
    if (!problem || problem === 'type') return null;
    if (problem === 'amount') {
      return t('onboarding.error.openingBalance', {
        digits: String(currencyDecimals(currency ?? 'SAR')),
      });
    }
    return t(MESSAGES[problem] ?? 'error.generic');
  };
}

export function ErrorText({ text }: { text: string | null }) {
  const colors = useTheme();
  useAnnounce(text);
  if (!text) return null;
  return (
    <Text accessibilityRole="alert" style={[styles.error, { color: colors.expense }]}>
      {text}
    </Text>
  );
}

export function TypeChoice({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { t } = useLanguage();
  const colors = useTheme();
  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: colors.text }]}>{t('wallet.type')}</Text>
      <View style={styles.row} accessibilityRole="radiogroup" accessibilityLabel={t('wallet.type')}>
        {WALLET_TYPES.map((type) => {
          const selected = value === type;
          return (
            <Pressable
              key={type}
              testID={`type-${type}`}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              onPress={() => onChange(type)}
              style={[
                styles.chip,
                {
                  backgroundColor: selected ? colors.accent : colors.surfaceAlt,
                  borderColor: selected ? colors.accent : colors.border,
                },
              ]}
            >
              <Text style={{ color: selected ? colors.onAccent : colors.text }}>
                {t(`walletType.${type}`)}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  field: { marginTop: SPACE.lg, gap: SPACE.xs },
  label: { fontSize: TYPE.label.size, lineHeight: TYPE.label.lineHeight, fontWeight: '600' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm },
  chip: {
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: SPACE.lg,
    borderWidth: 1,
    borderRadius: RADIUS.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  error: { fontSize: TYPE.label.size, lineHeight: TYPE.label.lineHeight, marginTop: SPACE.sm },
});
