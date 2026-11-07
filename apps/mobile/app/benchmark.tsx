import { useLocalSearchParams } from 'expo-router';

/** EP-037: empty unless the build sets EXPO_PUBLIC_BENCH=1, which no shipped build does. */
export default function BenchmarkRoute() {
  const { entries } = useLocalSearchParams<{ entries?: string }>();
  // The check wraps the require so a normal build drops the benchmark code from its bundle.
  if (process.env.EXPO_PUBLIC_BENCH === '1') {
    const { BenchmarkScreen } =
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require('../src/benchmark/BenchmarkScreen.tsx') as typeof import('../src/benchmark/BenchmarkScreen.tsx');
    return <BenchmarkScreen entries={Number(entries ?? '10000')} />;
  }
  return null;
}
