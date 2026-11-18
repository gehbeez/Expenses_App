import {
  biometricUnlocked,
  checkPin,
  locksOnReturn,
  type LockCrypto,
  type PinCheck,
} from '@expense-planner/application';
import type { AppLock } from '@expense-planner/contracts';
import { SPACE, TYPE } from '@expense-planner/ui';
import { getRandomBytes } from 'expo-crypto';
import * as LocalAuthentication from 'expo-local-authentication';
import * as ScreenCapture from 'expo-screen-capture';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Animated, AppState, StyleSheet, View } from 'react-native';
import { Text } from '../components/Text.tsx';
import { useApp } from '../app-state/AppProvider.tsx';
import { AlertText } from '../components/AlertText.tsx';
import { Button } from '../components/Button.tsx';
import { CheckList } from '../components/CheckList.tsx';
import { Field } from '../components/Field.tsx';
import { Screen } from '../components/Screen.tsx';
import { MOTION, useReducedMotion } from '../components/motion.ts';
import { BrandMark } from '../components/premium.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { nativePbkdf2 } from '../services/pbkdf2.ts';
import { useTheme } from '../theme/useTheme.ts';

/** EP-029: PIN hashing with the native PBKDF2 (EP-028). */
export const nativeLockCrypto: LockCrypto = {
  randomBytes: (n) => getRandomBytes(n),
  pbkdf2: nativePbkdf2,
};

/** D12: biometrics only when the device has them and the user has enrolled one. */
export async function biometricsAvailable(): Promise<boolean> {
  try {
    return (
      (await LocalAuthentication.hasHardwareAsync()) &&
      (await LocalAuthentication.isEnrolledAsync())
    );
  } catch {
    return false;
  }
}

const SECURE_KEY = 'app-lock';

interface AppLockValue {
  lock: AppLock | null;
  lockChanged: (lock: AppLock | null) => void;
}

/** Exported for screen tests. */
export const AppLockContext = createContext<AppLockValue | null>(null);

export function useAppLock(): AppLockValue {
  const value = useContext(AppLockContext);
  if (!value) throw new Error('useAppLock must be used inside LockGate');
  return value;
}

/**
 * EP-029: covers the app while it is locked. On start nothing of the app mounts before the
 * first unlock; on return the app stays mounted but hidden, and opens where it was. While the
 * lock is on, FLAG_SECURE hides the Recents preview and blocks screenshots (D13). Sync keeps
 * running underneath.
 */
export function LockGate({ children }: { children: React.ReactNode }) {
  const { deps } = useApp();
  const [loaded, setLoaded] = useState(false);
  const [lock, setLock] = useState<AppLock | null>(null);
  const [locked, setLocked] = useState(true);
  const [opened, setOpened] = useState(false);
  const awaySince = useRef<number | null>(null);
  const lockRef = useRef<AppLock | null>(null);
  lockRef.current = lock;

  useEffect(() => {
    let live = true;
    void deps.registry.load().then((registry) => {
      if (!live) return;
      setLock(registry.appLock);
      setLocked(registry.appLock !== null);
      setOpened(registry.appLock === null);
      setLoaded(true);
    });
    return () => {
      live = false;
    };
  }, [deps]);

  const on = lock !== null;
  useEffect(() => {
    if (!on) return;
    void ScreenCapture.preventScreenCaptureAsync(SECURE_KEY).catch(() => undefined);
    return () => {
      void ScreenCapture.allowScreenCaptureAsync(SECURE_KEY).catch(() => undefined);
    };
  }, [on]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      const current = lockRef.current;
      if (!current) return;
      if (state === 'background') {
        awaySince.current = Date.now();
        if (current.lockAfterSeconds === 0) setLocked(true);
      } else if (state === 'active') {
        if (locksOnReturn(awaySince.current, Date.now(), current.lockAfterSeconds)) {
          setLocked(true);
        }
        awaySince.current = null;
      }
    });
    return () => subscription.remove();
  }, []);

  const lockChanged = useCallback((next: AppLock | null) => setLock(next), []);

  if (!loaded) return <Cover />;
  const showLock = lock !== null && locked;
  return (
    <AppLockContext value={{ lock, lockChanged }}>
      {opened && (
        <View
          style={[styles.fill, showLock && styles.hidden]}
          importantForAccessibility={showLock ? 'no-hide-descendants' : 'auto'}
          accessibilityElementsHidden={showLock}
        >
          {children}
        </View>
      )}
      {showLock && lock && (
        <View style={StyleSheet.absoluteFill}>
          <LockScreen
            biometrics={lock.biometrics}
            onUnlocked={() => {
              setLocked(false);
              setOpened(true);
            }}
          />
        </View>
      )}
    </AppLockContext>
  );
}

function Cover() {
  const colors = useTheme();
  return <View style={[styles.fill, { backgroundColor: colors.background }]} />;
}

