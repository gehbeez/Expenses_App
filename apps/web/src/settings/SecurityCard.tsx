'use client';

import {
  AppLockError,
  changeAppLockOptions,
  changePin,
  turnOffAppLock,
  turnOnAppLock,
  type AppLockProblem,
} from '@expense-planner/application';
import { LOCK_AFTER_SECONDS, type LockAfterSeconds } from '@expense-planner/contracts';
import { useState } from 'react';
import { useApp } from '../app-state/AppProvider.tsx';
import { Button } from '../components/Button.tsx';
import { useFocusFirstInvalid } from '../components/useFocusFirstInvalid.ts';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useAppLock, webLockCrypto } from '../lock/AppLock.tsx';

type Mode = 'idle' | 'changePin' | 'turnOff';

function PinField({
  id,
  label,
  value,
  onChange,
  invalid,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  invalid: boolean;
}) {
  return (
    <div className="field">
      <label className="label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className="input"
        type="password"
        inputMode="numeric"
        autoComplete="off"
        maxLength={8}
        value={value}
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? 'security-error' : undefined}
        onChange={(e) => onChange(e.target.value.replace(/[^0-9]/g, ''))}
      />
    </div>
  );
}

/** S16 Security (EP-029, D11, D14): turn the lock on or off, change the PIN, when to lock. */
export function SecurityCard() {
  const { deps } = useApp();
  const { lock, lockChanged } = useAppLock();
  const { t } = useLanguage();
  const [mode, setMode] = useState<Mode>('idle');
  const [current, setCurrent] = useState('');
  const [pin, setPin] = useState('');
  const [confirm, setConfirm] = useState('');
  const [lockAfter, setLockAfter] = useState<LockAfterSeconds>(60);
  const [problem, setProblem] = useState<AppLockProblem | 'generic' | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // EP-071: focus moves to the first field marked invalid as soon as the error shows, as on
  // every other form. It used to wait for the next frame, so typing that began in between
  // could land in the wrong field (EP-102).
  useFocusFirstInvalid(problem, busy);

  const clear = () => {
    setCurrent('');
    setPin('');
    setConfirm('');
  };

  const run = async (action: () => Promise<void>, doneKey: string) => {
    setBusy(true);
    setProblem(null);
    setDone(null);
    try {
      await action();
      clear();
      setMode('idle');
      setDone(doneKey);
    } catch (e) {
      setProblem(e instanceof AppLockError ? e.problem : 'generic');
    } finally {
      setBusy(false);
    }
  };

  const error = problem && (
    <p id="security-error" className="field-error" role="alert">
      {problem === 'generic' || problem === 'notSet'
        ? t('error.generic')
        : t(`security.error.${problem}`)}
    </p>
  );
  const newPinInvalid = problem === 'pinFormat' || problem === 'pinMismatch';

  return (
    <div className="card" data-testid="security">
      <p className="hint">{t('security.hint')}</p>
      <p className="hint">{t('security.web')}</p>
      {done && (
        <p role="status" data-testid="security-done">
          {t(done as 'security.turnedOn')}
        </p>
      )}
      <div className="field">
        <label className="label" htmlFor="lock-after">
          {t('security.lockAfter')}
        </label>
        <select
          id="lock-after"
          className="input"
          value={lock ? lock.lockAfterSeconds : lockAfter}
          onChange={(e) => {
            const next = Number(e.target.value) as LockAfterSeconds;
            if (!lock) setLockAfter(next);
            else void changeAppLockOptions(deps, { lockAfterSeconds: next }).then(lockChanged);
          }}
        >
          {LOCK_AFTER_SECONDS.map((s) => (
            <option key={s} value={s}>
              {t(`security.lockAfter.${s}`)}
            </option>
          ))}
        </select>
      </div>

      {!lock && (
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              lockChanged(
                await turnOnAppLock(deps, webLockCrypto, {
                  pin,
                  confirm,
                  lockAfterSeconds: lockAfter,
                }),
              );
            }, 'security.turnedOn');
          }}
        >
          <PinField
            id="new-pin"
            label={t('security.newPin')}
            value={pin}
            onChange={setPin}
            invalid={newPinInvalid}
          />
          <PinField
            id="confirm-pin"
            label={t('security.confirmPin')}
            value={confirm}
            onChange={setConfirm}
            invalid={problem === 'pinMismatch'}
          />
          <p className="hint">{t('security.forgotWarning')}</p>
          {error}
          <div className="actions">
            <Button kind="primary" type="submit" busy={busy}>
              {t('security.turnOn')}
            </Button>
          </div>
        </form>
      )}

      {lock && mode === 'idle' && (
        <>
          <p data-testid="security-on">{t('security.on')}</p>
          <div className="actions">
            <Button onClick={() => setMode('changePin')}>{t('security.changePin')}</Button>
            <Button onClick={() => setMode('turnOff')}>{t('security.turnOff')}</Button>
          </div>
        </>
      )}

      {lock && mode !== 'idle' && (
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (mode === 'turnOff') {
              void run(async () => {
                await turnOffAppLock(deps, webLockCrypto, current);
                lockChanged(null);
              }, 'security.turnedOff');
            } else {
              void run(async () => {
                lockChanged(await changePin(deps, webLockCrypto, { current, pin, confirm }));
              }, 'security.pinChanged');
            }
          }}
        >
          <PinField
            id="current-pin"
            label={t('security.currentPin')}
            value={current}
            onChange={setCurrent}
            invalid={problem === 'wrongPin'}
          />
          {mode === 'changePin' && (
            <>
              <PinField
                id="new-pin"
                label={t('security.newPin')}
                value={pin}
                onChange={setPin}
                invalid={newPinInvalid}
              />
              <PinField
                id="confirm-pin"
                label={t('security.confirmPin')}
                value={confirm}
                onChange={setConfirm}
                invalid={problem === 'pinMismatch'}
              />
              <p className="hint">{t('security.forgotWarning')}</p>
            </>
          )}
          {error}
          <div className="actions">
            <Button
              onClick={() => {
                clear();
                setProblem(null);
                setMode('idle');
              }}
            >
              {t('common.cancel')}
            </Button>
            <Button kind="primary" type="submit" busy={busy}>
              {mode === 'turnOff' ? t('security.turnOff') : t('security.savePin')}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
