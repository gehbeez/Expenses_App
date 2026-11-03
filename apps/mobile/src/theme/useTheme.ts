import { COLORS, type ColorTokens } from '@expense-planner/ui';
import { useColorScheme } from 'react-native';

/** Colour tokens for the device setting (ADR-012). */
export function useTheme(): ColorTokens {
  return COLORS[useColorScheme() === 'dark' ? 'dark' : 'light'];
}