function LockScreen({ biometrics, onUnlocked }: { biometrics: boolean; onUnlocked: () => void }) {
  const { deps } = useApp();
  const { t } = useLanguage();
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Exclude<PinCheck, { ok: true }> | null>(null);
  const [forgot, setForgot] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [canUseBiometrics, setCanUseBiometrics] = useState(false);

  const waitUntil = result?.waitUntil ? Date.parse(result.waitUntil) : null;
  const waitSeconds = waitUntil === null ? 0 : Math.max(Math.ceil((waitUntil - now) / 1000), 0);
  useEffect(() => {
    if (waitUntil === null) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [waitUntil]);

  const tryBiometrics = useCallback(async () => {
    const outcome = await LocalAuthentication.authenticateAsync({
      promptMessage: t('lock.biometricPrompt'),
      cancelLabel: t('common.cancel'),
      // The PIN is the fallback, in this screen; not the device's own screen lock.
      disableDeviceFallback: true,
    }).catch(() => ({ success: false }));
    if (outcome.success) {
      await biometricUnlocked(deps);
      onUnlocked();
    }
  }, [deps, onUnlocked, t]);

  useEffect(() => {
    if (!biometrics) return;
    let live = true;
    void biometricsAvailable().then((available) => {
      if (!live) return;
      setCanUseBiometrics(available);
      if (available) void tryBiometrics();
    });
    return () => {
      live = false;
    };
    // Offered once when the lock screen appears.
  }, [biometrics]);

  // EP-099: a wrong PIN shakes the field once; the message says why. Off under reduced motion.
  const reducedMotion = useReducedMotion();
  const shake = useRef(new Animated.Value(0)).current;
  const shakeField = () => {
    if (reducedMotion) return;
    shake.setValue(0);
    Animated.timing(shake, {
      toValue: 1,
      duration: MOTION.slow,
      useNativeDriver: true,
    }).start();
  };

  if (forgot) return <ForgotPin onBack={() => setForgot(false)} />;

  const submit = async () => {
    if (busy || waitSeconds > 0) return;
    setBusy(true);
    try {
      const checked = await checkPin(deps, nativeLockCrypto, pin);
      setPin('');
      if (checked.ok) {
        setResult(null);
        onUnlocked();
        return;
      }
      setNow(Date.now());
      setResult(checked);
      shakeField();
    } finally {
      setBusy(false);
    }
  };

  const message =
    result === null
      ? null
      : waitSeconds > 0
        ? t('lock.waiting', { seconds: String(waitSeconds) })
        : result.triesLeft > 0
          ? t('lock.wrong', { count: String(result.triesLeft) })
          : t('lock.wrongWait');

  return (
    <Screen title={t('lock.title')} testID="lock-screen" avoidKeyboard>
      <BrandMark icon="lock" />
      <Animated.View
        style={{
          transform: [
            {
              translateX: shake.interpolate({
                inputRange: [0, 0.2, 0.4, 0.6, 0.8, 1],
                outputRange: [0, -6, 6, -6, 6, 0],
              }),
            },
          ],
        }}
      >
        <Field
          label={t('lock.pin')}
          value={pin}
          onChangeText={(v) => setPin(v.replace(/[^0-9]/g, ''))}
          keyboardType="number-pad"
          secureTextEntry
          maxLength={8}
          error={message}
          testID="lock-pin"
        />
      </Animated.View>
      <View style={styles.actions}>
        <Button
          kind="primary"
          label={t('lock.unlock')}
          disabled={busy || pin.length < 4 || waitSeconds > 0}
          onPress={() => void submit()}
          testID="lock-unlock"
        />
        {canUseBiometrics && (
          <Button
            label={t('lock.biometric')}
            onPress={() => void tryBiometrics()}
            testID="lock-biometric"
          />
        )}
        <Button label={t('lock.forgot')} onPress={() => setForgot(true)} testID="lock-forgot" />
      </View>
    </Screen>
  );
}

/** D14: no recovery that skips the PIN; Reset data, then S01 offers a restore (EP-028). */
function ForgotPin({ onBack }: { onBack: () => void }) {
  const { t } = useLanguage();
  const colors = useTheme();
  const { resetApp } = useApp();
  const [understood, setUnderstood] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  return (
    <Screen title={t('lock.forgot')} testID="lock-forgot-screen">
      <BrandMark icon="alert" />
      <Text style={[styles.body, { color: colors.text }]}>{t('lock.forgot.body')}</Text>
      <Text style={[styles.body, { color: colors.text }]}>{t('settings.reset.confirmBody')}</Text>
      <CheckList
        label={t('settings.reset.confirmTitle')}
        items={[{ value: 'understood', label: t('settings.reset.understand') }]}
        selected={understood ? ['understood'] : []}
        onToggle={() => setUnderstood((u) => !u)}
        testID="forgot-understand"
      />
      {failed && <AlertText style={{ color: colors.expense }}>{t('error.generic')}</AlertText>}
      <View style={styles.actions}>
        <Button label={t('lock.forgot.back')} onPress={onBack} testID="forgot-back" />
        <Button
          kind="primary"
          label={t('settings.reset.erase')}
          disabled={!understood || busy}
          onPress={() => {
            setBusy(true);
            setFailed(false);
            resetApp().catch(() => {
              setFailed(true);
              setBusy(false);
            });
          }}
          testID="forgot-erase"
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  hidden: { display: 'none' },
  actions: { gap: SPACE.sm, marginTop: SPACE.md },
  body: { fontSize: TYPE.body.size, lineHeight: TYPE.body.lineHeight, marginBottom: SPACE.sm },
});
