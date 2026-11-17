import {
  MIN_TOUCH_TARGET,
  RADIUS,
  SPACE,
  TABS,
  TYPE,
  type IconName,
  type TabId,
} from '@expense-planner/ui';
import { Pressable, StyleSheet, View } from 'react-native';
import { Icon } from './Icon.tsx';
import { Text } from './Text.tsx';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useTheme } from '../theme/useTheme.ts';

/** Expo Router route name of each tab (the Home tab is the group's index route). */
export const TAB_ROUTES: Record<TabId, string> = {
  home: 'index',
  transactions: 'transactions',
  add: 'add',
  budget: 'budget',
  more: 'more',
};

/** Routes that are not tabs but belong to one in the bar: wallets are listed under More (R4). */
const OWNER_TAB: Readonly<Record<string, string>> = { wallets: 'more' };

/** Each tab's icon (ADR-040); the text label always shows beside it. */
const TAB_ICONS: Record<TabId, IconName> = {
  home: 'home',
  transactions: 'transactions',
  add: 'add',
  budget: 'budgets',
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
        const selected = route === (OWNER_TAB[activeRoute] ?? activeRoute);
        const color = selected ? colors.accentText : colors.textMuted;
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
            {tab.primary ? (
              <View style={[styles.add, { backgroundColor: colors.accent }]}>
                <Icon name="add" size={22} color={colors.onAccent} />
              </View>
            ) : (
              <View style={[styles.icon, selected && { backgroundColor: colors.accentSoft }]}>
                <Icon name={TAB_ICONS[tab.id]} size={20} color={color} />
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
    width: 44,
    height: 44,
    borderRadius: RADIUS.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  icon: {
    width: 48,
    height: 28,
    borderRadius: RADIUS.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
});
