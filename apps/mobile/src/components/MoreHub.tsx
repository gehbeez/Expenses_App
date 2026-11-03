import { MIN_TOUCH_TARGET, MORE_ITEMS, SCREENS, SPACE, TYPE } from '@expense-planner/ui';
import { Link } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useTheme } from '../theme/useTheme.ts';
import { Card } from './Card.tsx';
import { LanguageSwitch } from './LanguageSwitch.tsx';
import { Screen } from './Screen.tsx';

export function MoreHub() {
  const { t } = useLanguage();
  const colors = useTheme();
  return (
    <Screen title={t('more.title')} testID="screen-more">
      <Card>
        {MORE_ITEMS.map((item, index) => (
          <View
            key={item.screen}
            style={index > 0 && [styles.divider, { borderTopColor: colors.border }]}
          >
            <Link href={item.path} asChild>
              <Pressable
                accessibilityRole="link"
                style={styles.link}
                testID={`more-${item.screen}`}
              >
                <Text style={[styles.label, { color: colors.text }]}>
                  {t(SCREENS[item.screen].titleKey)}
                </Text>
                <Text style={[styles.caption, { color: colors.textMuted }]}>{item.screen}</Text>
              </Pressable>
            </Link>
          </View>
        ))}
      </Card>
      <LanguageSwitch />
    </Screen>
  );
}

const styles = StyleSheet.create({
  divider: { borderTopWidth: StyleSheet.hairlineWidth },
  link: {
    minHeight: MIN_TOUCH_TARGET,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: SPACE.sm,
  },
  label: { fontSize: TYPE.body.size, lineHeight: TYPE.body.lineHeight },
  caption: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
});
