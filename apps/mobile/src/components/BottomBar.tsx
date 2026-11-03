import { MIN_TOUCH_TARGET, RADIUS, SPACE, TABS, TYPE, type TabId } from '@expense-planner/ui';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useTheme } from '../theme/useTheme.ts';

/** Expo Router route name of each tab (the Home tab is the group's index route). */
export const TAB_ROUTES: Record<TabId, string> = {
  home: 'index',
  budget: 'budget',
  add: 'add',
  wallets: 'wallets',
  more: 'more',
};

/**
 * Bottom bar in the shared logical order (blueprint §5). A 'row' follows the layout
 * direction, so Arabic mirrors it with no extra code. Add is the central primary action.
 */
export function BottomBar({
  activeRoute,
  onNavigate,
}: {
  activeRoute: string;
  onNavigate: (route: string) => void;
}) {
  const { t } = useLanguage();
  const colors = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View
      testID="bottom-bar"
      accessibilityRole="tablist"
      accessibilityLabel={t('nav.main')}
      style={[
        styles.bar,
        {
          backgroundColor: colors.surface,
          borderTopColor: colors.border,
          paddingBottom: insets.bottom,
        },
      ]}
    >
      {TABS.map((tab) => {
        const route = TAB_ROUTES[tab.id];
        const selected = route === activeRoute;
        const color = selected ? colors.primary : colors.textMuted;
        return (
          <Pressable
            key={tab.id}
            testID={`tab-${tab.id}`}
            accessibilityRole="tab"
            accessibilityLabel={t(tab.a11yLabelKey)}
            accessibilityState={{ selected }}
            onPress={() => onNavigate(route)}
            style={styles.item}
          >
            {tab.primary && (
              <View style={[styles.add, { backgroundColor: colors.primary }]}>
                <Text style={[styles.addGlyph, { color: colors.onPrimary }]}>+</Text>
              </View>
            )}
            <Text style={[styles.label, { color, fontWeight: selected ? '600' : '400' }]}>
              {t(tab.labelKey)}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth },
  item: {
    flex: 1,
    minHeight: MIN_TOUCH_TARGET + SPACE.md,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: SPACE.xs,
    gap: 2,
  },
  add: {
    width: 36,
    height: 36,
    borderRadius: RADIUS.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addGlyph: { fontSize: 24, lineHeight: 28 },
  label: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
});
