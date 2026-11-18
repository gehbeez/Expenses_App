import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing } from 'react-native';

/** Motion durations (EP-099, R15): 150 to 250 ms. */
export const MOTION = { fast: 150, base: 200, slow: 250 } as const;
export const MOTION_EASING = Easing.bezier(0.2, 0, 0, 1);

/**
 * Whether the phone asks for reduced motion (Settings › Accessibility › Remove animations).
 * Starts as "reduce" until the answer arrives, so nothing moves on a phone that asked not to.
 */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(true);
  useEffect(() => {
    let live = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((on) => {
      if (live) setReduced(on);
    });
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => {
      live = false;
      sub.remove();
    };
  }, []);
  return reduced;
}

/**
 * A value that runs from 0 to 1 each time `shown` turns true (bars filling, a sheet rising),
 * or sits at 1 under reduced motion. Transform and opacity only, on the native driver,
 * so it never holds up the JS thread or a navigation.
 */
export function useEntrance(shown = true, duration: number = MOTION.slow): Animated.Value {
  const reduced = useReducedMotion();
  const value = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!shown) {
      value.setValue(0);
      return;
    }
    if (reduced) {
      value.setValue(1);
      return;
    }
    value.setValue(0);
    const run = Animated.timing(value, {
      toValue: 1,
      duration,
      easing: MOTION_EASING,
      useNativeDriver: true,
    });
    run.start();
    return () => run.stop();
  }, [shown, reduced, duration, value]);
  return value;
}
