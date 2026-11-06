import { useLocalSearchParams } from 'expo-router';

/** EP-037: empty unless the build sets EXPO_PUBLIC_BENCH=1, which no shipped build does. */
export default function BenchmarkRoute() {
  const { entries } = useLocalSearchParams<{ entries?: string }>();
  if (process.env.EXPO_PUBLIC_BENCH !== '1') return null;
  // Required here so a normal build leaves the benchmark code out of its bundle.
  const { BenchmarkScreen } =
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('../src/benchmark/BenchmarkScreen.tsx') as typeof import('../src/benchmark/BenchmarkScreen.tsx');
  return <BenchmarkScreen entries={Number(entries ?? '10000')} />;
}
