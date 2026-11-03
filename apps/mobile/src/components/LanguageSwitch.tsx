import { LANGUAGES, MIN_TOUCH_TARGET, RADIUS, SPACE, TYPE } from '@expense-planner/ui';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useTheme } from '../theme/useTheme.ts';
import { Card } from './Card.tsx';

/** Temporary language switch on More until S16 Settings ships (EP-024). */
export function LanguageSwitch() {
  const { language, setLanguage, t } = useLanguage();
  const colors = useTheme();
  return (
    <Card title={t('language.title')}>
      <View style={styles.row} accessibilityRole="radiogroup">
        {LANGUAGES.map((option) => {
          const selected = language === option;
          return (
            <Pressable
              key={option}
              testID={`language-${option}`}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              accessibilityLanguage={option}
              onPress={() => setLanguage(option)}
              style={[
                styles.segment,
                {
                  backgroundColor: selected ? colors.primary : colors.surfaceAlt,
                  borderColor: selected ? colors.primary : colors.border,
                },
              ]}
            >
              <Text style={[styles.label, { color: selected ? colors.onPrimary : colors.text }]}>
                {t(`language.${option}`)}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <Text style={[styles.hint, { color: colors.textMuted }]}>{t('language.temporary')}</Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: SPACE.sm },
  segment: {
    minHeight: MIN_TOUCH_TARGET,
    minWidth: 120,
    paddingHorizontal: SPACE.lg,
    borderWidth: 1,
    borderRadius: RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: { fontSize: TYPE.label.size, lineHeight: TYPE.label.lineHeight },
  hint: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
});
