import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { LanguageProvider } from '../src/language/LanguageProvider.tsx';
import { nativeLanguageStore } from '../src/language/nativeLanguageStore.ts';

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <LanguageProvider store={nativeLanguageStore}>
        <StatusBar style="auto" />
        <Stack screenOptions={{ headerShown: false }} />
      </LanguageProvider>
    </SafeAreaProvider>
  );
}
