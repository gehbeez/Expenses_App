import { render, screen } from '@testing-library/react-native';
import BenchmarkRoute from '../app/benchmark.tsx';

jest.mock('expo-router', () => ({ useLocalSearchParams: () => ({ entries: '10' }) }));

describe('benchmark route (EP-037)', () => {
  it('renders nothing and runs nothing in a build without the flag', async () => {
    expect(process.env.EXPO_PUBLIC_BENCH).toBeUndefined();
    await render(<BenchmarkRoute />);
    expect(screen.queryByTestId('benchmark-status')).toBeNull();
    expect(screen.toJSON()).toBeNull();
  });
});
