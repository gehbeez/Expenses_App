import type { CurrencyCode } from '@expense-planner/contracts';
import {
  MIN_TOUCH_TARGET,
  RADIUS,
  SPACE,
  TYPE,
  currencyOptions,
  pickerCurrencies,
} from '@expense-planner/ui';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from './Text.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useTheme } from '../theme/useTheme.ts';
import { Field } from './Field.tsx';

/** Searchable currency choice (S01, S07): preferred currencies first, then matches. */
export function CurrencyPicker({
  label,
  hint,
  error,
  value,
  onChange,
}: {
  label: string;
  hint: string;
  error?: string | null;
  value: string;
  onChange: (code: CurrencyCode) => void;
}) {
  const { language, t } = useLanguage();
  const colors = useTheme();
  const [query, setQuery] = useState('');
  const options = useMemo(() => currencyOptions(language), [language]);
  const shown = pickerCurrencies(options, query);
  return (
    <>
      <Field
        label={label}
        hint={hint}
        placeholder={t('onboarding.currency.search')}
        value={query}
        onChangeText={setQuery}
        testID="currency-search"
        error={error ?? null}
      />
      <View
        accessibilityRole="radiogroup"
        style={[styles.choices, { borderColor: colors.border, backgroundColor: colors.surface }]}
      >
        {shown.length === 0 && (
          <Text style={[styles.choice, { color: colors.textMuted }]}>
            {t('onboarding.currency.none')}
          </Text>
        )}
        {shown.map((option, i) => {
          const selected = value === option.code;
          return (
            <Pressable
              key={option.code}
              testID={`currency-${option.code}`}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              accessibilityLabel={`${option.name}, ${option.code}`}
              onPress={() => onChange(option.code)}
              style={[
                styles.choice,
                i > 0 && {
                  borderTopWidth: StyleSheet.hairlineWidth,
                  borderTopColor: colors.border,
                },
                selected && { backgroundColor: colors.surfaceAlt },
              ]}
            >
              <Text style={[styles.name, { color: colors.text }, selected && styles.bold]}>
                {option.name}
              </Text>
              <Text style={[styles.code, { color: colors.textMuted }]}>{option.code}</Text>
            </Pressable>
          );
        })}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  choices: { marginTop: SPACE.sm, borderWidth: 1, borderRadius: RADIUS.md, overflow: 'hidden' },
  choice: {
    minHeight: MIN_TOUCH_TARGET,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    paddingHorizontal: SPACE.md,
  },
  name: { flex: 1, fontSize: TYPE.body.size },
  code: { fontSize: TYPE.caption.size },
  bold: { fontWeight: '600' },
});
