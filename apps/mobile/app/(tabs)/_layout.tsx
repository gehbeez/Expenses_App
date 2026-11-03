import { Tabs } from 'expo-router';
import { BottomBar } from '../../src/components/BottomBar.tsx';

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{ headerShown: false }}
      tabBar={({ state, navigateToTab }) => (
        <BottomBar
          activeRoute={state.routes[state.index]?.name ?? 'index'}
          onNavigate={(name) => {
            const route = state.routes.find((r) => r.name === name);
            if (route) navigateToTab(route.key);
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
