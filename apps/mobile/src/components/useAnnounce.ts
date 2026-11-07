import { useEffect } from 'react';
import { AccessibilityInfo } from 'react-native';

/**
 * Focus on errors, Android part (EP-071): TalkBack does not read a new `alert` by itself,
 * so an error is announced when it appears or changes.
 */
export function useAnnounce(text: string | null | undefined): void {
  useEffect(() => {
    if (text) AccessibilityInfo.announceForAccessibility(text);
  }, [text]);
}
