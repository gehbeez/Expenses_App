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
              // Tapping the active tab returns to its first screen (e.g. the More hub).
              if (Object.values(TAB_ROUTES).includes(name)) {
                router.navigate(name === 'index' ? '/' : `/${name}`);
              }
              return;
            }
            navigateToTab(route.key);
          }}
        />
      )}
    >
      <Tabs.Screen name="index" />
      <Tabs.Screen name="transactions" />
      <Tabs.Screen name="add" />
      <Tabs.Screen name="budget" />
      <Tabs.Screen name="more" />
      {/* Wallets are no longer a tab (R4): reached from Home and the More hub. */}
      <Tabs.Screen name="wallets" />
    </Tabs>
  );
}
