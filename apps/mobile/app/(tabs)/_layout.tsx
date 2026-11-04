import { TABS } from '@expense-planner/ui';
import { Tabs, useRouter } from 'expo-router';
import { BottomBar, TAB_ROUTES } from '../../src/components/BottomBar.tsx';

export default function TabsLayout() {
  const router = useRouter();
  return (
    <Tabs
      screenOptions={{ headerShown: false }}
      tabBar={({ state, navigateToTab }) => (
        <BottomBar
          activeRoute={state.routes[state.index]?.name ?? 'index'}
          onNavigate={(name) => {
            const route = state.routes.find((r) => r.name === name);
            if (!route) return;
            if (state.routes[state.index]?.name === name) {
              // Tapping the active tab returns to its first screen (e.g. the wallet list).
              const tab = TABS.find((t) => TAB_ROUTES[t.id] === name);
              if (tab) router.navigate(tab.path);
              return;
            }
            navigateToTab(route.key);
          }}
        />
      )}
    >
      <Tabs.Screen name="index" />
      <Tabs.Screen name="budget" />
      <Tabs.Screen name="add" />
      <Tabs.Screen name="wallets" />
      <Tabs.Screen name="more" />
    </Tabs>
  );
}
