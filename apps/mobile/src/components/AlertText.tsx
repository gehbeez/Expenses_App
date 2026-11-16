import { type TextProps } from 'react-native';
import { Text } from './Text.tsx';
import { useAnnounce } from './useAnnounce.ts';

/**
 * An error or warning message: marked as an alert and announced to TalkBack when it
 * appears or changes (EP-071), as Android does not read a new alert by itself.
 */
export function AlertText({ children, ...rest }: Omit<TextProps, 'accessibilityRole'>) {
  useAnnounce(typeof children === 'string' ? children : null);
  return (
    <Text {...rest} accessibilityRole="alert">
      {children}
    </Text>
  );
}
