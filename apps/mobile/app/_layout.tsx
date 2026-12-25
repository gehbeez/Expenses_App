import { noteStartPath } from '@expense-planner/ui';
import { Stack, usePathname } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppGate } from '../src/app-state/AppGate.tsx';
import { AppProvider } from '../src/app-state/AppProvider.tsx';
import { ToastProvider } from '../src/components/Toast.tsx';
import { createMobileServices } from '../src/services/mobileServices.ts';

export default function RootLayout() {
  const [deps] = useState(createMobileServices);
  return (
    <SafeAreaProvider>
      <AppProvider deps={deps}>
        <StatusBar style="auto" />
        <AppGate>
          <ToastProvider>
            <StartPath />
            <Stack screenOptions={{ headerShown: false }} />
          </ToastProvider>
        </AppGate>
      </AppProvider>
    </SafeAreaProvider>
  );
}

/** F-15.16 (D4): the preferred dashboard opens only when the app started on Home. */
function StartPath() {
  noteStartPath(usePathname());
  return null;
}
