import { RADIUS, SPACE, TYPE } from '@expense-planner/ui';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useTheme } from '../theme/useTheme.ts';
import { Icon } from './Icon.tsx';
import { MOTION, MOTION_EASING, useReducedMotion } from './motion.ts';
import { Text } from './Text.tsx';

/** How long the message stays (EP-099). */
export const TOAST_MS = 3000;

interface ToastValue {
  /** Shows "Saved" on whatever screen comes next; it never holds up the save. */
  saved: () => void;
}

const ToastContext = createContext<ToastValue>({ saved: () => undefined });

export function useToast(): ToastValue {
  return useContext(ToastContext);
}

/**
 * A short "Saved" message after a form saves (Batch 2, B2-4), as on web: above the tab bar,
 * announced to TalkBack, never focused or touchable. Under reduced motion it appears without
 * moving.
 */
export function ToastProvider({ children }: { children: React.ReactNode }) {
  const { t } = useLanguage();
  const colors = useTheme();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const [shown, setShown] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const enter = useRef(new Animated.Value(0)).current;
  const saved = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    setShown(true);
    AccessibilityInfo.announceForAccessibility(t('toast.saved'));
    timer.current = setTimeout(() => setShown(false), TOAST_MS);
  }, [t]);
  useEffect(() => {
    if (!shown) return;
    if (reduced) {
      enter.setValue(1);
      return;
    }
    enter.setValue(0);
    Animated.timing(enter, {
      toValue: 1,
      duration: MOTION.base,
      easing: MOTION_EASING,
      useNativeDriver: true,
    }).start();
  }, [shown, reduced, enter]);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  return (
    <ToastContext value={{ saved }}>
      {children}
      {shown && (
        <View
          pointerEvents="none"
          style={[styles.region, { bottom: insets.bottom + 88 }]}
          importantForAccessibility="no-hide-descendants"
        >
          <Animated.View
            testID="toast"
            style={[
              styles.toast,
              { backgroundColor: colors.text },
              {
                opacity: enter,
                transform: [
                  { translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) },
                ],
              },
            ]}
          >
            <Icon name="check" size={18} color={colors.background} />
            <Text style={[styles.text, { color: colors.background }]}>{t('toast.saved')}</Text>
          </Animated.View>
        </View>
      )}
    </ToastContext>
  );
}

const styles = StyleSheet.create({
  region: {
    position: 'absolute',
    left: SPACE.lg,
    right: SPACE.lg,
    alignItems: 'center',
  },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    maxWidth: '100%',
    paddingVertical: SPACE.sm,
    paddingHorizontal: SPACE.lg,
    borderRadius: RADIUS.pill,
    elevation: 3,
  },
  text: { fontSize: TYPE.body.size, lineHeight: TYPE.body.lineHeight, fontWeight: '600' },
});
