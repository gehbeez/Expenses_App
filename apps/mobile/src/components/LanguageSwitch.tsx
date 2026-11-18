import { LANGUAGES, MIN_TOUCH_TARGET, RADIUS, SPACE, TYPE } from '@expense-planner/ui';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from './Text.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useTheme } from '../theme/useTheme.ts';

/** The language choice in S16 Settings (EP-024; it sat on More until then). */
export function LanguageSwitch() {
  const { language, setLanguage, t } = useLanguage();
  const colors = useTheme();
  return (
    <View
      style={styles.row}
      accessibilityRole="radiogroup"
      accessibilityLabel={t('language.title')}
    >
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
                backgroundColor: selected ? colors.accent : colors.surfaceAlt,
                borderColor: selected ? colors.accent : colors.border,
              },
            ]}
          >
            <Text style={[styles.label, { color: selected ? colors.onAccent : colors.text }]}>
              {t(`language.${option}`)}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm, marginTop: SPACE.xs },
  segment: {
    minHeight: MIN_TOUCH_TARGET,
    minWidth: 112,
    paddingHorizontal: SPACE.lg,
    borderWidth: 1,
    borderRadius: RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: { fontSize: TYPE.label.size, lineHeight: TYPE.label.lineHeight },
});
