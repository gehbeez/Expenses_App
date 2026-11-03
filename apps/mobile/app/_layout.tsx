import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppGate } from '../src/app-state/AppGate.tsx';
import { AppProvider } from '../src/app-state/AppProvider.tsx';
import { createMobileServices } from '../src/services/mobileServices.ts';

export default function RootLayout() {
  const [deps] = useState(createMobileServices);
  return (
    <SafeAreaProvider>
      <AppProvider deps={deps}>
        <StatusBar style="auto" />
        <AppGate>
          <Stack screenOptions={{ headerShown: false }} />
        </AppGate>
      </AppProvider>
    </SafeAreaProvider>
  );
}
