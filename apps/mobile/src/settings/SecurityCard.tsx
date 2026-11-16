import {
  AppLockError,
  changeAppLockOptions,
  changePin,
  turnOffAppLock,
  turnOnAppLock,
  type AppLockProblem,
} from '@expense-planner/application';
import { LOCK_AFTER_SECONDS, type LockAfterSeconds } from '@expense-planner/contracts';
import { SPACE, TYPE } from '@expense-planner/ui';
import { useEffect, useState } from 'react';
import { StyleSheet, Switch, View } from 'react-native';
import { Text } from '../components/Text.tsx';
import { useApp } from '../app-state/AppProvider.tsx';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { ChoiceList } from '../components/ChoiceList.tsx';
import { Field } from '../components/Field.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { biometricsAvailable, nativeLockCrypto, useAppLock } from '../lock/AppLock.tsx';
import { useTheme } from '../theme/useTheme.ts';

type Mode = 'idle' | 'changePin' | 'turnOff';

/** S16 Security (EP-029, D11 to D14) on Android: PIN, biometrics, when to lock. */
export function SecurityCard() {
  const { deps } = useApp();
  const { lock, lockChanged } = useAppLock();
  const { t } = useLanguage();
  const colors = useTheme();
  const [mode, setMode] = useState<Mode>('idle');
  const [current, setCurrent] = useState('');
  const [pin, setPin] = useState('');
  const [confirm, setConfirm] = useState('');
  const [lockAfter, setLockAfter] = useState<LockAfterSeconds>(60);
  const [biometrics, setBiometrics] = useState(false);
  const [available, setAvailable] = useState(false);
  const [problem, setProblem] = useState<AppLockProblem | 'generic' | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void biometricsAvailable().then(setAvailable);
  }, []);

  const run = async (action: () => Promise<void>, doneKey: string) => {
    setBusy(true);
    setProblem(null);
    setDone(null);
    try {
      await action();
      setCurrent('');
      setPin('');
      setConfirm('');
      setMode('idle');
      setDone(doneKey);
    } catch (e) {
      setProblem(e instanceof AppLockError ? e.problem : 'generic');
    } finally {
      setBusy(false);
    }
  };

  const message = (p: AppLockProblem | 'generic' | null) =>
    p === null
      ? null
      : p === 'generic' || p === 'notSet'
        ? t('error.generic')
        : t(`security.error.${p}`);
  const newPinError = problem === 'pinFormat' ? message(problem) : null;
  const confirmError = problem === 'pinMismatch' ? message(problem) : null;
  const currentError = problem === 'wrongPin' ? message(problem) : null;
  const otherError = problem === 'generic' || problem === 'notSet' ? message(problem) : null;

  const pinField = (
    label: string,
    value: string,
    onChange: (v: string) => void,
    error: string | null,
    testID: string,
  ) => (
    <Field
      label={label}
      value={value}
      onChangeText={(v) => onChange(v.replace(/[^0-9]/g, ''))}
      keyboardType="number-pad"
      secureTextEntry
      maxLength={8}
      error={error}
      testID={testID}
    />
  );

  const shownBiometrics = lock ? lock.biometrics : biometrics;
  return (
    <Card title={t('security.title')}>
      <Text style={[styles.caption, { color: colors.textMuted }]}>{t('security.hint')}</Text>
      <Text style={[styles.caption, { color: colors.textMuted }]}>{t('security.android')}</Text>
      {done && (
        <Text style={[styles.body, { color: colors.text }]} testID="security-done">
          {t(done as 'security.turnedOn')}
        </Text>
      )}
      <ChoiceList
        label={t('security.lockAfter')}
        choices={LOCK_AFTER_SECONDS.map((s) => ({
          value: String(s),
          label: t(`security.lockAfter.${s}`),
        }))}
        value={String(lock ? lock.lockAfterSeconds : lockAfter)}
        onChange={(v) => {
          const next = Number(v) as LockAfterSeconds;
          if (!lock) setLockAfter(next);
          else void changeAppLockOptions(deps, { lockAfterSeconds: next }).then(lockChanged);
        }}
        testID="lock-after"
      />
      {available ? (
        <View style={styles.switchRow}>
          <Text style={[styles.body, { color: colors.text, flex: 1 }]}>
            {t('security.biometrics')}
          </Text>
          <Switch
            testID="lock-biometrics"
            accessibilityLabel={t('security.biometrics')}
            value={shownBiometrics}
            onValueChange={(next) => {
              if (!lock) setBiometrics(next);
              else void changeAppLockOptions(deps, { biometrics: next }).then(lockChanged);
            }}
          />
        </View>
      ) : (
        <Text style={[styles.caption, { color: colors.textMuted }]}>
          {t('security.biometrics.none')}
        </Text>
      )}

      {!lock && (
        <>
          {pinField(t('security.newPin'), pin, setPin, newPinError, 'security-new-pin')}
          {pinField(
            t('security.confirmPin'),
            confirm,
            setConfirm,
            confirmError,
            'security-confirm-pin',
          )}
          <Text style={[styles.caption, { color: colors.textMuted }]}>
            {t('security.forgotWarning')}
          </Text>
          {otherError && <Text style={{ color: colors.expense }}>{otherError}</Text>}
          <Button
            kind="primary"
            label={t('security.turnOn')}
            disabled={busy}
            onPress={() =>
              void run(async () => {
                lockChanged(
                  await turnOnAppLock(deps, nativeLockCrypto, {
                    pin,
                    confirm,
                    lockAfterSeconds: lockAfter,
                    biometrics: available && biometrics,
                  }),
                );
              }, 'security.turnedOn')
            }
            testID="security-turn-on"
          />
        </>
      )}

      {lock && mode === 'idle' && (
        <View style={styles.actions}>
          <Text style={[styles.body, { color: colors.text }]} testID="security-on">
            {t('security.on')}
          </Text>
          <Button
            label={t('security.changePin')}
            onPress={() => setMode('changePin')}
            testID="security-change-pin"
          />
          <Button
            label={t('security.turnOff')}
            onPress={() => setMode('turnOff')}
            testID="security-turn-off"
          />
        </View>
      )}

      {lock && mode !== 'idle' && (
        <>
          {pinField(
            t('security.currentPin'),
            current,
            setCurrent,
            currentError,
            'security-current-pin',
          )}
          {mode === 'changePin' && (
            <>
              {pinField(t('security.newPin'), pin, setPin, newPinError, 'security-new-pin')}
              {pinField(
                t('security.confirmPin'),
                confirm,
                setConfirm,
                confirmError,
                'security-confirm-pin',
              )}
              <Text style={[styles.caption, { color: colors.textMuted }]}>
                {t('security.forgotWarning')}
              </Text>
            </>
          )}
          {otherError && <Text style={{ color: colors.expense }}>{otherError}</Text>}
          <View style={styles.actions}>
            <Button
              label={t('common.cancel')}
              onPress={() => {
                setProblem(null);
                setMode('idle');
              }}
              testID="security-cancel"
            />
            <Button
              kind="primary"
              label={mode === 'turnOff' ? t('security.turnOff') : t('security.savePin')}
              disabled={busy}
              onPress={() =>
                mode === 'turnOff'
                  ? void run(async () => {
                      await turnOffAppLock(deps, nativeLockCrypto, current);
                      lockChanged(null);
                    }, 'security.turnedOff')
                  : void run(async () => {
                      lockChanged(
                        await changePin(deps, nativeLockCrypto, { current, pin, confirm }),
                      );
                    }, 'security.pinChanged')
              }
              testID="security-confirm"
            />
          </View>
        </>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  switchRow: { flexDirection: 'row', alignItems: 'center', marginTop: SPACE.sm, gap: SPACE.md },
  actions: { gap: SPACE.sm, marginTop: SPACE.sm },
  body: { fontSize: TYPE.body.size, lineHeight: TYPE.body.lineHeight },
  caption: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
});
